// Step 4 of the weekly pipeline: one still per day on fal.ai, the first frame
// of that day's unhinged clip. Every prompt is the style kit's prefix plus the
// day's subject; the model, settings and LoRA come from the kit, and each day
// has a fixed seed, so a rerun gives the same image.
//
// Run: npm run week:stills -- --week 2           missing stills only
//      npm run week:stills -- --week 2 --day 3 --force   redo one (new seed: add --seed 7)
//      npm run week:stills -- --library          the stills for library clips not made yet
// Runs on the dev's PC only, never in the Reddit app: the key stays in the local .env
// (FAL_KEY) and only the finished clips ship. Costs about $0.02–0.075 per image.
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { loadLibrary, isMade, loadStyle, type StyleKit } from './library';
import { cropPng, pngSize } from './png';
import { firstDayOf, isMain, loadEnv, loadWeek, weekDir, weekNumbers } from './week-content';

interface FalImage {
  url: string;
  width: number;
  height: number;
}

/**
 * Generates one image with the style kit and saves it as a PNG of the frame's
 * size. The image is made a little larger (the kit's overscan) and trimmed, which
 * cuts the paper border and the scribbled "signature" FLUX likes to put in poster corners.
 */
export async function still(style: StyleKit, subject: string, seed: number, out: string) {
  const key = process.env.FAL_KEY;
  if (!key) throw new Error('FAL_KEY is not set (put it in the environment or in .env)');
  const im = style.image;
  const { width, height } = style.frame;
  const o = im.overscan ?? { side: 0, top: 0, bottom: 0 };
  const body: Record<string, unknown> = {
    ...im.settings,
    image_size: { width: width + 2 * o.side, height: height + o.top + o.bottom },
    prompt: `${im.prefix} ${subject}`,
    seed,
    ...(im.lora.path ? { loras: [{ path: im.lora.path, scale: im.lora.scale }] } : {}),
    ...(im.negativeField && im.negative ? { [im.negativeField]: im.negative } : {}),
  };
  const res = await fetch(`https://fal.run/${im.model}`, {
    method: 'POST',
    headers: { Authorization: `Key ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`fal.ai ${res.status}: ${(await res.text()).slice(0, 300)}`);
  const json = (await res.json()) as { images?: FalImage[] };
  const img = json.images?.[0];
  if (!img) throw new Error('fal.ai returned no image');
  const file = await fetch(img.url);
  if (!file.ok) throw new Error(`could not download the image (${file.status})`);
  const png = Buffer.from(await file.arrayBuffer());
  const got = pngSize(png);
  // Trim the overscan; if fal.ai returned another size, crop the frame from its centre instead.
  const x = got.width === width + 2 * o.side ? o.side : Math.max(0, (got.width - width) >> 1);
  const y = got.height === height + o.top + o.bottom ? o.top : Math.max(0, (got.height - height) >> 1);
  const fits = got.width >= width && got.height >= height;
  writeFileSync(out, fits ? cropPng(png, x, y, width, height) : png);
}

if (isMain(import.meta.url)) {
  loadEnv();
  const arg = (name: string) => {
    const i = process.argv.indexOf(name);
    return i > 0 ? process.argv[i + 1] : null;
  };
  const force = process.argv.includes('--force');
  const extraSeed = Number(arg('--seed') ?? 0);
  const style = loadStyle();
  if (!style.image.lora.path) console.warn('No LoRA in the style kit yet: stills use the style prefix alone (see content/style-kit/README.md).');

  if (process.argv.includes('--library')) {
    const dir = fileURLToPath(new URL('../content/library/stills/', import.meta.url));
    mkdirSync(dir, { recursive: true });
    for (const [i, c] of loadLibrary().entries()) {
      const out = `${dir}${c.id}.png`;
      if (isMade(c) || (existsSync(out) && !force)) continue;
      await still(style, c.shot, 9000 + i + extraSeed, out);
      console.log(`✓ library ${c.id}`);
    }
  } else {
    const n = Number(arg('--week') ?? weekNumbers().at(-1));
    const only = arg('--day') ? Number(arg('--day')) : null;
    const week = loadWeek(n);
    const dir = `${weekDir(n)}stills/`;
    mkdirSync(dir, { recursive: true });
    for (const [i, d] of week.days.entries()) {
      if (only !== null && only !== i + 1) continue;
      if (!d.part2) continue;
      const out = `${dir}day${i + 1}-unhinged.png`;
      if (existsSync(out) && !force) {
        console.log(`· day ${i + 1}: still already there`);
        continue;
      }
      await still(style, d.part2.shot, firstDayOf(n) + i + 1 + extraSeed, out);
      console.log(`✓ day ${i + 1}: ${d.part2.shot}`);
    }
    console.log(`Stills in content/weeks/week-${String(n).padStart(2, '0')}/stills/. Next: npm run week:sheet -- --week ${n}`);
  }
}
