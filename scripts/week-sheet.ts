// Step 5 of the weekly pipeline: the shot sheet. One page for whoever makes
// the week's clips in Google Flow: each new clip's still, its Flow prompt and
// the file name to save it under, plus the library clips each day plays.
//
// Run: npm run week:sheet -- --week 2   → content/weeks/week-02/shot-sheet.html
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { cameraMove, loadStyle, pickLibrary } from './library';
import { dateOfDay, firstDayOf, isMain, loadWeeks, weekDir, weekNumbers } from './week-content';

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

export function shotSheet(n: number): string {
  const weeks = loadWeeks();
  const week = weeks.find((w) => w.week === n);
  if (!week) throw new Error(`no week ${n}`);
  const all = weeks.flatMap((w) => w.days);
  const england = pickLibrary(all, 'england');
  const german = pickLibrary(all, 'german');
  const style = loadStyle();
  const dir = weekDir(n);
  const pad = String(n).padStart(2, '0');
  const days = week.days.map((d, i) => {
    const day = firstDayOf(n) + i;
    const p = d.part2!;
    const file = `day${i + 1}-unhinged.mp4`;
    const still = `stills/day${i + 1}-unhinged.png`;
    const motion = `${cameraMove(style, day)}, ${p.motion}`;
    const lib = (c: (typeof england)[number], setting: string) => (c ? `${c.id} <small>(${setting})</small>` : `<em>none made for ${setting} yet</em>`);
    return `
<section>
  <h2>Day ${i + 1} · ${esc(dateOfDay(day))} · ${esc(d.operator.callSign)}</h2>
  <div class="row">
    ${existsSync(dir + still) ? `<img src="${still}" alt="still for day ${i + 1}">` : `<div class="missing">No still yet:<br>npm run week:stills -- --week ${n}</div>`}
    <div>
      <p class="k">Still (subject)</p><p>${esc(p.shot)}</p>
      <p class="k">Flow prompt (paste this)</p><pre>${esc(motion)}</pre>
      <p class="k">Save as</p><pre>content/weeks/week-${pad}/clips/${file}</pre>
      <p class="k">Library clips this day plays</p>
      <p>England: ${lib(england[day], p.settings.england)} · German: ${lib(german[day], p.settings.german)}</p>
      <p class="k">Words (for checking, don't show players)</p><p>${p.england} · ${p.german} · ${p.unhinged}</p>
    </div>
  </div>
</section>`;
  });
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Shot sheet · week ${n}</title>
<style>
  body { margin: 0; padding: 24px 16px 48px; font: 15px/1.45 system-ui, sans-serif; background: #ece2c9; color: #1f1a15; }
  main { max-width: 900px; margin: 0 auto; }
  h1 { font-size: 22px; margin: 0 0 4px; } h2 { font-size: 16px; margin: 0 0 10px; }
  section { background: #f6efdc; border-radius: 6px; padding: 14px; margin: 14px 0; }
  .row { display: flex; gap: 16px; flex-wrap: wrap; }
  img, .missing { width: 180px; aspect-ratio: 9 / 16; object-fit: cover; border-radius: 4px; background: #ddcfae; }
  .missing { display: grid; place-items: center; text-align: center; font-size: 12px; padding: 8px; box-sizing: border-box; }
  .row > div { flex: 1; min-width: 240px; }
  .k { margin: 8px 0 2px; font-size: 11px; letter-spacing: .12em; text-transform: uppercase; color: #7d5a28; }
  p { margin: 0; } pre { margin: 0; white-space: pre-wrap; font: 13px ui-monospace, monospace; background: #fff8e6; padding: 6px 8px; border-radius: 4px; }
  ol { padding-left: 20px; }
</style></head><body><main>
<h1>Shot sheet · week ${n}</h1>
<p>${esc(week.plot)}</p>
<ol>
  <li>Check each still against the golden images (content/style-kit/golden/). If it doesn't belong to the set, redo it: <code>npm run week:stills -- --week ${n} --day N --force --seed 1</code>.</li>
  <li>In Flow: start from the still (never text alone), paste the prompt, Veo 3.1 Lite, one video per request.</li>
  <li>Redo a clip with glitches: extra fingers, melting planes, any text, the wrong flag.</li>
  <li>Download the best take and save it under the name shown.</li>
  <li>When all 7 are in: <code>npm run week:publish -- --week ${n}</code>.</li>
</ol>
${days.join('\n')}
</main></body></html>
`;
}

if (isMain(import.meta.url)) {
  const i = process.argv.indexOf('--week');
  const n = Number(i > 0 ? process.argv[i + 1] : weekNumbers().at(-1));
  const out = `${weekDir(n)}shot-sheet.html`;
  mkdirSync(weekDir(n), { recursive: true });
  writeFileSync(out, shotSheet(n));
  console.log(`wrote ${out}`);
}
