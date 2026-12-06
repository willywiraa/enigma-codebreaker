// A creature day's visitor in the scene (docs/gameplay.md, "Creature days"):
// a 3D seagull or cat, made from a photo by scripts/creatures.ts, that drops
// onto the rotor cover by the middle thumbwheel, fidgets there, and leaves when
// shooed. The models have no rig, so it moves as a whole and swaps its perched
// model for its flying (or leaping) one to come and go. It keeps its own clock
// from the frame loop, so the machine's speed-ups never hurry it.
import * as THREE from 'three';
import { GLTFLoader, type GLTFLoaderPlugin, type GLTFParser } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { Creature } from '../../shared/puzzle';
import type { Stage } from './stage';

type Pose = 'perched' | 'away';
type Vec = [number, number, number];

/**
 * Each model turned so it stands upright facing +z (perched: toward the camera)
 * or +x (away: the way it travels, which is screen right). The image-to-3D step
 * already leaves them so (y up, facing the photo's camera); a remade model that
 * comes out otherwise is turned here. Radians about x, y, z.
 */
const ORIENT: Record<Creature, Record<Pose, Vec>> = {
  seagull: { perched: [0, 0, 0], away: [0, 0, 0] },
  cat: { perched: [0, 0, 0], away: [0, 0, 0] },
};

/** Its height on the machine, in world units (the rotors are 0.5 apart). */
const HEIGHT: Record<Creature, Record<Pose, number>> = {
  seagull: { perched: 0.95, away: 0.6 },
  cat: { perched: 0.55, away: 0.6 },
};

/**
 * Where it comes from and goes to, from its perch, in the cover's frame (x right,
 * y up, z toward the front), and the bulge of the arc between: the seagull drops
 * in from the sky and flies off up it; the cat leaps up from the desk and off the far side.
 */
const PATH: Record<Creature, { from: Vec; to: Vec; lift: number }> = {
  seagull: { from: [-2.2, 2.4, 0.4], to: [2.6, 2.8, -0.2], lift: 0.4 },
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
const loaded = new Map<string, Promise<THREE.Object3D>>();

/** One model, upright, feet on its origin, at its height on the machine. */
function load(kind: Creature, pose: Pose): Promise<THREE.Object3D> {
  const key = `${kind}-${pose}`;
  let p = loaded.get(key);
  if (!p) {
    p = loader.loadAsync(`creatures/${key}.glb`).then((gltf) => {
      const model = gltf.scene;
      model.rotation.set(...ORIENT[kind][pose]);
      model.updateMatrixWorld(true);
      const box = new THREE.Box3().setFromObject(model);
      const size = box.getSize(new THREE.Vector3());
      const s = HEIGHT[kind][pose] / size.y;
      model.scale.setScalar(s);
      model.position.set(-((box.min.x + box.max.x) / 2) * s, -box.min.y * s, -((box.min.z + box.max.z) / 2) * s);
      model.traverse((o) => {
        if ((o as THREE.Mesh).isMesh) {
          o.castShadow = true;
          o.receiveShadow = true;
        }
      });
      const holder = new THREE.Group();
      holder.add(model);
      return holder;
    });
    loaded.set(key, p);
    p.catch(() => loaded.delete(key)); // a failed load can be tried again
  }
  return p;
}

/**
 * Both of a creature's models, fetched ahead so it lands without a wait, and
 * drawn once off-screen so its first frame on the machine doesn't stutter.
 */
export const loadCreature = (kind: Creature, stage: Stage) =>
  Promise.all([load(kind, 'perched'), load(kind, 'away')]).then(async (m) => {
    for (const o of m) await stage.warm(o);
    return m as [THREE.Object3D, THREE.Object3D];
  });

export class CreatureActor {
  private group = new THREE.Group();
  /** Turns it about the vertical to face the camera; the body moves inside it. */
  private body = new THREE.Group();
  private perched: THREE.Object3D;
  private away: THREE.Object3D;
  private stopFrame: () => void;
  private t = 0;
  /** How restless it is on its perch: 1 while it can still be shooed, a little once it has settled. */
  private fidget = 0;
  /** The move under way, run on this actor's own clock. */
  private move: { t: number; dur: number; fn: (k: number) => void; done: () => void } | null = null;
  private seat: THREE.Vector3;
  private v = new THREE.Vector3();
  /** Each model's own box (in its holder's frame), for where it is on screen. */
  private boxes = new Map<THREE.Object3D, THREE.Box3>();

  constructor(
    private stage: Stage,
    /** What it sits on: the rotor cover, which the thumbwheels' grips hang off. */
    private cover: THREE.Object3D,
    grip: THREE.Object3D,
    models: [THREE.Object3D, THREE.Object3D],
    private kind: Creature,
  ) {
    this.perched = models[0].clone();
    this.away = models[1].clone();
    for (const m of [this.perched, this.away]) this.boxes.set(m, new THREE.Box3().setFromObject(m));
    this.perched.visible = false;
    this.body.rotation.order = 'YXZ'; // turn to the camera, then lean
    this.body.add(this.perched, this.away);
    this.group.add(this.body);
    // on the cover's top plate, astride the middle thumbwheel
    this.seat = new THREE.Vector3(grip.position.x, 0.03, grip.position.z);
    this.group.position.copy(this.seat);
    this.group.visible = false;
    cover.add(this.group);
    this.stopFrame = stage.onFrame((dt) => this.frame(dt));
  }

  /** Down onto the rotors along an arc, then a little squash as it lands. */
  async land() {
    const p = PATH[this.kind];
    this.group.visible = true;
    await this.fly(new THREE.Vector3(...p.from).add(this.seat), this.seat, 0.95, p.lift, (k) => 1 - Math.pow(1 - k, 2.2));
    this.away.visible = false;
    this.perched.visible = true;
    await this.run(0.28, (k) => {
      const q = Math.sin(k * Math.PI) * (1 - k);
      this.perched.scale.set(1 + q * 0.5, 1 - q * 0.6, 1 + q * 0.5);
    });
    this.perched.scale.set(1, 1, 1);
    this.fidget = 1;
  }

  /** Off the way it came, and gone. */
  async shoo() {
    this.fidget = 0;
    this.perched.visible = false;
    this.away.visible = true;
    const p = PATH[this.kind];
    await this.fly(this.seat.clone(), new THREE.Vector3(...p.to).add(this.seat), 0.85, p.lift, (k) => k * k * (1.6 - 0.6 * k));
    this.dispose();
  }

  /** It has settled: just a slow breath from now on. */
  settle() {
    this.fidget = 0.25;
  }

  /** A tap once it has settled: it shrugs it off. */
  shrug() {
    if (this.move) return;
    void this.run(0.4, (k) => (this.perched.rotation.z = Math.sin(k * Math.PI * 3) * 0.12 * (1 - k)));
  }

  /** Its box on screen, for the tap area, and the top of its head, for the tag. */
  screenBox(): { left: number; top: number; width: number; height: number; head: { x: number; y: number } } | null {
    if (!this.group.visible) return null;
    const m = this.perched.visible ? this.perched : this.away;
    const box = this.boxes.get(m)!;
    let l = Infinity, t = Infinity, r = -Infinity, b = -Infinity;
    for (let i = 0; i < 8; i++) {
      this.v.set(i & 1 ? box.max.x : box.min.x, i & 2 ? box.max.y : box.min.y, i & 4 ? box.max.z : box.min.z).applyMatrix4(m.matrixWorld);
      const s = this.stage.project(this.v);
      l = Math.min(l, s.x);
      r = Math.max(r, s.x);
      t = Math.min(t, s.y);
      b = Math.max(b, s.y);
    }
    this.v.set((box.min.x + box.max.x) / 2, box.max.y, (box.min.z + box.max.z) / 2).applyMatrix4(m.matrixWorld);
    const head = this.stage.project(this.v);
    return { left: l, top: t, width: r - l, height: b - t, head };
  }

  dispose() {
    this.stopFrame();
    this.cover.remove(this.group);
  }

  /** From `a` to `b` along an arc that bulges up by `lift`, tilting into the climb or the drop. */
  private fly(a: THREE.Vector3, b: THREE.Vector3, dur: number, lift: number, e: (k: number) => number) {
    const mid = a.clone().lerp(b, 0.5);
    mid.y = Math.max(a.y, b.y) + lift;
    const at = new THREE.Vector3();
    return this.run(dur, (k) => {
      const u = e(k);
      // a quadratic curve through the bulge
      at.set(0, 0, 0)
        .addScaledVector(a, (1 - u) * (1 - u))
        .addScaledVector(mid, 2 * u * (1 - u))
        .addScaledVector(b, u * u);
      this.group.position.copy(at);
      const climb = 2 * (1 - u) * (mid.y - a.y) + 2 * u * (b.y - mid.y);
      this.away.rotation.z = THREE.MathUtils.clamp(climb * 0.18, -0.5, 0.5);
    });
  }

  private run(dur: number, fn: (k: number) => void) {
    this.move?.done();
    return new Promise<void>((done) => {
      this.move = { t: 0, dur, fn, done };
      fn(0);
    });
  }

  private frame(dt: number) {
    this.t += dt;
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
    // always facing the camera, turned about the vertical (a little off it, for a three-quarter view),
    // and leaning back from a camera that looks down on it, face up to it, so its face shows rather than its back
    this.cover.worldToLocal(this.v.copy(this.stage.camera.position)).sub(this.group.position);
    this.body.rotation.y = Math.atan2(this.v.x, this.v.z) - 0.35;
    const elevation = Math.atan2(this.v.y, Math.hypot(this.v.x, this.v.z));
    this.body.rotation.x = -THREE.MathUtils.clamp((elevation - 0.35) * 0.7, 0, 0.6);
    // restless on its perch: a hop and a wobble, easing to a breath once settled
    const f = this.fidget;
    if (f && !this.move) {
      const w = this.t * 9;
      this.perched.position.y = Math.max(0, Math.sin(w)) * 0.025 * f;
      this.perched.rotation.z = Math.sin(w * 0.5) * 0.06 * f;
      this.perched.scale.y = 1 + Math.sin(this.t * 2.4) * 0.015 * (1 - f);
    }
  }
}

