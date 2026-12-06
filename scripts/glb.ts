// Re-encodes the textures inside a .glb (binary glTF) so the game ships them
// small: the image-to-3D models come with a large PNG, and a JPEG a quarter
// the area looks the same on a creature a few centimetres tall.
// Windows only: it uses the system's own imaging (System.Drawing) through
// PowerShell, so the stills step needs no image library.
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

interface Gltf {
  images?: { bufferView?: number; mimeType?: string }[];
  bufferViews: { buffer: number; byteOffset?: number; byteLength: number }[];
  buffers: { byteLength: number }[];
}

/** A PNG or JPEG as a JPEG at most `side` pixels square, at the given quality. */
function toJpeg(image: Buffer, side: number, quality: number): Buffer {
  const dir = mkdtempSync(join(tmpdir(), 'glb-'));
  const src = join(dir, 'in.png');
  const out = join(dir, 'out.jpg');
  writeFileSync(src, image);
  const ps = `
Add-Type -AssemblyName System.Drawing
$img = [System.Drawing.Image]::FromFile('${src}')
$s = [Math]::Min(1.0, ${side} / [Math]::Max($img.Width, $img.Height))
$w = [int]($img.Width * $s); $h = [int]($img.Height * $s)
$bmp = New-Object System.Drawing.Bitmap $w, $h
$g = [System.Drawing.Graphics]::FromImage($bmp)
$g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
$g.DrawImage($img, 0, 0, $w, $h)
$enc = [System.Drawing.Imaging.ImageCodecInfo]::GetImageEncoders() | Where-Object { $_.MimeType -eq 'image/jpeg' }
$p = New-Object System.Drawing.Imaging.EncoderParameters 1
$p.Param[0] = New-Object System.Drawing.Imaging.EncoderParameter ([System.Drawing.Imaging.Encoder]::Quality), ${quality}L
$bmp.Save('${out}', $enc, $p)
$g.Dispose(); $bmp.Dispose(); $img.Dispose()`;
  const r = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ps], { encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`could not re-encode a texture (Windows PowerShell needed): ${r.stderr || r.error}`);
  const jpg = readFileSync(out);
  rmSync(dir, { recursive: true, force: true });
  return jpg;
}

/** The .glb with every texture a JPEG of at most `side` pixels. Everything else is kept byte for byte. */
export function shrinkGlbTextures(glb: Buffer, side = 512, quality = 85): Buffer {
  if (glb.readUInt32LE(0) !== 0x46546c67) throw new Error('not a .glb');
  const jsonLen = glb.readUInt32LE(12);
  const json = JSON.parse(glb.toString('utf8', 20, 20 + jsonLen)) as Gltf;
  const binStart = 20 + jsonLen + 8;
  const bin = glb.subarray(binStart, binStart + glb.readUInt32LE(20 + jsonLen));
  const views = json.bufferViews.map((v) => bin.subarray(v.byteOffset ?? 0, (v.byteOffset ?? 0) + v.byteLength));
  for (const im of json.images ?? []) {
    if (im.bufferView === undefined) continue;
    views[im.bufferView] = toJpeg(views[im.bufferView], side, quality);
    im.mimeType = 'image/jpeg';
  }
  // the views laid out again, each on a 4-byte boundary, in one buffer
  const parts: Buffer[] = [];
  let at = 0;
  views.forEach((v, i) => {
    json.bufferViews[i].byteOffset = at;
    json.bufferViews[i].byteLength = v.length;
    json.bufferViews[i].buffer = 0;
    parts.push(v);
    at += v.length;
    const pad = (4 - (at % 4)) % 4;
    if (pad) parts.push(Buffer.alloc(pad));
    at += pad;
  });
  json.buffers = [{ byteLength: at }];
  let text = Buffer.from(JSON.stringify(json), 'utf8');
  if (text.length % 4) text = Buffer.concat([text, Buffer.alloc(4 - (text.length % 4), 0x20)]);
  const body = Buffer.concat(parts);
  const head = Buffer.alloc(12);
  head.writeUInt32LE(0x46546c67, 0);
  head.writeUInt32LE(2, 4);
  head.writeUInt32LE(12 + 8 + text.length + 8 + body.length, 8);
  const chunk = (type: number, data: Buffer) => {
    const h = Buffer.alloc(8);
    h.writeUInt32LE(data.length, 0);
    h.writeUInt32LE(type, 4);
    return Buffer.concat([h, data]);
  };
  return Buffer.concat([head, chunk(0x4e4f534a, text), chunk(0x004e4942, body)]);
}
