// The creatures that can turn up in part 2 (docs/gameplay.md, "Visitors"),
// made by hand in a 3D tool and exported as GLB into content/creatures/<creature>/
// (big raw exports, kept out of git), either
//   - rigged (four-legged) with its motions, as <creature>.glb: readied keeping
//     only the motions listed in src/shared/creatures.ts, into
//     public/creatures/<creature>.glb
//   - or, for a creature with no rig listed there (the birds), as a pair of still
//     models, <creature>-perched.glb (wings folded) and <creature>-flying.glb
//     (wings spread, coming in to land), readied into
//     public/creatures/<creature>-perched.glb and -flying.glb
//
//   npm run creatures            every creature that has its exports
//   npm run creatures -- pigeon  one
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { CREATURES, RIGS, type Creature } from '../src/shared/creatures';
import { finishRig, finishStill } from './glb';
import { ROOT } from './week-content';

const exported = (name: string, c: Creature) => `${ROOT}content/creatures/${c}/${name}.glb`;
const shipped = (name: string) => `${ROOT}public/creatures/${name}.glb`;
const mb = (n: number) => `${(n / 1048576).toFixed(1)} MB`;
const kb = (n: number) => `${(n / 1024).toFixed(0)} kB`;

const only = process.argv.slice(2).filter((a) => !a.startsWith('--'));
for (const c of only) if (!CREATURES.includes(c as Creature)) throw new Error(`no creature "${c}" (there are: ${CREATURES.join(', ')})`);
const which = (only.length ? only : CREATURES) as Creature[];
mkdirSync(`${ROOT}public/creatures`, { recursive: true });

for (const c of which) {
  const rig = RIGS[c];
  if (rig) {
    if (!existsSync(exported(c, c))) {
      console.log(`${c}: no export yet (save it as content/creatures/${c}/${c}.glb)`);
      continue;
    }
    const raw = readFileSync(exported(c, c));
    const { glb, motions } = await finishRig(raw, rig);
    writeFileSync(shipped(c), glb);
    console.log(`${c}: ${mb(raw.length)} → public/creatures/${c}.glb ${kb(glb.length)} (${motions.join(', ')})`);
    continue;
  }
  const poses = [`${c}-perched`, `${c}-flying`];
  const missing = poses.filter((p) => !existsSync(exported(p, c)));
  if (missing.length) {
    console.log(`${c}: no ${missing.map((p) => `content/creatures/${c}/${p}.glb`).join(' or ')} yet`);
    continue;
  }
  for (const p of poses) {
    const raw = readFileSync(exported(p, c));
    const glb = await finishStill(raw);
    writeFileSync(shipped(p), glb);
    console.log(`${p}: ${mb(raw.length)} → public/creatures/${p}.glb ${kb(glb.length)}`);
  }
}
