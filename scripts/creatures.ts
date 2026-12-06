// The creatures that can turn up in part 2 (docs/gameplay.md, "Creature days"),
// made by hand in a 3D tool: rigged (four-legged, or a bird) and given their
// motions, then exported as one GLB each, saved as
//   content/creatures/<creature>/<creature>.glb   the raw export (big; kept out of git)
// This readies each for the game, keeping only the motions listed in
// src/shared/creatures.ts, and writes
//   public/creatures/<creature>.glb               what the game loads
//
//   npm run creatures          every creature that has an export
//   npm run creatures -- cat   one
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { RIGS } from '../src/shared/creatures';
import { CREATURES, type Creature } from '../src/shared/puzzle';
import { finishRig } from './glb';
import { ROOT } from './week-content';

const exported = (c: Creature) => `${ROOT}content/creatures/${c}/${c}.glb`;
const shipped = (c: Creature) => `${ROOT}public/creatures/${c}.glb`;

const only = process.argv.slice(2).filter((a) => !a.startsWith('--'));
for (const c of only) if (!CREATURES.includes(c as Creature)) throw new Error(`no creature "${c}" (there are: ${CREATURES.join(', ')})`);
const which = (only.length ? only : CREATURES) as Creature[];
mkdirSync(`${ROOT}public/creatures`, { recursive: true });

for (const c of which) {
  const rig = RIGS[c];
  if (!rig) {
    console.log(`${c}: no rig in src/shared/creatures.ts yet (it plays as its old pair of still models)`);
    continue;
  }
  if (!existsSync(exported(c))) {
    console.log(`${c}: no export yet (save it as content/creatures/${c}/${c}.glb)`);
    continue;
  }
  const raw = readFileSync(exported(c));
  const { glb, motions } = await finishRig(raw, rig);
  writeFileSync(shipped(c), glb);
  console.log(`${c}: ${(raw.length / 1048576).toFixed(1)} MB → public/creatures/${c}.glb ${(glb.length / 1024).toFixed(0)} kB (${motions.join(', ')})`);
}
