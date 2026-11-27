import { Enigma, idx } from '../src/shared/enigma';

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

if (failed) {
  console.error(`${failed} check(s) failed`);
  process.exit(1);
}
