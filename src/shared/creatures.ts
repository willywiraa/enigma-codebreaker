// The creatures made as one rigged model with its motions (docs/gameplay.md,
// "Creature days"), by the names their hand-made export gives the motions.
// scripts/creatures.ts keeps only these motions in the game's copy, and
// src/client/scene/creature.ts plays them. A creature not listed here still
// plays as its old pair of still models.
import type { Creature } from './puzzle';

export interface Motions {
  /** Gathering itself to leap, where it stands, before it leaves the ground. */
  crouch: string;
  /** In the air, looped for as long as the leap lasts. */
  air: string;
  /** Touching down. */
  land: string;
  /** On the rotors while it can still be shooed, looped. */
  idle: string;
  /** Now and then while it can still be shooed. */
  restless?: string;
  /** Settled on the rotors for good, looped. */
  settled: string;
  /** A tap once it has settled. */
  shrug: string;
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
    },
  },
};
