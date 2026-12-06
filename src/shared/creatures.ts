// Part 2's visitors (docs/gameplay.md, "Visitors"): which creatures come, what
// each can get up to, and the one a player meets on a day. Also each rigged
// creature's motions, by the names its hand-made export gives them:
// scripts/creatures.ts keeps only these motions in the game's copy, and
// src/client/scene/creature.ts plays them. A creature with no rig listed here
// (the birds: there's no rig for their wings) plays as a pair of still models.
import { mulberry32, seedOf } from './rng';

/** The creatures that can turn up in part 2 (each has its 3D models in public/creatures/). */
export const CREATURES = ['seagull', 'cat', 'pigeon'] as const;
export type Creature = (typeof CREATURES)[number];

/**
 * What a visitor gets up to, once the lamps have lit the message key:
 * - rotors: sits on the rotor cover, and the thumbwheels jam once it's down;
 * - keys: walks along the keys, and every key it treads on steps the rotors on;
 * - steal: perches on a key the message needs, and flies off with it;
 * - cable: perches on the front edge, tugs at a plug cable, and flies off with it.
 */
export const MISCHIEFS = ['rotors', 'keys', 'steal', 'cable'] as const;
export type Mischief = (typeof MISCHIEFS)[number];

/** Who can do what: walking the keys takes four legs, carrying something off takes wings. */
export const CAN: Record<Mischief, readonly Creature[]> = {
  rotors: ['seagull', 'cat', 'pigeon'],
  keys: ['cat'],
  steal: ['seagull', 'pigeon'],
  cable: ['seagull', 'pigeon'],
};

export interface Visit {
  creature: Creature;
  mischief: Mischief;
}

/**
 * The visitor a player meets on a day: picked at random from who they are and
 * the day, so it's the same each time they open it and differs from player to
 * player. Each mischief is as likely as the next. `want` narrows the pick (local testing).
 */
export function visitFor(player: string, day: string, want: Partial<Visit> = {}): Visit {
  const rnd = mulberry32(seedOf(`${player}|${day}`));
  const fits = (m: Mischief) => (!want.mischief || m === want.mischief) && (!want.creature || CAN[m].includes(want.creature));
  const ms = MISCHIEFS.filter(fits);
  const mischief = ms.length ? ms[Math.floor(rnd() * ms.length)] : 'rotors';
  const cs = CAN[mischief].filter((c) => !want.creature || c === want.creature);
  const from = cs.length ? cs : CAN[mischief];
  return { mischief, creature: from[Math.floor(rnd() * from.length)] };
}

export interface Motions {
  /** Gathering itself to leap, where it stands, before it leaves the ground. */
  crouch: string;
  /** In the air, looped for as long as the leap lasts. */
  air: string;
  /** Touching down. */
  land: string;
  /** On the machine while it can still be shooed, looped. */
  idle: string;
  /** Now and then while it can still be shooed. */
  restless?: string;
  /** Settled on the rotors for good, looped. */
  settled: string;
  /** A tap once it has settled. */
  shrug: string;
  /** Walking along the keys, looped. */
  walk?: string;
}

export interface Rig {
  /** The bone that carries it over the ground: its rise and fall stay in the motions, its travel is the game's. */
  root: string;
  motions: Motions;
}

export const RIGS: Partial<Record<Creature, Rig>> = {
  // a four-legged rig: cat motions, and a leopard's leap
  cat: {
    root: 'root',
    motions: {
      crouch: 'leopard_jump_start',
      air: 'leopard_jump_loop',
      land: 'leopard_jump_end',
      idle: 'cat_idle',
      restless: 'leopard_skill_shuaiwei',
      settled: 'cat_shuijiao',
      shrug: 'cat_sajiao',
      walk: 'Walking',
    },
  },
};
