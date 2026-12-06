// The creatures that can turn up in part 2 (docs/gameplay.md, "Creature days"):
// each in two poses, perched on the rotors and on its way off, made once on
// fal.ai (FAL_KEY) and kept in the repo:
//   1. a photo, cut out:  content/creatures/<creature>-<pose>.png (the source, not shipped)
//   2. a 3D model of it:  public/creatures/<creature>-<pose>.glb (what the game loads)
//
//   npm run creatures                      models for every creature (pictures made first if missing)
//   npm run creatures -- cat               one creature
//   npm run creatures -- cat --pictures    its pictures again too (a new seed: --seed 7)
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { CREATURES, type Creature } from '../src/shared/puzzle';
import { shrinkGlbTextures } from './glb';
import { spritePng } from './png';
import { ROOT, loadEnv } from './week-content';

export type Pose = 'perched' | 'away';

const LOOK = 'photograph, full body in frame, isolated on a plain white background, soft even studio light, sharp focus, no shadow';

const PROMPTS: Record<Creature, Record<Pose, string>> = {
  seagull: {
    perched: `A scruffy herring gull standing on its feet, wings folded, head cocked with a greedy look, three-quarter view facing left, ${LOOK}`,
    away: `A herring gull taking off, wings raised wide, legs dangling, flying up and to the right, seen from the side, ${LOOK}`,
  },
  cat: {
    perched: `A ginger tabby cat lying in a loaf pose, paws tucked under, eyes half closed, smug, three-quarter view facing left, ${LOOK}`,
    away: `A ginger tabby cat leaping away in mid-air, legs stretched, tail up, jumping to the right, seen from the side, ${LOOK}`,
  },
};

/** The longest side of a cut-out: plenty for the image-to-3D step. */
const MAX_SIDE = 360;
const picture = (c: Creature, pose: Pose) => `${ROOT}content/creatures/${c}-${pose}.png`;
const model = (c: Creature, pose: Pose) => `${ROOT}public/creatures/${c}-${pose}.glb`;

async function fal<T>(model: string, body: Record<string, unknown>): Promise<T> {
  const res = await fetch(`https://fal.run/${model}`, {
    method: 'POST',
    headers: { Authorization: `Key ${process.env.FAL_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`fal.ai ${model} ${res.status}: ${(await res.text()).slice(0, 300)}`);
  return (await res.json()) as T;
}

async function download(url: string) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`could not download ${url} (${res.status})`);
  return Buffer.from(await res.arrayBuffer());
}

/** The photo, cut out of its white background. */
async function makePicture(creature: Creature, pose: Pose, seed: number) {
  const photo = await fal<{ images?: { url: string }[] }>('fal-ai/flux/dev', {
    prompt: PROMPTS[creature][pose],
    image_size: 'square_hd',
    num_inference_steps: 28,
    seed,
  });
  const url = photo.images?.[0]?.url;
  if (!url) throw new Error('fal.ai returned no image');
  // the white background off, keeping the feathers' and fur's soft edges
  const cut = await fal<{ image?: { url: string } }>('fal-ai/birefnet', { image_url: url, model: 'General Use (Heavy)', operating_resolution: '1024x1024', output_format: 'png' });
  if (!cut.image?.url) throw new Error('fal.ai returned no cut-out');
  const png = spritePng(await download(cut.image.url), MAX_SIDE);
  writeFileSync(picture(creature, pose), png);
  console.log(`${creature}-${pose}.png  ${(png.length / 1024).toFixed(0)} kB`);
}

/** The cut-out as a textured 3D model (about 6,000 triangles), its texture a small JPEG. */
async function makeModel(creature: Creature, pose: Pose) {
  const image_url = `data:image/png;base64,${readFileSync(picture(creature, pose)).toString('base64')}`;
  const res = await fal<{ model_mesh?: { url: string } }>('fal-ai/trellis', { image_url, texture_size: 1024, mesh_simplify: 0.95 });
  if (!res.model_mesh?.url) throw new Error('fal.ai returned no model');
  const glb = shrinkGlbTextures(await download(res.model_mesh.url));
  writeFileSync(model(creature, pose), glb);
  console.log(`${creature}-${pose}.glb  ${(glb.length / 1024).toFixed(0)} kB`);
}

loadEnv();
if (!process.env.FAL_KEY) throw new Error('FAL_KEY is not set (put it in the environment or in .env)');
const args = process.argv.slice(2);
const seedAt = args.indexOf('--seed');
const seed = seedAt >= 0 ? Number(args[seedAt + 1]) : 1;
const only = args.filter((a, i) => !a.startsWith('--') && (seedAt < 0 || i !== seedAt + 1));
const which = (only.length ? only : CREATURES) as Creature[];
for (const c of which) if (!CREATURES.includes(c)) throw new Error(`no creature "${c}" (there are: ${CREATURES.join(', ')})`);
const pictures = args.includes('--pictures');
mkdirSync(`${ROOT}content/creatures`, { recursive: true });
mkdirSync(`${ROOT}public/creatures`, { recursive: true });
await Promise.all(
  which.flatMap((c) =>
    (['perched', 'away'] as Pose[]).map(async (pose) => {
      if (pictures || !existsSync(picture(c, pose))) await makePicture(c, pose, seed);
      await makeModel(c, pose);
    }),
  ),
);
