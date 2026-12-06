import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { glowTexture, woodTexture } from './textures';
import { ease, lerp, tween, updateTweens } from './tween';

export interface Shot {
  target: [number, number, number];
  /** Azimuth around y, 0 = in front of the machine (+z). */
  theta: number;
  /** Polar angle from straight up. */
  phi: number;
  /** Half-width and half-height (world units) that must stay in frame. */
  fit: [number, number];
}

/** Screen space the machine must stay clear of, in CSS px (panels over the canvas). */
export interface SafeArea {
  top: number;
  bottom: number;
  /** A panel down the right-hand side (part 2's slip on a wide screen). */
  right?: number;
}

/** A press on something the player works by hand (a key, a thumbwheel): it owns the gesture until release. */
export interface Grip {
  /** Pointer travel since the press, in CSS pixels. */
  move?(dx: number, dy: number): void;
  release(): void;
}

export const SHOTS = {
  home: { target: [0, 1.6, -0.3], theta: -0.62, phi: 1.1, fit: [2.75, 2.25] },
  crib: { target: [0, 1.22, -0.2], theta: 0, phi: 0.78, fit: [1.75, 1.3] },
  rotors: { target: [0, 1.35, -0.95], theta: -0.3, phi: 0.9, fit: [1.6, 0.9] },
  plugboard: { target: [0, 0.62, 1.55], theta: 0, phi: 1.32, fit: [1.62, 0.72] },
  typing: { target: [0, 1.25, 0.15], theta: 0.12, phi: 0.62, fit: [1.75, 1.25] },
  result: { target: [0, 1.65, -0.3], theta: 0.55, phi: 1.12, fit: [2.8, 2.3] },
  /**
   * Part 2: close, over the operator's shoulder: the rotors to roll, the lamps to
   * read and the keys to press. Centred between the thumbwheels and the front row
   * of keys, so a short screen trims both ends evenly instead of losing the keys.
   */
  part2: { target: [0, 1.35, 0.2], theta: 0, phi: 0.5, fit: [1.5, 1.25] },
} satisfies Record<string, Shot>;

export class Stage {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(32, 1, 0.1, 80);
  readonly controls: OrbitControls;
  private composer: EffectComposer;
  private bloom: UnrealBloomPass;
  private dust!: THREE.Points;
  private timer = new THREE.Timer();
  private elapsed = 0;
  private safe: Required<SafeArea> = { top: 0, bottom: 0, right: 0 };
  private shot: Shot = SHOTS.home;
  private following = false; // camera driven by a tween, not the user
  private flight = 0;
  private idleTimer = 0;
  private userOrbiting = false;
  readonly raycaster = new THREE.Raycaster();
  private listeners: ((dt: number) => void)[] = [];
  onTap: ((ray: THREE.Raycaster, ev: PointerEvent) => void) | null = null;
  onHover: ((ray: THREE.Raycaster | null) => void) | null = null;
  /** A pointer went down: return a grip to hold that part, so the camera stays put instead of orbiting. */
  onGrab: ((ray: THREE.Raycaster, ev: PointerEvent) => Grip | null) | null = null;
  /** A wheel turn: return true to keep it (it then doesn't zoom). */
  onWheel: ((ray: THREE.Raycaster, ev: WheelEvent) => boolean) | null = null;
  private grip: { grip: Grip; id: number; x: number; y: number; orbit: boolean } | null = null;

  constructor(private host: HTMLElement) {
    const mobile = matchMedia('(pointer: coarse)').matches;
    const dpr = Math.min(window.devicePixelRatio, mobile ? 1.75 : 2);
    this.renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(dpr);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    // a shader's first use otherwise asks the driver for its error logs, which waits on
    // the GPU (~30ms for a big one: a dropped frame mid-play); only worth it while developing
    this.renderer.debug.checkShaderErrors = import.meta.env.DEV;
    host.appendChild(this.renderer.domElement);

    const bg = new THREE.Color(0x0c1110);
    this.scene.background = bg;
    this.scene.fog = new THREE.Fog(bg, 13, 30);
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environmentIntensity = 0.3;

    this.buildLights(mobile);
    this.buildDesk();
    this.buildDust();

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.07;
    this.controls.enablePan = false;
    this.controls.minDistance = 4.2;
    this.controls.maxDistance = 16;
    this.controls.minPolarAngle = 0.12;
    this.controls.maxPolarAngle = 1.5;
    this.controls.rotateSpeed = 0.7;
    this.controls.autoRotateSpeed = 0.55;
    this.controls.addEventListener('start', () => {
      this.userOrbiting = true;
      this.controls.autoRotate = false;
    });
    this.controls.addEventListener('end', () => {
      this.userOrbiting = false;
      this.idleTimer = 0;
    });

    const size = new THREE.Vector2();
    this.renderer.getDrawingBufferSize(size);
    const rt = new THREE.WebGLRenderTarget(size.x || 1, size.y || 1, {
      type: THREE.HalfFloatType,
      samples: dpr >= 2 ? 0 : 4,
    });
    this.composer = new EffectComposer(this.renderer, rt);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.7, 0.3, 2.2);
    this.composer.addPass(this.bloom);
    this.composer.addPass(new OutputPass());

    this.bindPointer();
    new ResizeObserver(() => this.resize()).observe(host);
    this.resize();
    this.placeCamera(SHOTS.home);
    this.renderer.setAnimationLoop(() => this.frame());
  }

  private buildLights(mobile: boolean) {
    const hemi = new THREE.HemisphereLight(0x6e6454, 0x0d0907, 0.55);
    this.scene.add(hemi);

    const key = new THREE.SpotLight(0xffd9a8, 230, 30, 0.5, 0.85, 2);
    key.position.set(-4.2, 8.4, 5.2);
    key.target.position.set(0, 0.9, 0.2);
    key.castShadow = true;
    key.shadow.mapSize.setScalar(mobile ? 1024 : 2048);
    key.shadow.bias = -0.0003;
    key.shadow.normalBias = 0.02;
    key.shadow.radius = 5;
    key.shadow.camera.near = 4;
    key.shadow.camera.far = 22;
    this.scene.add(key, key.target);

    const rim = new THREE.DirectionalLight(0xa9bde0, 0.9);
    rim.position.set(6, 5, -7);
    this.scene.add(rim);

    const fill = new THREE.DirectionalLight(0xffe2c4, 0.35);
    fill.position.set(5, 3, 6);
    this.scene.add(fill);
  }

  private buildDesk() {
    const tex = woodTexture([14, 9, 6], [40, 26, 16], 41, 1024, 1024, 0.6);
    tex.repeat.set(5, 5);
    const desk = new THREE.Mesh(
      new THREE.CircleGeometry(26, 64),
      new THREE.MeshStandardMaterial({ map: tex, roughness: 0.62, metalness: 0.0 }),
    );
    desk.rotation.x = -Math.PI / 2;
    desk.receiveShadow = true;
    this.scene.add(desk);

    // a blotter under the machine to ground it
    const blotter = new THREE.Mesh(
      new THREE.PlaneGeometry(6.2, 5.6),
      new THREE.MeshStandardMaterial({ color: 0x1f3229, roughness: 0.95 }),
    );
    blotter.rotation.x = -Math.PI / 2;
    blotter.position.set(0, 0.004, 0.55);
    blotter.receiveShadow = true;
    this.scene.add(blotter);
  }

  private buildDust() {
    const n = 260;
    const pos = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      pos[i * 3] = (Math.random() - 0.5) * 9;
      pos[i * 3 + 1] = Math.random() * 5.5 + 0.2;
      pos[i * 3 + 2] = (Math.random() - 0.5) * 8;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    this.dust = new THREE.Points(
      geo,
      new THREE.PointsMaterial({
        map: glowTexture('rgba(255,230,190,1)', 'rgba(255,200,140,0)'),
        size: 0.045,
        transparent: true,
        opacity: 0.55,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }),
    );
    this.scene.add(this.dust);
  }

  // ----------------------------------------------------------------- input
  private bindPointer() {
    const el = this.renderer.domElement;
    let down: { x: number; y: number; t: number } | null = null;
    // capture phase: a grab has to beat OrbitControls to the press
    el.addEventListener(
      'pointerdown',
      (e) => {
        down = null;
        if (this.onGrab && e.button === 0) {
          this.setRay(e.clientX, e.clientY);
          const grip = this.onGrab(this.raycaster, e);
          if (grip) {
            e.stopImmediatePropagation();
            this.endGrip();
            this.grip = { grip, id: e.pointerId, x: e.clientX, y: e.clientY, orbit: this.controls.enabled };
            this.controls.enabled = false;
            try {
              el.setPointerCapture(e.pointerId);
            } catch {
              /* the pointer is already gone */
            }
            return;
          }
        }
        down = { x: e.clientX, y: e.clientY, t: performance.now() };
      },
      { capture: true },
    );
    el.addEventListener('pointermove', (e) => {
      if (this.grip?.id === e.pointerId) this.grip.grip.move?.(e.clientX - this.grip.x, e.clientY - this.grip.y);
    });
    el.addEventListener('pointercancel', (e) => {
      if (this.grip?.id === e.pointerId) this.endGrip();
    });
    el.addEventListener(
      'wheel',
      (e) => {
        if (!this.onWheel) return;
        this.setRay(e.clientX, e.clientY);
        if (!this.onWheel(this.raycaster, e)) return;
        e.preventDefault();
        e.stopImmediatePropagation();
      },
      { capture: true, passive: false },
    );
    el.addEventListener('pointerup', (e) => {
      if (this.grip?.id === e.pointerId) return this.endGrip();
      if (!down) return;
      const moved = Math.hypot(e.clientX - down.x, e.clientY - down.y);
      const quick = performance.now() - down.t < 500;
      down = null;
      if (moved < 9 && quick && this.onTap) {
        this.setRay(e.clientX, e.clientY);
        this.onTap(this.raycaster, e);
      }
    });
    let pending: PointerEvent | null = null;
    el.addEventListener('pointermove', (e) => {
      if (e.pointerType !== 'mouse') return;
      pending = e;
    });
    el.addEventListener('pointerleave', () => this.onHover?.(null));
    this.listeners.push(() => {
      if (!pending || !this.onHover) return;
      this.setRay(pending.clientX, pending.clientY);
      pending = null;
      this.onHover(this.raycaster);
    });
  }

  private endGrip() {
    const g = this.grip;
    if (!g) return;
    this.grip = null;
    if (!this.following) this.controls.enabled = g.orbit;
    g.grip.release();
  }

  /** The player is working the machine: hold the camera still (auto-rotate waits for them to stop). */
  holdStill() {
    this.idleTimer = 0;
    this.controls.autoRotate = false;
  }

  private setRay(cx: number, cy: number) {
    const r = this.renderer.domElement.getBoundingClientRect();
    const ndc = new THREE.Vector2(((cx - r.left) / r.width) * 2 - 1, -((cy - r.top) / r.height) * 2 + 1);
    this.raycaster.setFromCamera(ndc, this.camera);
  }

  // ---------------------------------------------------------------- camera
  setSafeArea(top: number, bottom: number, right = 0) {
    this.safe = { top, bottom, right };
    this.applyView();
  }

  private applyView() {
    const w = this.host.clientWidth || 1;
    const h = this.host.clientHeight || 1;
    this.camera.aspect = w / h;
    this.camera.setViewOffset(w, h, this.safe.right / 2, (this.safe.bottom - this.safe.top) / 2, w, h);
    this.camera.updateProjectionMatrix();
  }

  private fitDistance([halfW, halfH]: [number, number]) {
    const w = this.host.clientWidth || 1;
    const h = this.host.clientHeight || 1;
    const t = Math.tan(THREE.MathUtils.degToRad(this.camera.fov) / 2);
    const free = Math.max(0.35, (h - this.safe.top - this.safe.bottom) / h);
    const freeW = Math.max(0.35, (w - this.safe.right) / w);
    const tv = t * free;
    const th = t * (w / h) * freeW * 0.94; // a little side margin
    return Math.max(halfW / th, halfH / tv);
  }

  private sphericalOf(shot: Shot) {
    return { r: this.fitDistance(shot.fit), theta: shot.theta, phi: shot.phi, target: new THREE.Vector3(...shot.target) };
  }

  private placeCamera(shot: Shot) {
    this.shot = shot;
    const s = this.sphericalOf(shot);
    this.controls.target.copy(s.target);
    this.camera.position.copy(s.target).add(new THREE.Vector3().setFromSphericalCoords(s.r, s.phi, s.theta));
    this.camera.lookAt(s.target);
  }

  /** Glides the camera to a shot; optionally glides the safe area with it. */
  async fly(shot: Shot, dur = 1.6, safe?: SafeArea) {
    const flight = ++this.flight; // a newer flight takes the camera over from this one
    this.shot = shot;
    this.following = true;
    this.controls.enabled = false;
    if (this.grip) this.grip.orbit = false;
    this.controls.autoRotate = false;
    const fromSafe = { ...this.safe };
    const toSafe = safe ? { right: 0, ...safe } : { ...this.safe };
    this.safe = toSafe;
    const fromT = this.controls.target.clone();
    const off = this.camera.position.clone().sub(fromT);
    const from = new THREE.Spherical().setFromVector3(off);
    const to = this.sphericalOf(shot);
    let dTheta = to.theta - from.theta;
    dTheta = Math.atan2(Math.sin(dTheta), Math.cos(dTheta));
    const tgt = new THREE.Vector3();
    await tween(
      dur,
      (k) => {
        if (flight !== this.flight) return;
        this.safe = {
          top: lerp(fromSafe.top, toSafe.top, k),
          bottom: lerp(fromSafe.bottom, toSafe.bottom, k),
          right: lerp(fromSafe.right, toSafe.right, k),
        };
        this.applyView();
        tgt.lerpVectors(fromT, to.target, k);
        const r = lerp(from.radius, to.r, k);
        const p = new THREE.Vector3().setFromSphericalCoords(r, lerp(from.phi, to.phi, k), from.theta + dTheta * k);
        this.controls.target.copy(tgt);
        this.camera.position.copy(tgt).add(p);
        this.camera.lookAt(tgt);
      },
      ease.inOut,
    );
    if (flight === this.flight) this.following = false;
  }

  /** Free 360° inspection around the current shot. */
  setOrbit(on: boolean, autoRotate = on) {
    // a key held through this keeps the camera still until it's let go
    if (this.grip) this.grip.orbit = on;
    else this.controls.enabled = on;
    this.controls.autoRotate = autoRotate;
    this.idleTimer = 0;
  }

  /** Re-frames the current shot (after resize / safe-area change). */
  reframe(dur = 0.5) {
    return this.fly(this.shot, dur);
  }

  project(v: THREE.Vector3) {
    const p = v.clone().project(this.camera);
    const w = this.host.clientWidth;
    const h = this.host.clientHeight;
    return { x: (p.x * 0.5 + 0.5) * w, y: (-p.y * 0.5 + 0.5) * h, behind: p.z > 1 };
  }

  /**
   * Readies an object for its first frame: its shaders compiled and its textures
   * on the GPU now, so it can appear later without a stutter. `shadow`: stand-ins
   * wearing its meshes' own shadow-pass materials, to compile those ahead too.
   */
  async warm(obj: THREE.Object3D, shadow?: THREE.Object3D) {
    const was = obj.parent;
    const pos = obj.position.clone();
    was?.remove(obj);
    obj.position.set(0, 1.3, 0);
    // its shaders compiled in the background, where the GPU driver allows, so no frame
    // waits on them, under the scene's lights but kept out of the scene meanwhile (else
    // the frames drawn while they compile would draw it, and compile them on the spot);
    // compiled for the composer's own buffer, which is what the scene is drawn into
    // (straight to the screen they'd be another variant, and a target of its own would
    // cost the driver a stall of ~30ms to set up). The shadow pass draws off-screen too,
    // under the same lights but with no fog, so its stand-ins are compiled without it
    // (the shaders are chosen on the spot; only their compiling is left running)
    const target = this.composer.readBuffer;
    this.renderer.setRenderTarget(target);
    const compiling = [this.renderer.compileAsync(obj, this.camera, this.scene)];
    if (shadow) {
      const fog = this.scene.fog;
      this.scene.fog = null;
      compiling.push(this.renderer.compileAsync(shadow, this.camera, this.scene));
      this.scene.fog = fog;
    }
    this.renderer.setRenderTarget(null);
    await Promise.all(compiling);
    // its textures onto the GPU, in a frame of their own
    const textures = new Set<THREE.Texture>();
    obj.traverse((o) => {
      const m = (o as THREE.Mesh).material;
      for (const mat of Array.isArray(m) ? m : m ? [m] : []) {
        for (const v of Object.values(mat)) if ((v as THREE.Texture | null)?.isTexture) textures.add(v as THREE.Texture);
      }
    });
    for (const t of textures) this.renderer.initTexture(t);
    await new Promise(requestAnimationFrame);
    // then one render of it alone under the scene's lights, to ready the rest of what
    // drawing it takes, the shadow pass too; the next frame draws over it, so nothing shows, and
    // the rest of the scene's meshes, hidden for it, cost nothing. Only meshes: every
    // light stays (the machine's lamp light too), as the lights are part of each
    // shader's key, and a shader readied for other lights would be no use
    const hidden: THREE.Object3D[] = [];
    this.scene.traverseVisible((o) => {
      if ((o as THREE.Mesh).isMesh || (o as THREE.Line).isLine || (o as THREE.Points).isPoints || (o as THREE.Sprite).isSprite) hidden.push(o);
    });
    for (const o of hidden) o.visible = false;
    this.scene.add(obj);
    this.renderer.setRenderTarget(target);
    this.renderer.render(this.scene, this.camera);
    this.renderer.setRenderTarget(null);
    for (const o of hidden) o.visible = true;
    this.scene.remove(obj);
    obj.position.copy(pos);
    if (was) was.add(obj);
  }

  /** Calls `fn` every frame; returns a function that stops it. */
  onFrame(fn: (dt: number) => void) {
    this.listeners.push(fn);
    return () => {
      const i = this.listeners.indexOf(fn);
      if (i >= 0) this.listeners.splice(i, 1);
    };
  }

  setBloom(strength: number) {
    this.bloom.strength = strength;
  }

  private resize() {
    const w = this.host.clientWidth || 1;
    const h = this.host.clientHeight || 1;
    this.renderer.setSize(w, h, false);
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    this.composer.setSize(w, h);
    this.bloom.setSize(w / 2, h / 2);
    this.applyView();
    if (!this.following && !this.controls.enabled) this.placeCamera(this.shot);
  }

  /** Dev helper: steps the simulation without waiting for the browser to paint. */
  async advance(sec: number, step = 1 / 30) {
    const tick = () => new Promise<void>((r) => {
      const ch = new MessageChannel();
      ch.port1.onmessage = () => r();
      ch.port2.postMessage(0);
    });
    for (let t = 0; t < sec; t += step) {
      this.frame(step);
      await tick();
    }
  }

  private frame(fixed?: number) {
    this.timer.update();
    const dt = fixed ?? Math.min(0.05, this.timer.getDelta());
    this.elapsed += dt;
    updateTweens(dt);
    for (const fn of this.listeners) fn(dt);
    // dust drifts lazily
    const a = this.dust.geometry.attributes.position as THREE.BufferAttribute;
    const t = this.elapsed;
    for (let i = 0; i < a.count; i++) {
      let y = a.getY(i) + dt * (0.03 + (i % 7) * 0.006);
      if (y > 5.8) y = 0.2;
      a.setY(i, y);
      a.setX(i, a.getX(i) + Math.sin(t * 0.3 + i) * dt * 0.02);
    }
    a.needsUpdate = true;
    if (this.controls.enabled) {
      if (!this.userOrbiting && !this.controls.autoRotate) {
        this.idleTimer += dt;
        if (this.idleTimer > 6) this.controls.autoRotate = true;
      }
      this.controls.update(dt);
    }
    this.composer.render(dt);
  }
}
