// Step 5 of the weekly pipeline: the shot sheet. One page for whoever makes
// the week's clips in Google Flow: three new clips a day (England, German,
// unhinged), each with its still, its Flow prompt and the file name to save it under.
//
// Run: npm run week:sheet -- --week 2   → content/weeks/week-02/shot-sheet.html
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { ENDINGS, type Ending } from '../src/shared/endings';
import { flowPrompt, loadStyle } from './clips';
import { clipBase, dateOfDay, firstDayOf, isMain, loadWeeks, weekDir, weekNumbers, type WeekDay } from './week-content';

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

const TITLE: Record<Ending, string> = { england: 'England', german: 'German', unhinged: 'Unhinged' };

/** When the ending's clip plays, and the card it leads into: what the clip has to show. */
function plays(p: NonNullable<WeekDay['part2']>, e: Ending): string {
  const q = (s: string) => `“${esc(s)}”`;
  if (e === 'england') return `Plays when the tape prints ${p.england}. Card: ${q(p.lines.england)}`;
  if (e === 'unhinged') return `Plays when the tape prints ${p.unhinged}. Card: ${q(p.lines.unhinged)}`;
  return `Plays when the tape prints ${p.german}, gibberish, or nothing. Cards: ${q(p.lines.decoy)} · ${q(p.lines.gibberish)} · ${q(p.lines.lost)}`;
}

export function shotSheet(n: number): string {
  const weeks = loadWeeks();
  const week = weeks.find((w) => w.week === n);
  if (!week) throw new Error(`no week ${n}`);
  const style = loadStyle();
  const dir = weekDir(n);
  const pad = String(n).padStart(2, '0');
  const days = week.days.map((d, i) => {
    const day = firstDayOf(n) + i;
    const p = d.part2!;
    const clips = ENDINGS.map((e) => {
      const base = clipBase(i, e);
      const still = `stills/${base}.png`;
      const scene = p.scenes?.[e];
      const prompt = scene?.camera && scene.beats?.length === 3 && scene.sound ? flowPrompt(style, scene) : '(no scene written yet)';
      const image = existsSync(dir + still)
        ? `<img src="${still}" alt="${e} still for day ${i + 1}">`
        : `<div class="missing">No still yet:<br>npm run week:stills -- --week ${n}</div>`;
      return `
  <div class="row">
    ${image}
    <div>
      <h3>${TITLE[e]}</h3>
      <p class="note">${plays(p, e)}</p>
      <p class="k">Still (subject)</p><p>${esc(scene?.shot ?? '')}</p>
      <p class="k">Flow prompt (paste all of it) <button class="copy" type="button">Copy</button></p><pre>${esc(prompt)}</pre>
      <p class="k">Captions (the game types these over the clip: not for Flow)</p><p>${scene?.captions?.length ? scene.captions.map(esc).join('<br>') : '(none written yet)'}</p>
      <p class="k">Save as</p><pre>content/weeks/week-${pad}/clips/${base}.mp4</pre>
    </div>
  </div>`;
    });
    return `
<section>
  <h2>Day ${i + 1} · ${esc(dateOfDay(day))} · ${esc(d.operator.callSign)}</h2>
  <p class="k">Words (for checking, don't show players)</p><p>${p.england} · ${p.german} · ${p.unhinged}</p>
  ${p.creature ? `<p class="k">Creature day</p><p>A ${p.creature} lands on the rotors in part 2. Left there, it jams them and the tape prints ${p.unhinged}: the unhinged clip stars the ${p.creature}.</p>` : ''}
  ${clips.join('\n')}
</section>`;
  });
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Shot sheet · week ${n}</title>
<style>
  body { margin: 0; padding: 24px 16px 48px; font: 15px/1.45 system-ui, sans-serif; background: #ece2c9; color: #1f1a15; }
  main { max-width: 900px; margin: 0 auto; }
  h1 { font-size: 22px; margin: 0 0 4px; } h2 { font-size: 17px; margin: 0 0 4px; } h3 { font-size: 15px; margin: 0 0 2px; }
  section { background: #f6efdc; border-radius: 6px; padding: 14px; margin: 14px 0; }
  .row { display: flex; gap: 16px; flex-wrap: wrap; margin-top: 14px; padding-top: 14px; border-top: 1px solid #ddcfae; }
  img, .missing { width: 180px; aspect-ratio: 9 / 16; object-fit: cover; border-radius: 4px; background: #ddcfae; }
  .missing { display: grid; place-items: center; text-align: center; font-size: 12px; padding: 8px; box-sizing: border-box; }
  .row > div { flex: 1; min-width: 240px; }
  .note { font-size: 13px; color: #5a4a33; }
  .k { margin: 8px 0 2px; font-size: 11px; letter-spacing: .12em; text-transform: uppercase; color: #7d5a28; }
  p { margin: 0; } pre { margin: 0; white-space: pre-wrap; font: 13px ui-monospace, monospace; background: #fff8e6; padding: 6px 8px; border-radius: 4px; }
  ol { padding-left: 20px; }
  .copy { margin-left: 8px; font: 11px system-ui, sans-serif; letter-spacing: .06em; text-transform: none; padding: 2px 10px; border: 1px solid #c9a063; border-radius: 3px; background: #fff8e6; color: #7d5a28; cursor: pointer; }
</style></head><body><main>
<h1>Shot sheet · week ${n}</h1>
<p>${esc(week.plot)}</p>
<ol>
  <li>21 new clips this week, three a day, and none is ever reused. Flow's daily credits don't roll over, so make about three clips a day rather than all 21 at once.</li>
  <li>Check each still against the golden images (content/style-kit/golden/). If it doesn't belong to the set, redo it: <code>npm run week:stills -- --week ${n} --day N --ending german --force --seed 1</code>.</li>
  <li>In Flow: Frames to Video, with the still as the first frame (never text alone). Set Veo 3.1 Lite, portrait 9:16, one output. Copy the clip's whole prompt below and paste it as it is: the camera move, three timed beats and the closing lines that hold the poster look.</li>
  <li>Redo a clip with glitches: extra fingers, melting planes, any text, the wrong flag.</li>
  <li>Download the best take and save it under the name shown.</li>
  <li>When all 21 are in: <code>npm run week:publish -- --week ${n}</code>.</li>
</ol>
${days.join('\n')}
</main>
<script>
  // copies a clip's whole prompt; where the clipboard is blocked, selects it for Ctrl+C
  async function copy(pre) {
    try {
      await navigator.clipboard.writeText(pre.textContent);
      return true;
    } catch {}
    const range = document.createRange();
    range.selectNodeContents(pre);
    getSelection().removeAllRanges();
    getSelection().addRange(range);
    try {
      return document.execCommand('copy');
    } catch {
      return false;
    }
  }
  document.addEventListener('click', async (ev) => {
    const b = ev.target.closest('.copy');
    if (!b) return;
    b.textContent = (await copy(b.parentElement.nextElementSibling)) ? 'Copied' : 'Selected: press Ctrl+C';
    setTimeout(() => (b.textContent = 'Copy'), 2000);
  });
</script>
</body></html>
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
