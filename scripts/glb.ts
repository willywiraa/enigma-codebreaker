// Readies a hand-made creature model for the game (docs/gameplay.md,
// "Visitors"). A raw export is big: pictures up to 4096 px and, for a rigged one,
// every motion it was given and keyframes for bones that never move. The game's
// copy of a rigged model keeps only the motions it plays, pins the root bone's
// travel over the ground (the game moves the creature itself) and drops tracks
// that only hold a bone where it rests; every model's copy stores the mesh
// compactly and shrinks the pictures to small JPEGs.
// Windows only: the pictures are re-encoded with the system's own imaging
// (System.Drawing) through PowerShell, so no image library is needed.
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { type Document, NodeIO } from '@gltf-transform/core';
import { KHRMeshQuantization } from '@gltf-transform/extensions';
import { dedup, prune, quantize, resample } from '@gltf-transform/functions';
import type { Rig } from '../src/shared/creatures';

/** A PNG or JPEG as a JPEG at most `side` pixels square, at the given quality. */
function toJpeg(image: Uint8Array, side: number, quality: number): Uint8Array {
  const dir = mkdtempSync(join(tmpdir(), 'glb-'));
  const src = join(dir, 'in.img');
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
  if (r.status !== 0) throw new Error(`could not re-encode a picture (Windows PowerShell needed): ${r.stderr || r.error}`);
  const jpg = readFileSync(out);
  rmSync(dir, { recursive: true, force: true });
  return jpg;
}

const io = new NodeIO().registerExtensions([KHRMeshQuantization]);

async function read(glb: Uint8Array): Promise<Document> {
  const doc = await io.readBinary(glb);
  // the exporting tool's own notes: nothing the game reads
  doc.getRoot().setExtras({});
  delete doc.getRoot().getAsset().extras;
  return doc;
}

/** What every model's copy gets: the mesh stored compactly, and the pictures as JPEGs at most `side` pixels. */
async function finish(doc: Document, side: number): Promise<Uint8Array> {
  const root = doc.getRoot();
  // three.js works out the normal map's tangents itself
  for (const mesh of root.listMeshes()) for (const prim of mesh.listPrimitives()) prim.setAttribute('TANGENT', null);
  // keyframes that a straight line between their neighbours would give anyway, what's left unused,
  // and the mesh stored as small integers (KHR_mesh_quantization, which three.js reads as it is)
  await doc.transform(resample(), prune(), dedup(), quantize());
  for (const t of root.listTextures()) {
    const image = t.getImage();
    if (image) t.setImage(toJpeg(image, side, 85)).setMimeType('image/jpeg');
  }
  return io.writeBinary(doc);
}

/** The game's copy of a still export (one pose, no rig): the pictures at most `side` pixels. */
export async function finishStill(glb: Uint8Array, side = 512): Promise<Uint8Array> {
  return finish(await read(glb), side);
}

/** The game's copy of a rigged export: its motions for `rig`, the pictures at most `side` pixels. */
export async function finishRig(glb: Uint8Array, rig: Rig, side = 512): Promise<{ glb: Uint8Array; motions: string[] }> {
  const doc = await read(glb);
  const root = doc.getRoot();

  // the motions the game plays, and no others
  const wanted = new Set(Object.values(rig.motions));
  const has = new Set(root.listAnimations().map((a) => a.getName()));
  const missing = [...wanted].filter((m) => !has.has(m));
  if (missing.length) throw new Error(`the export has no ${missing.join(', ')} (it has: ${[...has].join(', ')})`);
  for (const a of root.listAnimations()) if (!wanted.has(a.getName())) a.dispose();

  for (const a of root.listAnimations()) {
    for (const ch of a.listChannels()) {
      const node = ch.getTargetNode();
      const path = ch.getTargetPath();
      const out = ch.getSampler()?.getOutput();
      if (!node || !out || (path !== 'translation' && path !== 'rotation' && path !== 'scale')) continue;
      const values = out.getArray()!.slice();
      // the root keeps its rise and fall, but its travel over the ground is pinned where it rests
      if (node.getName() === rig.root && path === 'translation') {
        const [x, , z] = node.getTranslation();
        for (let i = 0; i < values.length; i += 3) {
          values[i] = x;
          values[i + 2] = z;
        }
        out.setArray(values);
      }
      // a track that only holds the bone where it rests does nothing: the bone rests there anyway
      const rest = path === 'translation' ? node.getTranslation() : path === 'rotation' ? node.getRotation() : node.getScale();
      if (values.every((v, i) => Math.abs(v - rest[i % rest.length]) < 1e-4)) {
        ch.getSampler()!.dispose();
        ch.dispose();
      }
    }
  }
  const motions = root.listAnimations().map((a) => a.getName());
  return { glb: await finish(doc, side), motions };
}
