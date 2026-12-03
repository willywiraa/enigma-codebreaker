// A tiny PNG cropper in plain Node (zlib only), so the stills step needs no
// image library. Handles the 8-bit RGB and RGBA PNGs fal.ai returns.
import { crc32, deflateSync, inflateSync } from 'node:zlib';

const SIG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function chunk(type: string, data: Buffer) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(td) >>> 0);
  return Buffer.concat([len, td, crc]);
}

/** Returns the PNG's size without decoding it. */
export function pngSize(png: Buffer) {
  return { width: png.readUInt32BE(16), height: png.readUInt32BE(20) };
}

/** Crops an 8-bit RGB or RGBA PNG to the rectangle (x, y, w, h). */
export function cropPng(png: Buffer, x: number, y: number, w: number, h: number): Buffer {
  if (!png.subarray(0, 8).equals(SIG)) throw new Error('not a PNG');
  let width = 0, height = 0, colorType = 0;
  const idat: Buffer[] = [];
  for (let p = 8; p < png.length; ) {
    const len = png.readUInt32BE(p);
    const type = png.toString('ascii', p + 4, p + 8);
    const data = png.subarray(p + 8, p + 8 + len);
    if (type === 'IHDR') {
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
      const depth = data[8], interlace = data[12];
      colorType = data[9];
      if (depth !== 8 || (colorType !== 2 && colorType !== 6) || interlace !== 0) {
        throw new Error(`unsupported PNG (depth ${depth}, colour type ${colorType}, interlace ${interlace})`);
      }
    } else if (type === 'IDAT') idat.push(data);
    p += 12 + len;
  }
  if (x < 0 || y < 0 || x + w > width || y + h > height) throw new Error(`crop ${w}×${h}+${x}+${y} is outside ${width}×${height}`);
  const bpp = colorType === 6 ? 4 : 3;
  const stride = width * bpp;
  const raw = inflateSync(Buffer.concat(idat));
  // Undo the per-row filters, keeping the previous row for Up/Average/Paeth.
  const px = Buffer.alloc(stride * height);
  for (let r = 0; r < height; r++) {
    const f = raw[r * (stride + 1)];
    const src = r * (stride + 1) + 1;
    const out = r * stride;
    for (let i = 0; i < stride; i++) {
      const a = i >= bpp ? px[out + i - bpp] : 0;
      const b = r > 0 ? px[out - stride + i] : 0;
      const c = i >= bpp && r > 0 ? px[out - stride + i - bpp] : 0;
      let v = raw[src + i];
      if (f === 1) v += a;
      else if (f === 2) v += b;
      else if (f === 3) v += (a + b) >> 1;
      else if (f === 4) {
        const pa = Math.abs(b - c), pb = Math.abs(a - c), pc = Math.abs(a + b - 2 * c);
        v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      }
      px[out + i] = v & 0xff;
    }
  }
  // Write the cropped rows back unfiltered (filter 0).
  const row = w * bpp;
  const outRaw = Buffer.alloc((row + 1) * h);
  for (let r = 0; r < h; r++) px.copy(outRaw, r * (row + 1) + 1, (y + r) * stride + x * bpp, (y + r) * stride + (x + w) * bpp);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8;
  ihdr[9] = colorType;
  return Buffer.concat([SIG, chunk('IHDR', ihdr), chunk('IDAT', deflateSync(outRaw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}
