// A tiny PNG cropper and sprite shrinker in plain Node (zlib only), so the
// stills step needs no image library. Handles the 8-bit RGB and RGBA PNGs fal.ai returns.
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

interface Pixels {
  width: number;
  height: number;
  /** 2 (RGB) or 6 (RGBA). */
  colorType: number;
  bpp: number;
  px: Buffer;
}

/** Decodes an 8-bit, non-interlaced RGB or RGBA PNG to raw pixels. */
function decode(png: Buffer): Pixels {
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
  return { width, height, colorType, bpp, px };
}

/** Encodes raw pixels as a PNG, each row filtered with Sub (small for cut-outs on clear backgrounds). */
function encode({ width, height, colorType, bpp, px }: Pixels): Buffer {
  const stride = width * bpp;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let r = 0; r < height; r++) {
    const o = r * (stride + 1);
    raw[o] = 1;
    for (let i = 0; i < stride; i++) raw[o + 1 + i] = (px[r * stride + i] - (i >= bpp ? px[r * stride + i - bpp] : 0)) & 0xff;
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = colorType;
  return Buffer.concat([SIG, chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}

/** Crops an 8-bit RGB or RGBA PNG to the rectangle (x, y, w, h). */
export function cropPng(png: Buffer, x: number, y: number, w: number, h: number): Buffer {
  const img = decode(png);
  const { width, height, bpp, px } = img;
  if (x < 0 || y < 0 || x + w > width || y + h > height) throw new Error(`crop ${w}×${h}+${x}+${y} is outside ${width}×${height}`);
  const row = w * bpp;
  const out = Buffer.alloc(row * h);
  for (let r = 0; r < h; r++) px.copy(out, r * row, (y + r) * width * bpp + x * bpp, (y + r) * width * bpp + (x + w) * bpp);
  return encode({ ...img, width: w, height: h, px: out });
}

/**
 * A cut-out (an RGBA PNG on a clear background) made ready for the game: trimmed
 * to what's visible, then shrunk by a whole factor so its longer side is at most
 * `maxSide`, averaging with alpha so the edges stay clean.
 */
export function spritePng(png: Buffer, maxSide: number): Buffer {
  const img = decode(png);
  if (img.colorType !== 6) throw new Error('a sprite needs an alpha channel (RGBA)');
  const { width, height, px } = img;
  let x0 = width, y0 = height, x1 = -1, y1 = -1;
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++)
      if (px[(y * width + x) * 4 + 3] > 8) {
        x0 = Math.min(x0, x);
        x1 = Math.max(x1, x);
        y0 = Math.min(y0, y);
        y1 = Math.max(y1, y);
      }
  if (x1 < 0) throw new Error('the cut-out is empty');
  const f = Math.max(1, Math.ceil(Math.max(x1 - x0 + 1, y1 - y0 + 1) / maxSide));
  const w = Math.ceil((x1 - x0 + 1) / f), h = Math.ceil((y1 - y0 + 1) / f);
  const out = Buffer.alloc(w * h * 4);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      let r = 0, g = 0, b = 0, a = 0, n = 0;
      for (let dy = 0; dy < f; dy++)
        for (let dx = 0; dx < f; dx++) {
          const sx = x0 + x * f + dx, sy = y0 + y * f + dy;
          n++;
          if (sx > x1 || sy > y1) continue;
          const i = (sy * width + sx) * 4, al = px[i + 3];
          r += px[i] * al;
          g += px[i + 1] * al;
          b += px[i + 2] * al;
          a += al;
        }
      const o = (y * w + x) * 4;
      if (a) {
        out[o] = Math.round(r / a);
        out[o + 1] = Math.round(g / a);
        out[o + 2] = Math.round(b / a);
      }
      out[o + 3] = Math.round(a / n);
    }
  return encode({ ...img, width: w, height: h, px: out });
}
