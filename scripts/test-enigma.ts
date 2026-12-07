import { Enigma, idx, kickLetter, type RotorName } from '../src/shared/enigma';
import week from '../src/shared/week.json';
import tutorial from '../src/shared/tutorial.json';
import { ROTOR_STAGE } from '../src/shared/puzzle';

let failed = 0;
function check(name: string, got: string, want: string) {
  const ok = got === want;
  if (!ok) failed++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}\n      got  ${got}\n      want ${want}`);
}

// Textbook vector: I-II-III, rings AAA, start AAA, no plugs.
check(
  'I II III / AAA / AAA',
  new Enigma({ rotors: ['I', 'II', 'III'], rings: [0, 0, 0], positions: [0, 0, 0], plugs: [] }).run('AAAAA'),
  'BDZGO',
);

// Double-step: I-II-III starting at ADU steps to ADV, AEW, BFX.
{
  const e = new Enigma({ rotors: ['I', 'II', 'III'], rings: [0, 0, 0], positions: [0, 3, 20], plugs: [] });
  const seen: string[] = [];
  for (let i = 0; i < 3; i++) seen.push(e.press('A').positions.map((p) => String.fromCharCode(65 + p)).join(''));
  check('double step from ADU', seen.join(' '), 'ADV AEW BFX');
}

// Operation Barbarossa message (1941), first part: II-IV-V, rings BUL, start BLA, 10 plugs.
check(
  'Barbarossa II IV V / BUL / BLA',
  new Enigma({
    rotors: ['II', 'IV', 'V'],
    rings: [idx('B'), idx('U'), idx('L')],
    positions: [idx('B'), idx('L'), idx('A')],
    plugs: ['AV', 'BS', 'CG', 'DL', 'FU', 'HZ', 'IN', 'KM', 'OW', 'RX'],
  }).run('EDPUDNRGYSZRCXNUYTPOMRMBOFKTBZREZKMLXLVEFGUEYSIOZVEQMIKUBPMMYLKLTTDEISMDICAGYKUACTCDOMOHWXMUUIAUBSTSLRNBZSZWNRFXWFYSSXJZVIJHIDISHPRKLKAYUPADTXQSPINQMATLPIFSVKDASCTACDPBOPVHJK'),
  'AUFKLXABTEILUNGXVONXKURTINOWAXKURTINOWAXNORDWESTLXSEBEZXSEBEZXUAFFLIEGERSTRASZERIQTUNGXDUBROWKIXDUBROWKIXOPOTSCHKAXOPOTSCHKAXUMXEINSAQTDREINULLXUHRANGETRETENXANGRIFFXINFXRGTX',
);

// Reciprocity: decrypting with the same key returns the plaintext.
{
  const key = { rotors: ['IV', 'I', 'V'] as const, rings: [3, 17, 9], positions: [11, 2, 24], plugs: ['XT', 'QO', 'AB'] };
  const plain = 'NORTHSEAWEATHERFOGATDAWN';
  const c = new Enigma(key as any).run(plain);
  check('reciprocity', new Enigma(key as any).run(c), plain);
}

// pressTable: each step's table must agree with pressing a key at that step.
{
  const key = { rotors: ['III', 'V', 'II'] as const, rings: [5, 0, 19], positions: [7, 4, 25], plugs: ['AQ', 'MT', 'ZE'] };
  const plain = 'THECOOKWASOURMAN';
  const viaPress = new Enigma(key as any).run(plain);
  const e = new Enigma(key as any);
  const viaTable = [...plain].map((c) => String.fromCharCode(65 + e.pressTable()[idx(c)])).join('');
  check('pressTable matches press', viaTable, viaPress);
}

// Rotor turnover test runs: in every turnover puzzle the right rotor's notch
// reads with no noise, and every wrong rotor leaves some, ending (or starting)
// exactly where it kicked. The tiles' kick letters are Royal Flags Wave Kings Above.
check('kick letters', (['I', 'II', 'III', 'IV', 'V'] as RotorName[]).map(kickLetter).join(''), 'RFWKA');
{
  const days = (Array.isArray(week) ? week : Object.values(week)).flat() as any[];
  const puzzles = [...days, tutorial as any].filter((p) => p && p.turnoverAt !== undefined && p.key);
  let n = 0;
  for (const p of puzzles) {
    const key = { ...p.key, plugs: p.given };
    const truth = new Enigma(key).pressAll(p.cipher);
    const noise = (r: RotorName) =>
      new Enigma(key, { rightNotchOf: r })
        .pressAll(p.cipher)
        .map((s, i) => (s.positions[0] !== truth[i].positions[0] || s.positions[1] !== truth[i].positions[1] ? 'x' : '.'))
        .join('');
    for (const r of ['I', 'II', 'III', 'IV', 'V'] as RotorName[]) {
      const got = noise(r);
      const right = r === p.key.rotors[2];
      if (right) check(`turnover ${n}: rotor ${r} (right) has no noise`, got, '.'.repeat(got.length));
      else check(`turnover ${n}: rotor ${r} (wrong) has noise from letter ${p.turnoverAt + 1} or before`, String(got.includes('x') && got.indexOf('x') <= p.turnoverAt && got.lastIndexOf('x') >= p.turnoverAt - 1), 'true');
    }
    n++;
  }
  // no day has the Rotor stage while it's switched off, so there may be none to test
  if (ROTOR_STAGE) check('turnover puzzles found', String(n > 0), 'true');
  else console.log(`SKIP  turnover puzzles: the Rotor stage is switched off (${n} found)`);
}

if (failed) {
  console.error(`${failed} check(s) failed`);
  process.exit(1);
}
