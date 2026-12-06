// Part 2's visitor in the scene (docs/gameplay.md, "Visitors"): a 3D creature
// that comes down onto the machine (the rotor cover, a key, the keys' middle
// row, the front edge), fidgets or pecks there, walks along the keys, carries
// off what it took, and leaves. Where it goes, which way it faces and how fast
// it travels are the game's, run on the actor's own clock from the frame loop
// (so the machine's speed-ups never hurry it). How its body moves is up to its model:
// - a rigged model (src/shared/creatures.ts) plays its own motions: a crouch,
//   the leap, the landing, its idle, a walk, settling down, a reply to a tap;
// - a bird (no rig for its wings) is a pair of still models, one perched with
//   its wings folded and one flying in with them spread, swapped as it comes
//   and goes, with a squash, a wobble and a peck.
import * as THREE from 'three';
import { GLTFLoader, type GLTF, type GLTFLoaderPlugin, type GLTFParser } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { clone as cloneRigged } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { RIGS, type Creature, type Motions } from '../../shared/creatures';
import type { Stage } from './stage';

type Vec = [number, number, number];

/**
 * Its size on the machine, in world units (the rotors are 0.5 apart): a rigged
 * creature's length, nose to tail, or the height of a bird's perched model.
 */
const SIZE: Record<Creature, number> = { seagull: 0.95, cat: 1.15, pigeon: 0.75 };
/** A bird's wingspan, in its flying model. */
const SPAN: Partial<Record<Creature, number>> = { seagull: 1.7, pigeon: 1.35 };

/** A model turned about the vertical to face +z (the way the actor's code takes as its front). */
const FRONT: Partial<Record<Creature, number>> = { cat: -Math.PI / 2 };

/** On its perch, turned this far off facing the camera, for a three-quarter view. */
const TURN: Record<Creature, number> = { seagull: -0.35, cat: -0.4, pigeon: -0.35 };
/** How far it leans back, face up, toward a camera that looks down on it. */
const LEAN: Record<Creature, number> = { seagull: 0.7, cat: 0.25, pigeon: 0.7 };
/** How far a walking creature gets in one cycle of its walk, in world units, so its paws don't slide. */
const STRIDE: Partial<Record<Creature, number>> = { cat: 0.75 };

/**
 * Where it comes from and goes to, from its perch, in the machine's frame (x right,
 * y up, z toward the front), and the bulge of the arc between: a bird drops in
 * from the sky and flies off up it; the cat leaps up from the desk and off the far side.
 */
const SKY = { from: [-2.2, 2.4, 0.4] as Vec, to: [2.6, 2.8, -0.2] as Vec, lift: 0.4 };
const PATH: Record<Creature, { from: Vec; to: Vec; lift: number }> = {
  seagull: SKY,
  pigeon: SKY,
  cat: { from: [-2.0, -0.9, 0.6], to: [2.2, -0.9, 0.4], lift: 0.9 },
};

const MIN_FILTER: Record<number, THREE.MinificationTextureFilter> = {
  9728: THREE.NearestFilter,
  9729: THREE.LinearFilter,
  9984: THREE.NearestMipmapNearestFilter,
  9985: THREE.LinearMipmapNearestFilter,
  9986: THREE.NearestMipmapLinearFilter,
  9987: THREE.LinearMipmapLinearFilter,
};
const WRAP: Record<number, THREE.Wrapping> = { 33071: THREE.ClampToEdgeWrapping, 33648: THREE.MirroredRepeatWrapping, 10497: THREE.RepeatWrapping };

/**
 * The models' pictures, decoded straight from the GLB's bytes. GLTFLoader would
 * load each through a blob: URL, which a strict content policy (Reddit's webview)
 * may refuse, and then it quietly leaves the picture off: a white creature.
 */
class EmbeddedPictures implements GLTFLoaderPlugin {
  readonly name = 'embedded_pictures';
  constructor(private parser: GLTFParser) {}

  loadTexture(index: number): Promise<THREE.Texture> | null {
    const json = this.parser.json;
    const def = json.textures[index];
    const image = json.images?.[def.source];
    if (image?.bufferView === undefined || typeof createImageBitmap === 'undefined') return null;
    return this.parser.getDependency('bufferView', image.bufferView).then(async (bytes: ArrayBuffer) => {
      const bitmap = await createImageBitmap(new Blob([bytes], { type: image.mimeType }), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
      const texture = new THREE.Texture(bitmap);
      const sampler = json.samplers?.[def.sampler] ?? {};
      texture.flipY = false; // glTF's pictures are the right way up as they are
      texture.magFilter = sampler.magFilter === 9728 ? THREE.NearestFilter : THREE.LinearFilter;
      texture.minFilter = MIN_FILTER[sampler.minFilter] ?? THREE.LinearMipmapLinearFilter;
      texture.wrapS = WRAP[sampler.wrapS] ?? THREE.RepeatWrapping;
      texture.wrapT = WRAP[sampler.wrapT] ?? THREE.RepeatWrapping;
      texture.generateMipmaps = texture.minFilter !== THREE.NearestFilter && texture.minFilter !== THREE.LinearFilter;
      texture.needsUpdate = true;
      return texture;
    });
  }
}

const loader = new GLTFLoader().register((parser) => new EmbeddedPictures(parser));
const loaded = new Map<string, Promise<GLTF>>();

function loadGlb(name: string): Promise<GLTF> {
  let p = loaded.get(name);
  if (!p) {
    p = loader.loadAsync(`creatures/${name}.glb`);
    loaded.set(name, p);
    p.catch(() => loaded.delete(name)); // a failed load can be tried again
  }
  return p;
}

const meshesOf = (o: THREE.Object3D) => {
  const out: THREE.Mesh[] = [];
  o.traverse((m) => {
    if ((m as THREE.Mesh).isMesh) out.push(m as THREE.Mesh);
  });
  return out;
};

/** The side the shadow pass draws for a material's side (three.js draws a mesh's back faces into its shadow). */
const SHADOW_SIDE: Record<THREE.Side, THREE.Side> = { [THREE.FrontSide]: THREE.BackSide, [THREE.BackSide]: THREE.FrontSide, [THREE.DoubleSide]: THREE.DoubleSide };

/**
 * Each of a creature's meshes gets its own material for the shadow pass. three.js
 * otherwise shares one among every shadow-casting mesh, and readies a new shader
 * each time a mesh needs it set differently: a creature (rigged, and pictured)
 * would switch it back and forth with the machine's meshes, and stutter as it
 * appeared. Set up as the shadow pass will set it, so its shader can be readied ahead.
 */
function shadowMaterial(mesh: THREE.Mesh): THREE.MeshDepthMaterial {
  const m = mesh.material as THREE.MeshStandardMaterial;
  const shadow = new THREE.MeshDepthMaterial();
  shadow.side = m.shadowSide ?? SHADOW_SIDE[m.side];
  shadow.map = m.map;
  shadow.alphaMap = m.alphaMap;
  shadow.alphaTest = m.alphaTest;
  shadow.displacementMap = m.displacementMap;
  return shadow;
}

/** A copy of a model for one visit, with its meshes' shadow materials (a copy doesn't keep them). */
function copyOf(model: THREE.Object3D, rigged: boolean): THREE.Object3D {
  const copy = rigged ? cloneRigged(model) : model.clone();
  const from = meshesOf(model);
  meshesOf(copy).forEach((m, i) => (m.customDepthMaterial = from[i].customDepthMaterial));
  return copy;
}

/**
 * Stand-ins for a model's meshes wearing their shadow materials, for readying the
 * shadow pass's shaders ahead (a rigged one on the same skeleton).
 */
function shadowStandIns(model: THREE.Object3D): THREE.Object3D {
  const group = new THREE.Group();
  for (const m of meshesOf(model)) {
    const s = m as THREE.SkinnedMesh;
    if (s.isSkinnedMesh) {
      const twin = new THREE.SkinnedMesh(s.geometry, s.customDepthMaterial);
      twin.bind(s.skeleton, s.bindMatrix);
      group.add(twin);
    } else group.add(new THREE.Mesh(m.geometry, m.customDepthMaterial));
  }
  return group;
}

/**
 * A model standing on its holder's origin, centred over it, turned by `front`
 * and scaled so its height (or its length, its longest reach across: nose to
 * tail, or wingtip to wingtip) is `size`.
 */
function stand(model: THREE.Object3D, size: number, by: 'height' | 'length', front = 0): THREE.Group {
  model.rotation.y = front;
  model.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(model);
  const d = box.getSize(new THREE.Vector3());
  const s = size / (by === 'height' ? d.y : Math.max(d.x, d.z));
  model.scale.multiplyScalar(s);
  model.position.set(-((box.min.x + box.max.x) / 2) * s, -box.min.y * s, -((box.min.z + box.max.z) / 2) * s);
  for (const m of meshesOf(model)) {
    m.castShadow = true;
    m.receiveShadow = true;
    m.customDepthMaterial = shadowMaterial(m);
    // a rigged mesh moves away from where it was modelled: never culled for that
    if ((m as THREE.SkinnedMesh).isSkinnedMesh) m.frustumCulled = false;
  }
  const holder = new THREE.Group();
  holder.add(model);
  return holder;
}

/** A rigged creature: one model and its motions. */
interface RigModel {
  kind: 'rig';
  model: THREE.Object3D;
  clips: THREE.AnimationClip[];
}
/** A bird: a still model on its perch and one flying. */
interface PairModels {
  kind: 'pair';
  perched: THREE.Object3D;
  flying: THREE.Object3D;
}
export type CreatureModels = RigModel | PairModels;

/**
 * A creature's models, fetched ahead so it lands without a wait, and drawn once
 * off-screen so its first frame on the machine doesn't stutter.
 */
export async function loadCreature(kind: Creature, stage: Stage): Promise<CreatureModels> {
  if (RIGS[kind]) {
    const gltf = await loadGlb(kind);
    const model = stand(gltf.scene, SIZE[kind], 'length', FRONT[kind]);
    await stage.warm(model, shadowStandIns(model));
    return { kind: 'rig', model, clips: gltf.animations };
  }
  const [perched, flying] = await Promise.all([loadGlb(`${kind}-perched`), loadGlb(`${kind}-flying`)]);
  const pair: PairModels = {
    kind: 'pair',
    perched: stand(perched.scene, SIZE[kind], 'height', FRONT[kind]),
    flying: stand(flying.scene, SPAN[kind] ?? SIZE[kind] * 1.8, 'length', FRONT[kind]),
  };
  for (const o of [pair.perched, pair.flying]) await stage.warm(o, shadowStandIns(o));
  return pair;
}

/** How it behaves on its perch: fidgeting, pecking at what's under it, or settled there for good. */
export type Mood = 'restless' | 'peck' | 'settled';

/** How a creature's body moves, while the actor carries it about. */
interface Body {
  readonly object: THREE.Object3D;
  /** It faces the way it's going while in the air (else it keeps facing the camera). */
  readonly facesTravel: boolean;
  /** Gathering itself to leave the ground: the seconds before it does. */
  takeOff(): number;
  /** In the air, every frame: how steeply it's climbing (or dropping). */
  air(climb: number): void;
  /** Touching down: the seconds the landing takes. */
  touchDown(): number;
  /** On its perch: restless (or pecking) while it can still be shooed, calm once it has settled. */
  perch(mood: Mood): void;
  /** Walking, `pace` times its natural speed. */
  walk(pace: number): void;
  /** A tap once it has settled. */
  shrug(): void;
  update(dt: number): void;
  /** Where it is in the world now (for the tap area), and the top of its head (for the tag). */
  bounds(box: THREE.Box3, head: THREE.Vector3): void;
  dispose(): void;
}

/** A rigged creature: its own motions, cross-faded one into the next. */
class RigBody implements Body {
  readonly object: THREE.Object3D;
  readonly facesTravel = true;
  private mixer: THREE.AnimationMixer;
  private actions = new Map<keyof Motions, THREE.AnimationAction>();
  private now: keyof Motions | null = null;
  /** A motion played once, and what follows it, in seconds. */
  private then: { role: keyof Motions; in: number } | null = null;
  private mood: Mood | null = null;
  /** While restless: seconds to its next fit of restlessness. */
  private fit = 0;
  private bones: THREE.Object3D[] = [];
  private head: THREE.Object3D;
  /** How far its fur and feathers reach past its bones. */
  private margin: number;
  private v = new THREE.Vector3();

  constructor(m: RigModel, motions: Motions, size: number) {
    this.object = copyOf(m.model, true);
    this.object.traverse((o) => {
      if ((o as THREE.Bone).isBone) this.bones.push(o);
    });
    this.head = this.bones.find((b) => b.name === 'head') ?? this.bones.find((b) => /head/i.test(b.name)) ?? this.object;
    this.margin = size * 0.12;
    this.mixer = new THREE.AnimationMixer(this.object);
    for (const [role, name] of Object.entries(motions) as [keyof Motions, string][]) {
      const clip = THREE.AnimationClip.findByName(m.clips, name);
      if (clip) this.actions.set(role, this.mixer.clipAction(clip));
    }
  }

  /** Plays one of its motions, faded in over the last; the seconds it lasts. */
  private play(role: keyof Motions, { once = false, fade = 0.25, speed = 1 } = {}): number {
    const a = this.actions.get(role);
    if (!a) return 0;
    const was = this.now ? this.actions.get(this.now) : undefined;
    a.reset();
    a.setLoop(once ? THREE.LoopOnce : THREE.LoopRepeat, Infinity);
    a.clampWhenFinished = once;
    a.timeScale = speed;
    a.play();
    if (was && was !== a) a.crossFadeFrom(was, fade, false);
    this.now = role;
    this.then = null;
    return a.getClip().duration / speed;
  }

  /** Plays a motion once, then goes on to another, faded across its last moments. */
  private playOnce(role: keyof Motions, next: keyof Motions, speed = 1) {
    const d = this.play(role, { once: true, speed });
    if (d) this.then = { role: next, in: Math.max(0, d - 0.3) };
    return d;
  }

  takeOff() {
    this.mood = null;
    return this.play('crouch', { once: true, speed: 1.5, fade: 0.2 });
  }

  air() {
    if (this.now !== 'air') this.play('air', { fade: 0.15 });
  }

  touchDown() {
    return this.play('land', { once: true, fade: 0.1 });
  }

  perch(mood: Mood) {
    this.mood = mood === 'peck' ? 'restless' : mood;
    if (this.mood === 'restless') {
      this.play('idle', { fade: 0.3 });
      this.fit = 1.4;
    } else this.play('settled', { fade: 0.9 });
  }

  walk(pace: number) {
    this.mood = null;
    if (this.actions.has('walk')) this.play('walk', { fade: 0.3, speed: pace });
    else this.play('idle', { fade: 0.3 });
  }

  shrug() {
    if (this.mood !== 'settled' || this.now !== 'settled') return;
    // its reply to a tap, as long as a tap deserves, then back to sleep
    const d = this.play('shrug', { once: true, fade: 0.3 });
    this.then = { role: 'settled', in: Math.min(d, 3) };
  }

  update(dt: number) {
    if (this.then) {
      this.then.in -= dt;
      if (this.then.in <= 0) {
        const { role } = this.then;
        this.play(role, { fade: role === 'settled' ? 0.9 : 0.4 });
      }
    }
    // now and then while it can still be shooed, a fit of restlessness, then back to its idle
    if (this.mood === 'restless' && this.now === 'idle' && this.actions.has('restless')) {
      this.fit -= dt;
      if (this.fit <= 0) {
        this.playOnce('restless', 'idle');
        this.fit = 3;
      }
    }
    this.mixer.update(dt);
  }

  bounds(box: THREE.Box3, head: THREE.Vector3) {
    box.makeEmpty();
    for (const b of this.bones) box.expandByPoint(b.getWorldPosition(this.v));
    box.expandByScalar(this.margin);
    this.head.getWorldPosition(head);
    head.y += this.margin;
  }

  dispose() {
    this.mixer.stopAllAction();
    this.mixer.uncacheRoot(this.object);
  }
}

/** A bird: a still model on its perch, another flying (wings spread, coming in to land). */
class PairBody implements Body {
  readonly object = new THREE.Group();
  readonly facesTravel = false;
  private perched: THREE.Object3D;
  private flying: THREE.Object3D;
  /** Each model's own box, in its holder's frame. */
  private boxes = new Map<THREE.Object3D, THREE.Box3>();
  private t = 0;
  /** How restless it is on its perch: 1 while it can still be shooed, a little once settled. */
  private fidget = 0;
  /** Pecking at what's under it, rather than fidgeting. */
  private pecking = false;
  /** Seconds into the squash of its landing, or into a shrug. */
  private squash = -1;
  private shrugging = -1;

  constructor(m: PairModels) {
    this.perched = copyOf(m.perched, false);
    this.flying = copyOf(m.flying, false);
    for (const o of [this.perched, this.flying]) this.boxes.set(o, new THREE.Box3().setFromObject(o));
    this.perched.visible = false;
    this.object.add(this.perched, this.flying);
  }

  takeOff() {
    this.fidget = 0;
    this.pecking = false;
    this.perched.rotation.x = 0;
    this.perched.visible = false;
    this.flying.visible = true;
    return 0;
  }

  air(climb: number) {
    this.flying.rotation.z = THREE.MathUtils.clamp(climb * 0.18, -0.5, 0.5);
  }

  touchDown() {
    this.flying.visible = false;
    this.perched.visible = true;
    this.squash = 0;
    return 0.28;
  }

  perch(mood: Mood) {
    this.fidget = mood === 'settled' ? 0.25 : 1;
    this.pecking = mood === 'peck';
  }

  walk() {}

  shrug() {
    if (this.shrugging < 0 && this.squash < 0) this.shrugging = 0;
  }

  update(dt: number) {
    this.t += dt;
    const p = this.perched;
    if (this.squash >= 0) {
      this.squash += dt;
      const k = Math.min(1, this.squash / 0.28);
      const q = Math.sin(k * Math.PI) * (1 - k);
      p.scale.set(1 + q * 0.5, 1 - q * 0.6, 1 + q * 0.5);
      if (k >= 1) this.squash = -1;
      return;
    }
    if (this.shrugging >= 0) {
      this.shrugging += dt;
      const k = Math.min(1, this.shrugging / 0.4);
      p.rotation.z = Math.sin(k * Math.PI * 3) * 0.12 * (1 - k);
      if (k >= 1) this.shrugging = -1;
      return;
    }
    // pecking: a quick dip forward, over and over, with a shuffle between
    if (this.pecking) {
      const c = (this.t % 0.75) / 0.26;
      const dip = c < 1 ? Math.sin(c * Math.PI) : 0;
      p.rotation.x = dip * 0.55;
      p.position.y = 0;
      p.rotation.z = Math.sin(this.t * 4.5) * 0.04;
      return;
    }
    // restless on its perch: a hop and a wobble, easing to a breath once settled
    const f = this.fidget;
    if (f) {
      const w = this.t * 9;
      p.position.y = Math.max(0, Math.sin(w)) * 0.025 * f;
      p.rotation.z = Math.sin(w * 0.5) * 0.06 * f;
      p.scale.y = 1 + Math.sin(this.t * 2.4) * 0.015 * (1 - f);
    }
  }

  bounds(box: THREE.Box3, head: THREE.Vector3) {
    const m = this.perched.visible ? this.perched : this.flying;
    const own = this.boxes.get(m)!;
    box.copy(own).applyMatrix4(m.matrixWorld);
    head.set((own.min.x + own.max.x) / 2, own.max.y, (own.min.z + own.max.z) / 2).applyMatrix4(m.matrixWorld);
  }

  dispose() {}
}

export class CreatureActor {
  /** Where it is on the machine. */
  private group = new THREE.Group();
  /** Which way it faces, and its lean; the body moves inside it. */
  private turn = new THREE.Group();
  private body: Body;
  private stopFrame: () => void;
  /** The move under way, run on this actor's own clock. */
  private move: { t: number; dur: number; fn: (k: number) => void; done: () => void } | null = null;
  /** Where it's heading while it travels, from where it set off. */
  private heading: THREE.Vector3 | null = null;
  private yaw = NaN;
  /** Where it sits (or last stood), in its holder's frame. */
  private seat: THREE.Vector3;
  private v = new THREE.Vector3();
  private box = new THREE.Box3();
  private headAt = new THREE.Vector3();

  constructor(
    private stage: Stage,
    /** What it sits on: the rotor cover (which the thumbwheels' grips hang off), or the machine itself. */
    private holder: THREE.Object3D,
    /** Its perch, in the holder's frame: its feet go there. */
    seat: THREE.Vector3,
    models: CreatureModels,
    private kind: Creature,
  ) {
    const rig = RIGS[kind];
    this.body = models.kind === 'rig' && rig ? new RigBody(models, rig.motions, SIZE[kind]) : new PairBody(models as PairModels);
    this.turn.rotation.order = 'YXZ'; // turn, then lean
    this.turn.add(this.body.object);
    this.group.add(this.turn);
    this.seat = seat.clone();
    this.group.position.copy(this.seat);
    this.group.visible = false;
    holder.add(this.group);
    this.stopFrame = stage.onFrame((dt) => this.frame(dt));
  }

  /** Down onto its perch along an arc (it comes already in the air), then the landing. `touched`: its feet are down. */
  async land(touched?: () => void, mood: Mood = 'restless') {
    const p = PATH[this.kind];
    this.group.visible = true;
    await this.fly(new THREE.Vector3(...p.from).add(this.seat), this.seat, 0.95, p.lift, (k) => 1 - Math.pow(1 - k, 2.2));
    touched?.();
    await this.wait(this.body.touchDown());
    this.body.perch(mood);
  }

  /**
   * Walks from where it stands to `to` at `speed` (world units a second), telling
   * `step` where it is every frame. True if it got there; false if it was stopped.
   */
  walk(to: THREE.Vector3, speed: number, step?: (at: THREE.Vector3) => void): Promise<boolean> {
    const from = this.group.position.clone();
    const stride = STRIDE[this.kind];
    const clip = 0.67; // the walk's own cycle, in seconds
    this.body.walk(stride ? (speed * clip) / stride : 1);
    this.heading = to.clone().sub(from);
    let there = false;
    return this.run(from.distanceTo(to) / speed, (k) => {
      this.group.position.lerpVectors(from, to, k);
      step?.(this.group.position);
      there = k >= 1;
    }).then(() => {
      this.heading = null;
      this.seat.copy(this.group.position);
      return there;
    });
  }

  /**
   * Takes hold of `thing` where it is (it goes wherever the creature goes from
   * now on), and lifts it to `to` (in the creature's frame) or by `lift`.
   */
  carry(thing: THREE.Object3D, { to, lift }: { to?: THREE.Vector3; lift?: THREE.Vector3 }) {
    this.group.attach(thing);
    const from = thing.position.clone();
    const end = to ?? from.clone().add(lift ?? new THREE.Vector3());
    return this.run(0.3, (k) => thing.position.lerpVectors(from, end, k * k * (3 - 2 * k)));
  }

  /** Off the far side from wherever it is, with whatever it carries, and gone. */
  async leave() {
    const p = PATH[this.kind];
    const at = this.group.position.clone();
    const to = new THREE.Vector3(...p.to).add(at);
    this.heading = to.clone().sub(at);
    await this.wait(this.body.takeOff());
    await this.fly(at, to, 0.85, p.lift, (k) => k * k * (1.6 - 0.6 * k));
    this.dispose();
  }

  /** It has settled on its perch for good. */
  settle() {
    this.body.perch('settled');
  }

  /** A tap once it has settled: it answers, and stays. */
  shrug() {
    if (!this.move) this.body.shrug();
  }

  /** Its box on screen, for the tap area, and the top of its head, for the tag. */
  screenBox(): { left: number; top: number; width: number; height: number; head: { x: number; y: number } } | null {
    if (!this.group.visible) return null;
    this.body.bounds(this.box, this.headAt);
    const { min, max } = this.box;
    let l = Infinity, t = Infinity, r = -Infinity, b = -Infinity;
    for (let i = 0; i < 8; i++) {
      const s = this.stage.project(this.v.set(i & 1 ? max.x : min.x, i & 2 ? max.y : min.y, i & 4 ? max.z : min.z));
      l = Math.min(l, s.x);
      r = Math.max(r, s.x);
      t = Math.min(t, s.y);
      b = Math.max(b, s.y);
    }
    return { left: l, top: t, width: r - l, height: b - t, head: this.stage.project(this.headAt) };
  }

  dispose() {
    this.move?.done();
    this.move = null;
    this.stopFrame();
    this.body.dispose();
    this.holder.remove(this.group);
  }

  /** From `a` to `b` along an arc that bulges up by `lift`. */
  private fly(a: THREE.Vector3, b: THREE.Vector3, dur: number, lift: number, e: (k: number) => number) {
    const mid = a.clone().lerp(b, 0.5);
    mid.y = Math.max(a.y, b.y) + lift;
    const at = new THREE.Vector3();
    this.heading = b.clone().sub(a);
    return this.run(dur, (k) => {
      const u = e(k);
      // a quadratic curve through the bulge
      at.set(0, 0, 0)
        .addScaledVector(a, (1 - u) * (1 - u))
        .addScaledVector(mid, 2 * u * (1 - u))
        .addScaledVector(b, u * u);
      this.group.position.copy(at);
      this.body.air(2 * (1 - u) * (mid.y - a.y) + 2 * u * (b.y - mid.y));
    }).then(() => {
      this.heading = null;
    });
  }

  private wait(s: number) {
    return s > 0 ? this.run(s, () => {}) : Promise.resolve();
  }

  private run(dur: number, fn: (k: number) => void) {
    this.move?.done();
    return new Promise<void>((done) => {
      this.move = { t: 0, dur, fn, done };
      fn(0);
    });
  }

  private frame(dt: number) {
    const m = this.move;
    if (m) {
      m.t += dt;
      const k = Math.min(1, m.t / m.dur);
      m.fn(k);
      if (k >= 1) {
        this.move = null;
        m.done();
      }
    }
    this.body.update(dt);
    // on its perch it faces the camera, turned about the vertical a little off it for a three-quarter
    // view; a rigged creature turns to face the way it's going while it travels
    this.holder.worldToLocal(this.v.copy(this.stage.camera.position)).sub(this.group.position);
    const travelling = this.heading !== null && this.body.facesTravel;
    const want = travelling ? Math.atan2(this.heading!.x, this.heading!.z) : Math.atan2(this.v.x, this.v.z) + TURN[this.kind];
    if (Number.isNaN(this.yaw)) this.yaw = want;
    const off = THREE.MathUtils.euclideanModulo(want - this.yaw + Math.PI, Math.PI * 2) - Math.PI;
    this.yaw += off * (1 - Math.exp(-dt * 9));
    this.turn.rotation.y = this.yaw;
    // and leans back from a camera that looks down on it, face up to it
    const elevation = Math.atan2(this.v.y, Math.hypot(this.v.x, this.v.z));
    const lean = travelling ? 0 : -THREE.MathUtils.clamp((elevation - 0.35) * LEAN[this.kind], 0, 0.6);
    this.turn.rotation.x += (lean - this.turn.rotation.x) * (1 - Math.exp(-dt * 6));
  }
}
