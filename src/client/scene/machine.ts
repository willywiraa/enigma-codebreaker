// Procedural Enigma I. Units are decimetres: the case is 34 × 29 × 13 cm.
// x → operator's right, y → up, z → towards the operator.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { QWERTZ_ROWS, idx } from '../../shared/enigma';
import {
  atlasDisc,
  glowTexture,
  interceptSlipTexture,
  letterAtlas,
  nameplateTexture,
  rotorRingTexture,
  speckleTexture,
  woodTexture,
} from './textures';
import { ease, lerp, tween } from './tween';

export const W = 3.4;
export const D = 2.9;
export const H = 1.3;
const TOP = H - 0.015; // top panel surface
const ROTOR_X = [-0.5, 0, 0.5];
const ROTOR_AXIS = new THREE.Vector3(0, H - 0.2, -0.95);
const THUMB_R = 0.43; // thumbwheel radius, to the tips of its teeth
const COVER_TOP = TOP + 0.17;
const KEY_CAP = 0.25; // a key's cap top, above the panel
const KEY_ROWS_Z = [0.56, 0.86, 1.16];
const KEY_SPACING = 0.32;
const COVER_HINGE_Z = -1.33;
const PLUG_FACE_Z = D / 2 + 0.02;
const STEP = (Math.PI * 2) / 26;
const LID_OPEN = -1.83;

const rotorAngle = (p: number) => -Math.PI / 2 - p * STEP;

interface Key {
  group: THREE.Group;
  face: THREE.MeshPhysicalMaterial;
  rim: THREE.MeshStandardMaterial;
  press: number; // 0..1 travel
  target: number;
  hold: number; // seconds left before the key springs back
  hover: number; // 0..1: a finger resting on the cap
}
interface Lamp {
  mat: THREE.MeshStandardMaterial;
  glow: THREE.Sprite;
  level: number;
  target: number;
  hold: number; // seconds left on a flash
  pos: THREE.Vector3;
}
interface Rotor {
  spin: THREE.Group;
  thumb: THREE.MeshPhysicalMaterial;
  angle: number;
  target: number;
  speed: number; // rad/s while free-spinning
  hover: number;
  nudge: number; // brief brighten when a thumbwheel clicks round
  drag: number; // a finger part-way to the next notch (-0.5…0.5): the wheel follows it
}
interface Socket {
  letter: string;
  pos: THREE.Vector3; // world-space centre on the plate face
  hit: THREE.Mesh;
  ring: THREE.Mesh;
}
interface Cable {
  group: THREE.Group;
  tube: THREE.Mesh;
  kind: 'given' | 'player';
}
/** A part the player can work by hand: a key on the keyboard, or a rotor's thumbwheel (0 = left). */
export type Part = { key: string } | { rotor: number };

export class EnigmaMachine {
  readonly group = new THREE.Group();
  readonly lid = new THREE.Group();
  readonly cover = new THREE.Group();
  private keys = new Map<string, Key>();
  /** Keys a creature has carried off. */
  private taken = new Map<string, Key>();
  private lamps = new Map<string, Lamp>();
  private rotors: Rotor[] = [];
  private sockets = new Map<string, Socket>();
  private cables = new Map<string, Cable>();
  private socketHits: THREE.Mesh[] = [];
  private lampLight = new THREE.PointLight(0xffb560, 0, 2.2, 2);
  private slipMat!: THREE.MeshStandardMaterial;
  private spinning = false;
  /** Brass tag over the right-hand slot naming the rotor in it (turnover puzzle only). */
  private rotorTag: THREE.Sprite | null = null;
  private selected: string | null = null;
  private hovered: Part | null = null;
  private time = 0;

  readonly slipAnchor = new THREE.Object3D();
  readonly slipNormal = new THREE.Vector3();
  /** Where each thumbwheel pokes through the cover (left, middle, right), for the coach to point at. */
  readonly thumbGrips: THREE.Object3D[] = [];

  // shared materials
  private mats = (() => {
    const speckle = speckleTexture();
    speckle.repeat.set(5, 5);
    const wood = woodTexture([38, 19, 9], [92, 54, 27], 11, 1024, 512, 0.75);
    const woodLid = woodTexture([38, 19, 9], [92, 54, 27], 23, 1024, 512, 0.75);
    woodLid.rotation = Math.PI / 2;
    return {
      wood: new THREE.MeshPhysicalMaterial({ map: wood, roughness: 0.45, clearcoat: 0.55, clearcoatRoughness: 0.32 }),
      woodLid: new THREE.MeshPhysicalMaterial({ map: woodLid, roughness: 0.45, clearcoat: 0.55, clearcoatRoughness: 0.32 }),
      paint: new THREE.MeshStandardMaterial({
        color: 0x101010,
        roughness: 0.68,
        metalness: 0.3,
        roughnessMap: speckle,
        bumpMap: speckle,
        bumpScale: 0.06,
      }),
      well: new THREE.MeshStandardMaterial({ color: 0x0b0b0b, roughness: 0.9, side: THREE.BackSide }),
      chrome: new THREE.MeshStandardMaterial({ color: 0xdedede, metalness: 1, roughness: 0.16 }),
      brass: new THREE.MeshStandardMaterial({ color: 0xc69c5a, metalness: 1, roughness: 0.3 }),
      bakelite: new THREE.MeshPhysicalMaterial({ color: 0x17120f, roughness: 0.32, clearcoat: 0.6, clearcoatRoughness: 0.25 }),
      steel: new THREE.MeshStandardMaterial({ color: 0x8d8f91, metalness: 1, roughness: 0.38 }),
      cableGiven: new THREE.MeshPhysicalMaterial({ color: 0x1d1b19, roughness: 0.4, clearcoat: 0.4 }),
      cablePlayer: new THREE.MeshPhysicalMaterial({ color: 0x9a2a1c, roughness: 0.38, clearcoat: 0.5 }),
      hit: new THREE.MeshBasicMaterial({ visible: false }),
      ringIdle: new THREE.MeshBasicMaterial({ color: 0xffc56a, transparent: true, opacity: 0, depthWrite: false }),
    };
  })();

  constructor(slip: { no: string; date: string; op: string }) {
    this.buildCase();
    this.buildLid(slip);
    this.buildTopPanel();
    this.buildKeyboard();
    this.buildLampboard();
    this.buildRotors();
    this.buildPlugboard();
    this.lampLight.position.set(0, TOP + 0.3, 0);
    this.group.add(this.lampLight);
    this.group.traverse((o) => {
      if ((o as THREE.Mesh).isMesh && !(o as any).userData.noShadow) {
        o.castShadow = true;
        o.receiveShadow = true;
      }
    });
    this.setRotorPositions([0, 0, 0]);
  }

  // ------------------------------------------------------------------ build
  private buildCase() {
    const { wood, well } = this.mats;
    const t = 0.09;
    const wall = (w: number, h: number, d: number, x: number, y: number, z: number) => {
      const m = new THREE.Mesh(new RoundedBoxGeometry(w, h, d, 3, 0.035), wood);
      m.position.set(x, y, z);
      this.group.add(m);
      return m;
    };
    wall(W, H, t, 0, H / 2, D / 2 - t / 2); // front
    wall(W, H, t, 0, H / 2, -D / 2 + t / 2); // back
    wall(t, H, D - 0.02, -W / 2 + t / 2, H / 2, 0); // left
    wall(t, H, D - 0.02, W / 2 - t / 2, H / 2, 0); // right
    wall(W, t, D, 0, t / 2, 0); // floor
    // brass corner caps
    for (const sx of [-1, 1])
      for (const sz of [-1, 1]) {
        const cap = new THREE.Mesh(new RoundedBoxGeometry(0.16, H + 0.02, 0.16, 2, 0.03), this.mats.brass);
        cap.position.set(sx * (W / 2 - 0.05), H / 2, sz * (D / 2 - 0.05));
        cap.scale.set(1, 1, 1);
        this.group.add(cap);
      }
    // rotor well (only seen when the cover is up)
    const wellBox = new THREE.Mesh(new THREE.BoxGeometry(2.58, 0.7, 0.74), well);
    wellBox.position.set(0, TOP - 0.35, ROTOR_AXIS.z);
    wellBox.userData.noShadow = true;
    this.group.add(wellBox);
    // fold-down front flap lying on the desk
    const flap = new THREE.Mesh(new RoundedBoxGeometry(W - 0.04, 0.07, 1.05, 3, 0.03), wood);
    flap.position.set(0, 0.035, D / 2 + 0.53);
    this.group.add(flap);
    const hinge = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, W - 0.4, 12), this.mats.brass);
    hinge.rotation.z = Math.PI / 2;
    hinge.position.set(0, 0.05, D / 2 + 0.01);
    this.group.add(hinge);
  }

  private buildLid(slip: { no: string; date: string; op: string }) {
    const { woodLid, brass } = this.mats;
    const lid = this.lid;
    lid.position.set(0, H, -D / 2);
    const rimH = 0.38;
    const plate = new THREE.Mesh(new RoundedBoxGeometry(W, 0.08, D, 3, 0.035), woodLid);
    plate.position.set(0, rimH - 0.04, D / 2);
    lid.add(plate);
    const rim = (w: number, d: number, x: number, z: number) => {
      const m = new THREE.Mesh(new RoundedBoxGeometry(w, rimH, d, 3, 0.03), woodLid);
      m.position.set(x, rimH / 2, z);
      lid.add(m);
    };
    rim(W, 0.08, 0, D - 0.04);
    rim(W, 0.08, 0, 0.04);
    rim(0.08, D, -W / 2 + 0.04, D / 2);
    rim(0.08, D, W / 2 - 0.04, D / 2);
    // leather strap + brass catch on the outside
    const strap = new THREE.Mesh(
      new THREE.BoxGeometry(0.22, 0.01, D * 0.7),
      new THREE.MeshStandardMaterial({ color: 0x3b2516, roughness: 0.8 }),
    );
    strap.position.set(0, rimH + 0.005, D / 2);
    lid.add(strap);
    const catchM = new THREE.Mesh(new RoundedBoxGeometry(0.34, 0.12, 0.06, 2, 0.02), brass);
    catchM.position.set(0, rimH - 0.12, D + 0.01);
    lid.add(catchM);

    // inside: intercept slip + nameplate
    this.slipMat = new THREE.MeshStandardMaterial({ map: interceptSlipTexture(slip), roughness: 0.9 });
    const slipMesh = new THREE.Mesh(new THREE.PlaneGeometry(1.7, 1.06), this.slipMat);
    slipMesh.rotation.x = Math.PI / 2; // faces the operator once the lid is open
    slipMesh.position.set(0, rimH - 0.085, 1.72);
    slipMesh.userData.noShadow = true;
    slipMesh.receiveShadow = true;
    lid.add(slipMesh);
    this.slipAnchor.position.set(0, rimH - 0.09, 1.38);
    lid.add(this.slipAnchor);
    // drawing pins
    for (const [x, z] of [
      [-0.74, 2.16],
      [0.74, 2.16],
    ]) {
      const pin = new THREE.Mesh(new THREE.SphereGeometry(0.035, 12, 8), brass);
      pin.position.set(x, rimH - 0.09, z);
      lid.add(pin);
    }
    const plate2 = new THREE.Mesh(
      new THREE.PlaneGeometry(1.3, 0.32),
      new THREE.MeshStandardMaterial({ map: nameplateTexture('ENIGMA'), metalness: 0.85, roughness: 0.35 }),
    );
    plate2.rotation.x = Math.PI / 2;
    plate2.position.set(0, rimH - 0.083, 2.55);
    lid.add(plate2);

    lid.rotation.x = LID_OPEN;
    this.group.add(lid);
  }

  private buildTopPanel() {
    // black panel with a hole over the rotor well
    const iw = W - 0.17;
    const id = D - 0.17;
    const shape = new THREE.Shape();
    shape.moveTo(-iw / 2, -id / 2);
    shape.lineTo(iw / 2, -id / 2);
    shape.lineTo(iw / 2, id / 2);
    shape.lineTo(-iw / 2, id / 2);
    shape.closePath();
    const hole = new THREE.Path();
    // shape y maps to -z after rotation
    const z0 = -ROTOR_AXIS.z - 0.37;
    const z1 = -ROTOR_AXIS.z + 0.37;
    hole.moveTo(-1.29, z0);
    hole.lineTo(-1.29, z1);
    hole.lineTo(1.29, z1);
    hole.lineTo(1.29, z0);
    hole.closePath();
    shape.holes.push(hole);
    const geo = new THREE.ExtrudeGeometry(shape, { depth: 0.03, bevelEnabled: false });
    geo.rotateX(-Math.PI / 2);
    const panel = new THREE.Mesh(geo, this.mats.paint);
    panel.position.y = TOP - 0.03;
    this.group.add(panel);

    // rotor cover, hinged at the back
    const cover = this.cover;
    cover.position.set(0, COVER_TOP, COVER_HINGE_Z);
    const cw = 2.66;
    const cd = 0.78;
    const topShape = new THREE.Shape();
    topShape.moveTo(-cw / 2, 0);
    topShape.lineTo(cw / 2, 0);
    topShape.lineTo(cw / 2, cd);
    topShape.lineTo(-cw / 2, cd);
    topShape.closePath();
    const axisFromHinge = ROTOR_AXIS.z - COVER_HINGE_Z; // shape y = +z offset
    ROTOR_X.forEach((x) => {
      const win = new THREE.Path();
      const wx = x - 0.06;
      win.moveTo(wx - 0.075, axisFromHinge - 0.085);
      win.lineTo(wx + 0.075, axisFromHinge - 0.085);
      win.lineTo(wx + 0.075, axisFromHinge + 0.085);
      win.lineTo(wx - 0.075, axisFromHinge + 0.085);
      win.closePath();
      topShape.holes.push(win);
      const slot = new THREE.Path();
      const sx = x + 0.13;
      slot.moveTo(sx - 0.06, axisFromHinge - 0.29);
      slot.lineTo(sx + 0.06, axisFromHinge - 0.29);
      slot.lineTo(sx + 0.06, axisFromHinge + 0.29);
      slot.lineTo(sx - 0.06, axisFromHinge + 0.29);
      slot.closePath();
      topShape.holes.push(slot);
    });
    const topGeo = new THREE.ExtrudeGeometry(topShape, { depth: 0.028, bevelEnabled: true, bevelSize: 0.01, bevelThickness: 0.01, bevelSegments: 2 });
    // shape (x, y) → (x, 0, +y): rotate +90° about x then flip so y→z
    topGeo.rotateX(Math.PI / 2);
    const top = new THREE.Mesh(topGeo, this.mats.paint);
    top.position.y = 0.028;
    cover.add(top);
    const sideH = COVER_TOP - TOP;
    const side = (w: number, d: number, x: number, z: number) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, sideH, d), this.mats.paint);
      m.position.set(x, -sideH / 2, z);
      cover.add(m);
    };
    side(cw, 0.03, 0, 0.015);
    side(cw, 0.03, 0, cd - 0.015);
    side(0.03, cd, -cw / 2 + 0.015, cd / 2);
    side(0.03, cd, cw / 2 - 0.015, cd / 2);
    // window bezels
    ROTOR_X.forEach((x) => {
      const bez = new THREE.Mesh(new THREE.TorusGeometry(0.1, 0.012, 8, 4), this.mats.chrome);
      bez.rotation.x = Math.PI / 2;
      bez.rotation.z = Math.PI / 4;
      bez.scale.set(1.06, 1.2, 1);
      bez.position.set(x - 0.06, 0.04, axisFromHinge);
      cover.add(bez);
    });
    // finger targets over the thumbwheels where they poke through their slots
    ROTOR_X.forEach((x, i) => {
      const grip = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.16, 0.66), this.mats.hit);
      grip.position.set(x + 0.13, 0.06, axisFromHinge);
      grip.userData.rotor = i;
      grip.userData.noShadow = true;
      cover.add(grip);
      this.thumbGrips[i] = grip;
    });
    // knurled latch knob at the front
    const knob = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.05, 20), this.mats.steel);
    knob.position.set(1.05, 0.05, cd - 0.12);
    cover.add(knob);
    this.group.add(cover);
  }

  private buildKeyboard() {
    const capAtlas = letterAtlas({ bg: '#ddd2b8', fg: '#141110', scale: 0.62 });
    const stemGeo = new THREE.CylinderGeometry(0.022, 0.022, 0.22, 10);
    const bodyGeo = new THREE.CylinderGeometry(0.125, 0.13, 0.05, 32);
    const rimGeo = new THREE.TorusGeometry(0.127, 0.016, 10, 36);
    const capMat = new THREE.MeshPhysicalMaterial({
      map: capAtlas,
      roughness: 0.5,
      clearcoat: 0.3,
      clearcoatRoughness: 0.4,
      emissive: new THREE.Color(0xffd08a),
      emissiveMap: capAtlas,
      emissiveIntensity: 0,
    });
    // a generous invisible finger target, so the gaps between caps still count
    const hitGeo = new THREE.CylinderGeometry(0.158, 0.158, 0.28, 16);
    QWERTZ_ROWS.forEach((row, r) => {
      [...row].forEach((ch, i) => {
        const g = new THREE.Group();
        g.position.set((i - (row.length - 1) / 2) * KEY_SPACING, TOP, KEY_ROWS_Z[r]);
        const stem = new THREE.Mesh(stemGeo, this.mats.steel);
        stem.position.y = 0.11;
        const body = new THREE.Mesh(bodyGeo, this.mats.bakelite);
        body.position.y = 0.225;
        const faceMat = capMat.clone(); // its own, so one cap can warm under the cursor
        const face = new THREE.Mesh(atlasDisc(0.115, idx(ch)), faceMat);
        face.rotation.x = -Math.PI / 2;
        face.position.y = 0.2505;
        const rimMat = this.mats.chrome.clone();
        rimMat.emissive.set(0xffb85c);
        const rim = new THREE.Mesh(rimGeo, rimMat);
        rim.rotation.x = Math.PI / 2;
        rim.position.y = 0.245;
        const hit = new THREE.Mesh(hitGeo, this.mats.hit);
        hit.position.y = 0.14;
        hit.userData.noShadow = true;
        g.add(stem, body, face, rim, hit);
        g.userData.key = ch;
        this.group.add(g);
        this.keys.set(ch, { group: g, face: faceMat, rim: rimMat, press: 0, target: 0, hold: 0, hover: 0 });
      });
    });
  }

  private buildLampboard() {
    const glassAtlas = letterAtlas({ bg: '#1b1a17', fg: '#7d7564', scale: 0.6, ring: '#2c2a25' });
    const glowAtlas = letterAtlas({ bg: '#000000', fg: '#ffffff', scale: 0.6, ring: '#5a5a5a' });
    const glowTex = glowTexture();
    const ringGeo = new THREE.TorusGeometry(0.108, 0.014, 8, 36);
    const rowsZ = [-0.36, -0.08, 0.2];
    const spacing = 0.3;
    QWERTZ_ROWS.forEach((row, r) => {
      [...row].forEach((ch, i) => {
        const x = (i - (row.length - 1) / 2) * spacing;
        const mat = new THREE.MeshStandardMaterial({
          map: glassAtlas,
          emissiveMap: glowAtlas,
          emissive: new THREE.Color(0xffc062),
          emissiveIntensity: 0,
          roughness: 0.28,
          metalness: 0,
        });
        const disc = new THREE.Mesh(atlasDisc(0.1, idx(ch)), mat);
        disc.rotation.x = -Math.PI / 2;
        disc.position.set(x, TOP + 0.012, rowsZ[r]);
        disc.userData.noShadow = true;
        disc.receiveShadow = true;
        const ring = new THREE.Mesh(ringGeo, this.mats.paint);
        ring.rotation.x = Math.PI / 2;
        ring.position.set(x, TOP + 0.012, rowsZ[r]);
        const glow = new THREE.Sprite(
          new THREE.SpriteMaterial({ map: glowTex, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0 }),
        );
        glow.scale.setScalar(0.62);
        glow.position.set(x, TOP + 0.05, rowsZ[r]);
        glow.renderOrder = 5;
        this.group.add(disc, ring, glow);
        this.lamps.set(ch, { mat, glow, level: 0, target: 0, hold: 0, pos: new THREE.Vector3(x, TOP + 0.15, rowsZ[r]) });
      });
    });
  }

  private buildRotors() {
    const ringTex = rotorRingTexture();
    const ringSide = new THREE.MeshStandardMaterial({ map: ringTex, roughness: 0.5 });
    const ringGeo = new THREE.CylinderGeometry(0.35, 0.35, 0.2, 52, 1, false);
    ringGeo.rotateZ(-Math.PI / 2);
    const thumbGeo = (() => {
      const s = new THREE.Shape();
      const teeth = 40;
      for (let i = 0; i < teeth; i++) {
        const a0 = (i / teeth) * Math.PI * 2;
        const a1 = ((i + 0.45) / teeth) * Math.PI * 2;
        const a2 = ((i + 0.55) / teeth) * Math.PI * 2;
        const a3 = ((i + 1) / teeth) * Math.PI * 2;
        const ro = THUMB_R;
        const ri = 0.41;
        if (i === 0) s.moveTo(Math.cos(a0) * ro, Math.sin(a0) * ro);
        s.lineTo(Math.cos(a1) * ro, Math.sin(a1) * ro);
        s.lineTo(Math.cos(a2) * ri, Math.sin(a2) * ri);
        s.lineTo(Math.cos(a3) * ri, Math.sin(a3) * ri);
        s.lineTo(Math.cos(a3) * ro, Math.sin(a3) * ro);
      }
      const g = new THREE.ExtrudeGeometry(s, { depth: 0.08, bevelEnabled: true, bevelSize: 0.008, bevelThickness: 0.008, bevelSegments: 1, curveSegments: 1 });
      g.translate(0, 0, -0.04);
      g.rotateY(Math.PI / 2);
      return g;
    })();
    const coreGeo = new THREE.CylinderGeometry(0.3, 0.3, 0.36, 40);
    coreGeo.rotateZ(-Math.PI / 2);
    const hubGeo = new THREE.CylinderGeometry(0.09, 0.09, 0.42, 20);
    hubGeo.rotateZ(-Math.PI / 2);
    // spring-contact pins on the right face so the spin reads clearly
    const pinGeo = mergeGeometries(
      Array.from({ length: 26 }, (_, i) =>
        new THREE.SphereGeometry(0.014, 6, 4).translate(0.18, Math.cos(i * STEP) * 0.22, Math.sin(i * STEP) * 0.22),
      ),
    );

    const assembly = new THREE.Group();
    assembly.position.copy(ROTOR_AXIS);
    ROTOR_X.forEach((x, i) => {
      const spin = new THREE.Group();
      spin.position.x = x;
      const ring = new THREE.Mesh(ringGeo, [ringSide, this.mats.bakelite, this.mats.bakelite]);
      ring.position.x = -0.06;
      const thumbMat = this.mats.bakelite.clone();
      thumbMat.emissive.set(0xffb45e);
      const thumb = new THREE.Mesh(thumbGeo, thumbMat);
      thumb.position.x = 0.13;
      thumb.userData.rotor = i;
      const core = new THREE.Mesh(coreGeo, this.mats.steel);
      const hub = new THREE.Mesh(hubGeo, this.mats.chrome);
      spin.add(ring, thumb, core, hub, new THREE.Mesh(pinGeo, this.mats.brass));
      assembly.add(spin);
      this.rotors.push({ spin, thumb: thumbMat, angle: 0, target: 0, speed: 0, hover: 0, nudge: 0, drag: 0 });
    });
    // reflector (UKW) and entry wheel (ETW)
    const ukw = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.34, 0.16, 40).rotateZ(-Math.PI / 2), this.mats.steel);
    ukw.position.x = -1.02;
    const ukwHub = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 0.2, 24).rotateZ(-Math.PI / 2), this.mats.brass);
    ukwHub.position.x = -1.02;
    const etw = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.32, 0.14, 40).rotateZ(-Math.PI / 2), this.mats.bakelite);
    etw.position.x = 0.98;
    const axle = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 2.5, 12).rotateZ(-Math.PI / 2), this.mats.chrome);
    assembly.add(ukw, ukwHub, etw, axle);
    this.group.add(assembly);
  }

  private buildPlugboard() {
    const plate = new THREE.Mesh(new RoundedBoxGeometry(3.06, 1.0, 0.03, 2, 0.012), this.mats.paint);
    plate.position.set(0, 0.62, D / 2 + 0.005);
    this.group.add(plate);
    const labelAtlas = letterAtlas({ bg: '#121212', fg: '#e8e0cc', scale: 0.72 });
    const labelMat = new THREE.MeshStandardMaterial({ map: labelAtlas, roughness: 0.6 });
    const sockGeo = new THREE.CylinderGeometry(0.085, 0.09, 0.03, 28);
    sockGeo.rotateX(Math.PI / 2);
    const holeGeo = new THREE.CircleGeometry(0.024, 14);
    const holeMat = new THREE.MeshBasicMaterial({ color: 0x050505 });
    const hitGeo = new THREE.CircleGeometry(0.15, 16);
    const ringGeo = new THREE.RingGeometry(0.1, 0.135, 32);
    const rowsY = [0.95, 0.66, 0.37];
    const spacing = 0.32;
    QWERTZ_ROWS.forEach((row, r) => {
      [...row].forEach((ch, i) => {
        const x = (i - (row.length - 1) / 2) * spacing;
        const y = rowsY[r] - 0.04;
        const z = PLUG_FACE_Z;
        const label = new THREE.Mesh(atlasDisc(0.055, idx(ch)), labelMat);
        label.position.set(x, y + 0.135, z + 0.002);
        const sock = new THREE.Mesh(sockGeo, this.mats.bakelite);
        sock.position.set(x, y, z + 0.012);
        const h1 = new THREE.Mesh(holeGeo, holeMat);
        h1.position.set(x, y + 0.035, z + 0.028);
        const h2 = new THREE.Mesh(holeGeo, holeMat);
        h2.scale.setScalar(0.75);
        h2.position.set(x, y - 0.035, z + 0.028);
        const ring = new THREE.Mesh(ringGeo, this.mats.ringIdle.clone());
        ring.position.set(x, y, z + 0.03);
        ring.userData.noShadow = true;
        const hit = new THREE.Mesh(hitGeo, this.mats.hit);
        hit.position.set(x, y + 0.03, z + 0.04);
        hit.userData.letter = ch;
        hit.userData.noShadow = true;
        this.group.add(label, sock, h1, h2, ring, hit);
        this.socketHits.push(hit);
        this.sockets.set(ch, { letter: ch, pos: new THREE.Vector3(x, y, z + 0.03), hit, ring });
      });
    });
  }

  // ------------------------------------------------------------ rotors API
  setRotorPositions(p: number[]) {
    this.rotors.forEach((r, i) => {
      r.angle = r.target = rotorAngle(p[i]);
      r.speed = 0;
      r.drag = 0;
    });
    this.spinning = false;
  }

  /** Snaps rotor targets after a keypress; update() eases toward them. */
  stepTo(p: number[]) {
    this.rotors.forEach((r, i) => {
      const t = rotorAngle(p[i]);
      // always step forward (decreasing angle)
      let d = t - r.target;
      while (d > 0.0001) d -= Math.PI * 2;
      while (d < -Math.PI * 2 + 0.0001) d += Math.PI * 2;
      r.target += d;
    });
  }

  /** Turns one rotor by hand (its thumbwheel), `by` notches; + advances the window letter. */
  turnRotor(i: number, by: number) {
    const r = this.rotors[i];
    if (!r) return;
    this.spinning = false;
    r.target -= by * STEP;
    r.nudge = 1;
  }

  /** Holds rotor i part-way between notches, under a finger (0 lets it settle on its notch). */
  dragRotor(i: number, frac: number) {
    const r = this.rotors[i];
    if (r) r.drag = frac;
  }

  /**
   * The top of rotor i's thumbwheel, and where that point goes after one notch
   * forward (world space): how far a finger on the rim travels per notch.
   */
  thumbNotch(i: number): [THREE.Vector3, THREE.Vector3] {
    const top = new THREE.Vector3(ROTOR_X[i] + 0.13, ROTOR_AXIS.y + THUMB_R, ROTOR_AXIS.z);
    // a notch forward turns the top of the wheel away from the operator (-z)
    const next = top.clone().add(new THREE.Vector3(0, 0, -THUMB_R * STEP));
    return [this.group.localToWorld(top), this.group.localToWorld(next)];
  }

  /** The letters (0–25) showing in the rotor windows, once any motion settles. */
  rotorPositions(): [number, number, number] {
    const [l, m, r] = this.rotors.map((r) => ((Math.round((-Math.PI / 2 - r.target) / STEP) % 26) + 26) % 26);
    return [l, m, r];
  }

  /**
   * Swaps the rotor in slot i: lifts it clear of the well, `atTop` runs while
   * it's out (relabel the slot), then it drops back in and seats with a nudge.
   */
  async swapRotor(i: number, atTop?: () => void, dur = 0.9) {
    const r = this.rotors[i];
    const spin = r.spin;
    const turn = r.angle;
    await tween(dur * 0.42, (k) => {
      spin.position.y = lerp(0, 0.62, k);
      r.angle = r.target = turn - k * STEP * 3; // it turns a little in the hand
    }, ease.out);
    atTop?.();
    await tween(dur * 0.58, (k) => {
      spin.position.y = lerp(0.62, 0, k);
      r.angle = r.target = turn - STEP * 3 + k * STEP * 3;
    }, ease.outBack);
    spin.position.y = 0;
    r.angle = r.target = turn;
    r.nudge = 1;
  }

  /** A brief glow on rotor i's thumbwheel: it just moved on. */
  nudgeRotor(i: number) {
    this.rotors[i].nudge = 1;
  }

  /**
   * The rotors fall into step: all three wheels turn once round together, the
   * right one leading, and land back on the same letters. `landed(i)` fires as
   * wheel i settles, right to left.
   */
  async alignRotors(dur = 1, landed?: (i: number) => void) {
    const from = this.rotors.map((r) => r.target);
    const lag = [0.24, 0.12, 0]; // left, middle, right
    const done = [false, false, false];
    await tween(
      dur,
      (k) =>
        this.rotors.forEach((r, i) => {
          const t = Math.min(1, Math.max(0, (k - lag[i]) / (1 - lag[0])));
          r.angle = r.target = from[i] - Math.PI * 2 * ease.inOut(t);
          if (t >= 1 && !done[i]) {
            done[i] = true;
            r.nudge = 1.4;
            landed?.(i);
          }
        }),
      ease.linear,
    );
    // a full turn is no turn: back on the same angles, so nothing eases round again
    this.rotors.forEach((r, i) => (r.angle = r.target = from[i]));
  }

  /** Names the rotor in the right-hand slot on a brass tag over it; null takes the tag away. */
  setRotorTag(text: string | null) {
    if (!this.rotorTag) {
      this.rotorTag = new THREE.Sprite(new THREE.SpriteMaterial({ transparent: true }));
      this.rotorTag.scale.set(0.46, 0.115, 1);
      this.rotorTag.position.set(ROTOR_X[2], ROTOR_AXIS.y + 0.62, ROTOR_AXIS.z);
      this.rotorTag.userData.noShadow = true;
      this.group.add(this.rotorTag);
    }
    this.rotorTag.visible = !!text;
    if (!text) return;
    const m = this.rotorTag.material;
    m.map?.dispose();
    m.map = nameplateTexture(text);
    m.needsUpdate = true;
  }

  startSpin() {
    this.spinning = true;
    this.rotors.forEach((r, i) => (r.speed = [-2.4, -7, -19][i]));
  }

  /** Spins down and lands every rotor on its key letter with a few extra turns. */
  async landRotors(p: number[], dur = 1.6) {
    this.spinning = false;
    const from = this.rotors.map((r) => r.angle);
    const to = this.rotors.map((r, i) => {
      let t = rotorAngle(p[i]);
      while (t > r.angle - Math.PI * 2 * (1 + i)) t -= Math.PI * 2;
      return t;
    });
    await tween(
      dur,
      (k) =>
        this.rotors.forEach((r, i) => {
          r.angle = r.target = lerp(from[i], to[i], k);
        }),
      ease.outQuint,
    );
  }

  // -------------------------------------------------------------- keys / lamps
  pressKey(letter: string, hold = 0.09) {
    const k = this.keys.get(letter);
    if (!k) return;
    k.target = 1;
    k.hold = hold;
  }

  /** Holds a key down for as long as a finger stays on it. */
  holdKey(letter: string) {
    const k = this.keys.get(letter);
    if (!k) return;
    k.target = 1;
    k.hold = 0;
  }

  /** Lets a held key spring back, now or `after` seconds from now. */
  releaseKey(letter: string, after = 0) {
    const k = this.keys.get(letter);
    if (!k) return;
    k.target = after > 0 ? 1 : 0;
    k.hold = after;
  }

  /** The middle of key L's cap, on top, in the machine's frame. */
  keyCap(letter: string): THREE.Vector3 {
    const r = QWERTZ_ROWS.findIndex((row) => row.includes(letter));
    const row = QWERTZ_ROWS[r] ?? '';
    return new THREE.Vector3((row.indexOf(letter) - (row.length - 1) / 2) * KEY_SPACING, TOP + KEY_CAP, KEY_ROWS_Z[r] ?? 0);
  }

  /** Key L, taken off the keyboard whole (a creature makes off with it): it no longer moves with the machine. */
  takeKey(letter: string): THREE.Object3D | null {
    const k = this.keys.get(letter);
    if (!k) return null;
    this.keys.delete(letter);
    this.taken.set(letter, k);
    k.press = k.target = k.hover = 0;
    k.face.emissiveIntensity = k.rim.emissiveIntensity = 0;
    return k.group;
  }

  /** Key L back in its place on the keyboard. */
  returnKey(letter: string) {
    const k = this.taken.get(letter);
    if (!k) return;
    this.taken.delete(letter);
    const { x, z } = this.keyCap(letter);
    k.group.position.set(x, TOP, z);
    k.group.rotation.set(0, 0, 0);
    this.group.add(k.group);
    this.keys.set(letter, k);
  }

  /** A spot on the case's top front edge, straight above socket L. */
  ledgeAbove(letter: string): THREE.Vector3 {
    const s = this.sockets.get(letter);
    return new THREE.Vector3(s?.pos.x ?? 0, TOP, D / 2 - 0.1);
  }

  /** Socket L's face, in the machine's frame (where a plug goes in). */
  socketAt(letter: string): THREE.Vector3 {
    return this.sockets.get(letter)?.pos.clone() ?? new THREE.Vector3();
  }

  /** A cable pulled out of the plugboard whole (a creature makes off with it): out of the circuit, still in the scene. */
  takeCable(pair: string): { cable: THREE.Object3D; kind: 'given' | 'player' } | null {
    const key = this.cableKey(pair);
    const c = this.cables.get(key);
    if (!c) return null;
    this.cables.delete(key);
    return { cable: c.group, kind: c.kind };
  }

  /** The key or thumbwheel under a ray, unless something solid is in front of it. */
  partFromRay(ray: THREE.Raycaster): Part | null {
    for (const hit of ray.intersectObject(this.group, true)) {
      if ((hit.object as THREE.Sprite).isSprite) continue; // lamp halos are only light
      for (let o: THREE.Object3D | null = hit.object; o && o !== this.group; o = o.parent) {
        if (o.userData.key) return { key: o.userData.key as string };
        if (o.userData.rotor !== undefined) return { rotor: o.userData.rotor as number };
      }
      return null;
    }
    return null;
  }

  /** Marks the part under the cursor: its key sinks a touch and warms, its thumbwheel glows. */
  hover(part: Part | null) {
    this.hovered = part;
  }

  lamp(letter: string | null, on: boolean) {
    if (!letter) return;
    const l = this.lamps.get(letter);
    if (!l) return;
    l.target = on ? 1 : 0;
    l.hold = 0;
    if (on) {
      this.lampLight.position.copy(l.pos);
      this.lampLight.intensity = 1.6;
    }
  }

  /** Lights a lamp for `dur` seconds of game time. */
  flashLamp(letter: string, dur: number) {
    this.lamp(letter, true);
    const l = this.lamps.get(letter);
    if (l) l.hold = dur;
  }

  allLampsOff() {
    this.lamps.forEach((l) => (l.target = 0));
  }

  // -------------------------------------------------------------- plugboard API
  socketFromRay(ray: THREE.Raycaster): string | null {
    const hit = ray.intersectObjects(this.socketHits, false)[0];
    return hit ? (hit.object.userData.letter as string) : null;
  }

  selectSocket(letter: string | null) {
    this.selected = letter;
  }

  private cableKey(pair: string) {
    return [...pair].sort().join('');
  }

  /** Every cable in the plugboard right now, as letter pairs. */
  cablePairs() {
    return [...this.cables.keys()];
  }

  hasCable(letter: string) {
    for (const k of this.cables.keys()) if (k.includes(letter)) return k;
    return null;
  }

  cableKind(pair: string) {
    return this.cables.get(this.cableKey(pair))?.kind;
  }

  async addCable(pair: string, kind: 'given' | 'player', animate = true) {
    const key = this.cableKey(pair);
    if (this.cables.has(key)) return;
    const a = this.sockets.get(pair[0])!;
    const b = this.sockets.get(pair[1])!;
    const g = new THREE.Group();
    const mat = kind === 'given' ? this.mats.cableGiven : this.mats.cablePlayer;
    const plug = (s: Socket) => {
      const pg = new THREE.Group();
      const body = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.075, 0.13, 20).rotateX(Math.PI / 2), mat);
      body.position.z = 0.065;
      const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.078, 0.078, 0.025, 20).rotateX(Math.PI / 2), this.mats.brass);
      collar.position.z = 0.02;
      const boot = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.06, 0.06, 14).rotateX(Math.PI / 2), mat);
      boot.position.z = 0.155;
      pg.add(body, collar, boot);
      pg.position.copy(s.pos);
      return pg;
    };
    const pa = plug(a);
    const pb = plug(b);
    const za = a.pos.z + 0.18;
    const sag = Math.max(0.1, Math.min(a.pos.y, b.pos.y) - 0.32 - Math.abs(a.pos.x - b.pos.x) * 0.06);
    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(a.pos.x, a.pos.y, za),
      new THREE.Vector3(a.pos.x, a.pos.y - 0.12, za + 0.16),
      new THREE.Vector3((a.pos.x + b.pos.x) / 2, sag, za + 0.34),
      new THREE.Vector3(b.pos.x, b.pos.y - 0.12, za + 0.16),
      new THREE.Vector3(b.pos.x, b.pos.y, za),
    ]);
    const tubeGeo = new THREE.TubeGeometry(curve, 64, 0.022, 8, false);
    const tube = new THREE.Mesh(tubeGeo, mat);
    g.add(pa, pb, tube);
    g.traverse((o) => (o.castShadow = true));
    this.group.add(g);
    const cable: Cable = { group: g, tube, kind };
    this.cables.set(key, cable);
    if (animate) {
      const total = tubeGeo.index!.count;
      pa.position.z += 0.25;
      pb.position.z += 0.25;
      pb.visible = false;
      tubeGeo.setDrawRange(0, 0);
      await tween(0.22, (k) => (pa.position.z = a.pos.z + 0.25 * (1 - k)), ease.in);
      await tween(0.48, (k) => tubeGeo.setDrawRange(0, Math.floor((total * k) / 6) * 6), ease.out);
      pb.visible = true;
      await tween(0.22, (k) => (pb.position.z = b.pos.z + 0.25 * (1 - k)), ease.in);
    }
  }

  async removeCable(pair: string) {
    const key = this.cableKey(pair);
    const c = this.cables.get(key);
    if (!c) return;
    this.cables.delete(key);
    await tween(0.18, (k) => {
      c.group.position.z = k * 0.3;
      c.group.position.y = -k * 0.1;
    });
    this.group.remove(c.group);
    c.group.traverse((o) => (o as THREE.Mesh).geometry?.dispose());
  }

  clearCables() {
    for (const k of [...this.cables.keys()]) {
      const c = this.cables.get(k)!;
      this.group.remove(c.group);
      this.cables.delete(k);
    }
  }

  // ------------------------------------------------------------- lid & cover
  async openCover(open: boolean, dur = 0.9) {
    const from = this.cover.rotation.x;
    const to = open ? -1.72 : 0;
    await tween(dur, (k) => (this.cover.rotation.x = lerp(from, to, k)), open ? ease.inOut : ease.in);
  }

  setSlip(slip: { no: string; date: string; op: string; stamp?: string }) {
    this.slipMat.map?.dispose();
    this.slipMat.map = interceptSlipTexture(slip);
    this.slipMat.needsUpdate = true;
  }

  // ------------------------------------------------------------------- frame
  update(dt: number) {
    this.time += dt;
    const hovKey = this.hovered && 'key' in this.hovered ? this.hovered.key : null;
    const hovRotor = this.hovered && 'rotor' in this.hovered ? this.hovered.rotor : -1;
    // rotors
    this.rotors.forEach((r, i) => {
      if (this.spinning) {
        r.angle += r.speed * dt;
        r.target = r.angle;
      } else {
        r.angle += (r.target - r.drag * STEP - r.angle) * Math.min(1, dt * 22);
      }
      r.spin.rotation.x = r.angle;
      r.hover += ((i === hovRotor ? 1 : 0) - r.hover) * Math.min(1, dt * 14);
      r.nudge *= Math.exp(-dt * 7);
      r.thumb.emissiveIntensity = r.hover * 0.55 + r.nudge * 0.6;
    });
    // keys: a hovered cap sinks a touch (a finger resting on it), warms, and its chrome ring catches the light
    this.keys.forEach((k, L) => {
      if (k.hold > 0 && (k.hold -= dt) <= 0) k.target = 0;
      k.press += (k.target - k.press) * Math.min(1, dt * (k.target ? 40 : 18));
      k.hover += ((L === hovKey ? 1 : 0) - k.hover) * Math.min(1, dt * 16);
      k.group.position.y = TOP - k.press * 0.075 - k.hover * (1 - k.press) * 0.02;
      k.face.emissiveIntensity = k.hover * 0.5 + k.press * 0.15;
      k.rim.emissiveIntensity = k.hover * 1.4;
    });
    // lamps
    this.lamps.forEach((l) => {
      if (l.hold > 0 && (l.hold -= dt) <= 0) l.target = 0;
      l.level +=(l.target - l.level) * Math.min(1, dt * (l.target ? 30 : 9));
      l.mat.emissiveIntensity = l.level * 5;
      (l.glow.material as THREE.SpriteMaterial).opacity = l.level * 0.85;
    });
    this.lampLight.intensity *= Math.exp(-dt * 6);
    // socket rings: pulse the selected one, breathe free ones in patch mode
    this.sockets.forEach((s) => {
      const m = s.ring.material as THREE.MeshBasicMaterial;
      const want = s.letter === this.selected ? 0.75 + 0.25 * Math.sin(this.time * 9) : 0;
      m.opacity += (want - m.opacity) * Math.min(1, dt * 14);
    });
  }

  /** World position of a lamp, socket or rotor window, for camera framing / overlays. */
  worldOf(what: 'rotors' | 'plugboard' | 'keyboard' | 'lamps' | 'machine'): THREE.Vector3 {
    switch (what) {
      case 'rotors':
        return new THREE.Vector3(0, COVER_TOP, ROTOR_AXIS.z);
      case 'plugboard':
        return new THREE.Vector3(0, 0.62, PLUG_FACE_Z);
      case 'keyboard':
        return new THREE.Vector3(0, TOP, 0.86);
      case 'lamps':
        return new THREE.Vector3(0, TOP, -0.08);
      default:
        return new THREE.Vector3(0, 1.3, -0.3);
    }
  }
}
