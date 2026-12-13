// Battle effects: muzzle flashes, tracers, explosions, smoke. Presentation only: driven by
// the sim's combat events, simulated on the client with ordinary floats and Math.random.
import * as THREE from 'three/webgpu';
import { attribute, mix, smoothstep, texture, uv, vec2, vec3 } from 'three/tsl';
import { Batch } from './batch';
import type { Look } from './look';

const MAX_PARTICLES = 6000;
const MAX_TRACERS = 3000;
const MAX_LIGHTS = 400;
// x y z age life size r g b strength
const LIGHT_FIELDS = 10;
// x y z vx vy vz age life size0 size1 r g b alpha turn spin gravity minPx
const FIELDS = 18;
/**
 * How small a muzzle flash and a tracer may get on screen, in pixels. From the height a
 * battle is commanded from a rifle's flash is a third of a pixel: it is drawn at least this
 * big instead, so that a firefight shows as a firefight where the men are too small to.
 */
const FLASH_PX = 3.4;
const TRACER_PX = 1.25;
/** Half the camera's vertical field of view, as a tangent (camera.ts uses 40 degrees). */
const TAN_HALF_FOV = Math.tan((20 * Math.PI) / 180);
const ADDITIVE = 0;
const SMOKE = 1;
/** The wind that carries smoke and dust, the way the clouds go (world units a second). */
const WIND_X = 1.5;
const WIND_Z = 0.6;
/** Room left under 1 for a sprite's opacity, above which sits the number of its puff. */
const ALPHA_SCALE = 0.98;

/**
 * A sprite that faces the camera. With a look it is one of four ragged puffs, picked by
 * the whole part of the tint's fourth value; without (low quality) a soft round dot.
 */
function spriteMaterial(
  additive: boolean,
  look: Look | null,
  cloud: THREE.Node<'float'>,
  dim = 1,
): THREE.MeshBasicNodeMaterial {
  const m = new THREE.MeshBasicNodeMaterial({ transparent: true });
  const tint = attribute('aTint', 'vec4');
  const alpha = tint.w.fract().div(ALPHA_SCALE);
  if (look === null) {
    m.colorNode = additive ? tint.xyz : tint.xyz.mul(dim);
    m.opacityNode = alpha.mul(smoothstep(0.08, 0.5, uv().sub(0.5).length()).oneMinus());
  } else {
    const puff = tint.w.floor();
    const at = vec2(puff.mod(2), puff.div(2).floor()).add(uv()).div(2);
    const t = texture(look.tex.puffs, at);
    if (additive) {
      // Fire: white-hot where it is thick, the tint's colour toward the ragged edge.
      m.colorNode = mix(tint.xyz, vec3(1, 0.95, 0.8), t.x.mul(t.x).mul(0.15)).mul(
        t.y.mul(0.5).add(0.6),
      );
      m.opacityNode = alpha.mul(t.x).mul(0.7);
    } else {
      // Smoke: darker in its folds, and in the shadow of a cloud like everything else.
      // By night it is lit by the moon alone.
      m.colorNode = tint.xyz.mul(t.y.mul(0.5).add(0.5)).mul(cloud).mul(dim);
      m.opacityNode = alpha.mul(t.x).mul(0.62);
    }
  }
  m.depthWrite = false;
  m.fog = false;
  if (additive) m.blending = THREE.AdditiveBlending;
  return m;
}

export class Effects {
  readonly group = new THREE.Group();
  /** Live particle count, for the overlay. */
  count = 0;
  /**
   * How much of the next effects to draw: 0 = everything, 1 = thinned (far away, where
   * sparks are sub-pixel and smoke only adds overdraw). Set by the caller per event.
   */
  thin = 0;
  private seq = 0;
  private readonly p = [
    new Float32Array(MAX_PARTICLES * FIELDS),
    new Float32Array(MAX_PARTICLES * FIELDS),
  ];
  private readonly n = [0, 0];
  private readonly sprites: Batch[];
  // Tracers: from xyz, to xyz, age, life, width, brightness
  private readonly tr = new Float32Array(MAX_TRACERS * 10);
  private trN = 0;
  private readonly tracers: Batch;
  /** Pools of firelight lying on the ground: what a blaze or a blast throws on the street. */
  private readonly lt = new Float32Array(MAX_LIGHTS * LIGHT_FIELDS);
  private ltN = 0;
  private readonly lights: Batch;

  constructor(look: Look, cloud: THREE.Node<'float'>) {
    const quad = () => new THREE.PlaneGeometry(1, 1);
    const rich = look.rich ? look : null;
    this.sprites = [
      new Batch(quad(), spriteMaterial(true, rich, cloud), MAX_PARTICLES),
      new Batch(quad(), spriteMaterial(false, rich, cloud, look.night ? 0.2 : 1), MAX_PARTICLES),
    ];
    // A tracer is two crossed quads along +Z, one unit long, stretched per instance.
    const a = new THREE.PlaneGeometry(1, 1).rotateX(Math.PI / 2).translate(0, 0, 0.5);
    const b = a.clone().rotateZ(Math.PI / 2);
    const cross = new THREE.BufferGeometry();
    cross.setAttribute('position', merged(a, b, 'position'));
    cross.setAttribute('uv', merged(a, b, 'uv'));
    cross.setIndex([0, 2, 1, 2, 3, 1, 4, 6, 5, 6, 7, 5]);
    const tm = new THREE.MeshBasicNodeMaterial({ transparent: true, side: THREE.DoubleSide });
    const tint = attribute('aTint', 'vec4');
    tm.colorNode = tint.xyz;
    tm.opacityNode = tint.w.mul(smoothstep(0.1, 0.5, uv().x.sub(0.5).abs()).oneMinus());
    tm.depthWrite = false;
    tm.fog = false;
    tm.blending = THREE.AdditiveBlending;
    this.tracers = new Batch(cross, tm, MAX_TRACERS);
    // Firelight on the ground: a flat disc that only ever adds, brightest in the middle.
    const disc = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    const lm = new THREE.MeshBasicNodeMaterial({ transparent: true });
    const fall = smoothstep(0, 0.5, uv().sub(0.5).length()).oneMinus();
    lm.colorNode = tint.xyz;
    lm.opacityNode = tint.w.mul(fall.mul(fall));
    lm.depthWrite = false;
    lm.fog = false;
    lm.blending = THREE.AdditiveBlending;
    lm.polygonOffset = true;
    lm.polygonOffsetFactor = -2;
    lm.polygonOffsetUnits = -2;
    this.lights = new Batch(disc, lm, MAX_LIGHTS);
    this.lights.mesh.renderOrder = 1;
    this.group.add(this.lights.mesh);
    this.sprites[SMOKE].mesh.renderOrder = 1;
    this.sprites[ADDITIVE].mesh.renderOrder = 2;
    this.tracers.mesh.renderOrder = 2;
    this.group.add(this.sprites[SMOKE].mesh, this.sprites[ADDITIVE].mesh, this.tracers.mesh);
  }

  private emit(
    kind: number,
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    life: number,
    size0: number,
    size1: number,
    r: number,
    g: number,
    b: number,
    alpha: number,
    minPx = 0,
  ): void {
    if (this.n[kind] >= MAX_PARTICLES) return;
    if (this.thin !== 0 || this.n[kind] > MAX_PARTICLES * 0.6) {
      // Far away or under heavy load: no sparks, and one smoke puff in three.
      if (size0 < 0.3) return;
      if (kind === SMOKE && this.seq++ % 3 !== 0) return;
    }
    const p = this.p[kind];
    const o = this.n[kind]++ * FIELDS;
    p[o] = x;
    p[o + 1] = y;
    p[o + 2] = z;
    p[o + 3] = vx;
    p[o + 4] = vy;
    p[o + 5] = vz;
    p[o + 6] = 0;
    p[o + 7] = life;
    p[o + 8] = size0;
    p[o + 9] = size1;
    p[o + 10] = r;
    p[o + 11] = g;
    p[o + 12] = b;
    p[o + 13] = alpha;
    p[o + 14] = Math.random() * 6.283;
    // Small things spin fast, a big cloud barely turns.
    p[o + 15] = (Math.random() - 0.5) * (1.6 / (0.5 + size1));
    // Sparks (small, shrinking) fall; fireballs and smoke do not.
    p[o + 16] = kind === ADDITIVE && size0 < 0.3 ? -14 : 0;
    p[o + 17] = minPx;
  }

  /**
   * Light thrown on the ground at (x, y, z): `size` across, for `life` seconds. By day the
   * sun drowns most of it: a blast still flashes on the street, a fire barely shows.
   */
  private light(
    x: number,
    y: number,
    z: number,
    size: number,
    life: number,
    r: number,
    g: number,
    b: number,
    strength: number,
  ): void {
    if (this.ltN >= MAX_LIGHTS || this.thin !== 0) return;
    const o = this.ltN++ * LIGHT_FIELDS;
    const lt = this.lt;
    lt[o] = x;
    lt[o + 1] = y + 0.12;
    lt[o + 2] = z;
    lt[o + 3] = 0;
    lt[o + 4] = life;
    lt[o + 5] = size;
    lt[o + 6] = r;
    lt[o + 7] = g;
    lt[o + 8] = b;
    lt[o + 9] = strength * (this.night ? 1 : 0.3);
  }

  /**
   * How much dust the ground gives up: 1 on a dry day, 0 in rain or snow (weather.ts).
   */
  dustiness = 1;

  /**
   * Feet on dry ground: a low puff of dust that hangs and drifts. Seen from far off it is a
   * squad on the move before the squad itself can be made out. `paved` ground gives little.
   */
  dust(x: number, y: number, z: number, paved: boolean, big: number): void {
    const a = (paved ? 0.12 : 0.3) * this.dustiness;
    if (a <= 0.01) return;
    // Paler than the ground it rises from, or it reads as a stain and not as dust.
    const c = paved ? [0.8, 0.79, 0.76] : [0.86, 0.79, 0.64];
    this.emit(
      SMOKE,
      x + rnd(0.5),
      y + 0.15,
      z + rnd(0.5),
      rnd(0.35),
      0.3 + Math.random() * 0.3,
      rnd(0.35),
      2.2 + Math.random() * 1.2,
      0.5 * big,
      (2.2 + Math.random() * 0.9) * big,
      c[0],
      c[1],
      c[2],
      a,
    );
  }

  /** A clod of earth or a piece of plate: dark, thrown up, and it comes down again. */
  private debris(x: number, y: number, z: number, spread: number, up: number, size: number): void {
    if (this.thin !== 0 || this.n[SMOKE] >= MAX_PARTICLES * 0.6) return;
    const life = 0.9 + Math.random() * 0.9;
    this.emit(
      SMOKE,
      x,
      y,
      z,
      rnd(spread),
      up * (0.5 + Math.random()),
      rnd(spread),
      life,
      size,
      size * 0.8,
      0.07,
      0.06,
      0.05,
      1,
    );
    const o = (this.n[SMOKE] - 1) * FIELDS;
    this.p[SMOKE][o + 15] = rnd(7);
    this.p[SMOKE][o + 16] = -16;
  }

  private tracer(
    x0: number,
    y0: number,
    z0: number,
    x1: number,
    y1: number,
    z1: number,
    life: number,
    width: number,
    bright: number,
  ): void {
    if (this.trN >= MAX_TRACERS) return;
    this.tr.set([x0, y0, z0, x1, y1, z1, 0, life, width, bright], this.trN++ * 10);
  }

  /** Tank main gun: flash and smoke at the muzzle, a fast shell trace, a burst at the target. */
  cannonShot(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): void {
    const dx = x1 - x0;
    const dz = z1 - z0;
    const d = Math.hypot(dx, dz) || 1;
    const ux = dx / d;
    const uz = dz / d;
    this.emit(
      ADDITIVE,
      x0 + ux * 0.3,
      y0,
      z0 + uz * 0.3,
      ux * 4,
      0,
      uz * 4,
      0.09,
      1.6,
      2.6,
      1,
      0.78,
      0.4,
      1,
    );
    for (let k = 0; k < 3; k++) {
      const v = 2 + k * 2.5;
      this.emit(
        SMOKE,
        x0,
        y0,
        z0,
        ux * v + rnd(0.6),
        0.5 + rnd(0.3),
        uz * v + rnd(0.6),
        1.3 + k * 0.3,
        0.7,
        2.6,
        0.62,
        0.6,
        0.56,
        0.3,
      );
    }
    // Dust kicked up under the muzzle.
    this.emit(
      SMOKE,
      x0 - ux,
      y0 - 0.6,
      z0 - uz,
      rnd(1),
      0.4,
      rnd(1),
      1.6,
      1.5,
      4.5,
      0.55,
      0.5,
      0.4,
      0.2,
    );
    this.tracer(x0, y0, z0, x1, y1, z1, Math.min(0.14, d / 200), 0.16, 1);
    this.emit(ADDITIVE, x1, y1, z1, 0, 0, 0, 0.1, 1.2, 2.4, 1, 0.7, 0.35, 1);
    for (let k = 0; k < 4; k++) {
      this.emit(
        ADDITIVE,
        x1,
        y1,
        z1,
        rnd(9),
        2 + Math.random() * 6,
        rnd(9),
        0.25 + Math.random() * 0.2,
        0.18,
        0.05,
        1,
        0.75,
        0.4,
        1,
      );
    }
    this.emit(SMOKE, x1, y1, z1, rnd(1), 1.5, rnd(1), 1.4, 0.9, 3.2, 0.3, 0.29, 0.27, 0.4);
  }

  /** One rifle firing: a short flash at its muzzle, pushed along the barrel. */
  muzzle(x: number, y: number, z: number, dx: number, dz: number): void {
    // In the dark a muzzle flash is what you see of a squad: bigger, and a beat longer.
    if (this.night) {
      this.emit(ADDITIVE, x, y, z, dx * 2, 0, dz * 2, 0.08, 0.62, 0.3, 1, 0.8, 0.45, 1, FLASH_PX);
    } else {
      this.emit(ADDITIVE, x, y, z, dx * 2, 0, dz * 2, 0.06, 0.3, 0.16, 1, 0.8, 0.42, 1, FLASH_PX);
    }
  }

  /** Night battle: fire reads as light. */
  night = false;

  /** One frame of a flare burning in the sky: a hard white core, a halo, the odd spark. */
  flare(x: number, y: number, z: number): void {
    const f = 0.85 + Math.random() * 0.3;
    this.emit(ADDITIVE, x, y, z, 0, 0, 0, 0.09, 2.6 * f, 2.2, 1, 0.96, 0.82, 1);
    this.emit(ADDITIVE, x, y, z, 0, 0, 0, 0.11, 13 * f, 12, 1, 0.86, 0.6, 0.2);
    if (Math.random() < 0.3) {
      this.emit(ADDITIVE, x, y, z, rnd(1.5), -1, rnd(1.5), 0.9, 0.25, 0.1, 1, 0.8, 0.5, 0.9);
    }
    if (Math.random() < 0.12) {
      this.emit(SMOKE, x, y + 0.8, z, rnd(0.4), 1.2, rnd(0.4), 5, 1.2, 5, 0.5, 0.5, 0.5, 0.16);
    }
  }

  /** Squad fire: a few rifle tracers with spread and small flashes. */
  rifleBurst(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): void {
    const d = Math.hypot(x1 - x0, z1 - z0) || 1;
    for (let k = 0; k < 2; k++) {
      const sx = x0 + rnd(0.8);
      const sz = z0 + rnd(0.8);
      this.emit(ADDITIVE, sx, y0, sz, 0, 0, 0, 0.06, 0.35, 0.5, 1, 0.82, 0.47, 1, FLASH_PX);
      this.tracer(
        sx,
        y0,
        sz,
        x1 + rnd(1.2),
        y1 + rnd(0.4),
        z1 + rnd(1.2),
        Math.min(0.15, d / 150) + k * 0.03,
        0.05,
        0.8,
      );
    }
    if (Math.random() < 0.3) {
      this.emit(
        SMOKE,
        x1 + rnd(0.8),
        y1 - 0.2,
        z1 + rnd(0.8),
        rnd(0.5),
        0.8,
        rnd(0.5),
        0.7,
        0.3,
        1.1,
        0.5,
        0.46,
        0.38,
        0.25,
      );
    }
  }

  /** A guided missile: back-blast at the launcher, a bright motor trailing smoke, a shaped-charge hit. */
  missile(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): void {
    const d = Math.hypot(x1 - x0, z1 - z0) || 1;
    const ux = (x1 - x0) / d;
    const uz = (z1 - z0) / d;
    this.emit(ADDITIVE, x0, y0, z0, 0, 0, 0, 0.1, 0.9, 1.6, 1, 0.8, 0.5, 1);
    for (let k = 0; k < 4; k++) {
      this.emit(
        SMOKE,
        x0 - ux * 0.5,
        y0,
        z0 - uz * 0.5,
        -ux * (2 + k) + rnd(0.5),
        0.4,
        -uz * (2 + k) + rnd(0.5),
        1.6,
        0.6,
        2.4,
        0.62,
        0.6,
        0.56,
        0.4,
      );
    }
    const life = Math.min(0.9, 0.2 + d / 60);
    this.tracer(x0, y0, z0, x1, y1, z1, life, 0.3, 1);
    // The motor's smoke hangs along the flight path for a few seconds.
    const puffs = Math.min(14, Math.ceil(d / 3));
    for (let k = 1; k <= puffs; k++) {
      const f = k / (puffs + 1);
      this.emit(
        SMOKE,
        x0 + (x1 - x0) * f + rnd(0.15),
        y0 + (y1 - y0) * f + 0.2 + rnd(0.15),
        z0 + (z1 - z0) * f + rnd(0.15),
        rnd(0.2),
        0.15,
        rnd(0.2),
        2.2 + f,
        0.35,
        1.3,
        0.7,
        0.69,
        0.66,
        0.3,
      );
    }
    this.emit(ADDITIVE, x1, y1, z1, 0, 0, 0, 0.14, 1.6, 3.6, 1, 0.85, 0.55, 1);
    for (let k = 0; k < 6; k++) {
      this.emit(
        ADDITIVE,
        x1,
        y1,
        z1,
        rnd(9),
        2 + Math.random() * 6,
        rnd(9),
        0.4,
        0.18,
        0.04,
        1,
        0.75,
        0.4,
        1,
      );
    }
    this.emit(
      SMOKE,
      x1,
      y1 + 0.3,
      z1,
      rnd(0.5),
      1.4,
      rnd(0.5),
      2.4,
      1.2,
      3.8,
      0.16,
      0.15,
      0.14,
      0.5,
    );
  }

  /** A howitzer firing: a big flash, a rolling cloud of smoke and dust, the shell going up. */
  howitzer(x: number, y: number, z: number, ux: number, uz: number): void {
    this.emit(ADDITIVE, x, y, z, ux * 3, 2, uz * 3, 0.14, 2.6, 4.6, 1, 0.8, 0.45, 1);
    for (let k = 0; k < 6; k++) {
      const v = 3 + k * 2;
      this.emit(
        SMOKE,
        x,
        y,
        z,
        ux * v + rnd(1),
        1.5 + rnd(0.6),
        uz * v + rnd(1),
        2.6 + Math.random(),
        1.2,
        4.6,
        0.62,
        0.6,
        0.56,
        0.42,
      );
    }
    this.emit(SMOKE, x - ux * 2, y - 1, z - uz * 2, 0, 0.3, 0, 2.4, 2.5, 8, 0.5, 0.46, 0.38, 0.2);
    this.tracer(x, y, z, x + ux * 60, y + 34, z + uz * 60, 0.3, 0.2, 0.8);
  }

  /** A mortar bomb leaving the tube (I6): a small flash, a puff, the bomb climbing steeply. */
  mortar(x: number, y: number, z: number, ux: number, uz: number): void {
    this.emit(ADDITIVE, x, y, z, ux, 2, uz, 0.08, 0.9, 1.8, 1, 0.82, 0.5, 1);
    for (let k = 0; k < 3; k++) {
      this.emit(
        SMOKE,
        x,
        y,
        z,
        ux * (1 + k) + rnd(0.5),
        2 + k * 0.8 + rnd(0.4),
        uz * (1 + k) + rnd(0.5),
        1.6 + Math.random() * 0.6,
        0.6,
        2.2,
        0.6,
        0.58,
        0.54,
        0.36,
      );
    }
    this.tracer(x, y, z, x + ux * 14, y + 40, z + uz * 14, 0.25, 0.12, 0.5);
  }

  /** One billow of a standing smoke screen. Call it a few times a second while it stands. */
  smokeScreen(x: number, y: number, z: number): void {
    const g = 0.5 + Math.random() * 0.12;
    this.emit(
      SMOKE,
      x + rnd(7),
      y + 1.5 + Math.random() * 2,
      z + rnd(7),
      rnd(0.5),
      0.35 + Math.random() * 0.4,
      rnd(0.5),
      5 + Math.random() * 2,
      6,
      11,
      g,
      g,
      g * 0.98,
      0.6,
    );
  }

  /**
   * A shell landing: a flash, a fountain of earth thrown high, clods that come down again,
   * splinters, a slow cloud of dust that the wind takes.
   */
  shellImpact(x: number, y: number, z: number): void {
    this.light(x, y, z, 18, 0.26, 1, 0.66, 0.36, 0.7);
    this.emit(ADDITIVE, x, y + 0.6, z, 0, 0, 0, 0.12, 2.4, 5.5, 1, 0.88, 0.6, 1);
    for (let k = 0; k < 4; k++) {
      this.emit(
        ADDITIVE,
        x + rnd(0.4),
        y + 0.6,
        z + rnd(0.4),
        rnd(2),
        3 + Math.random() * 4,
        rnd(2),
        0.3 + Math.random() * 0.25,
        1,
        2.4,
        1,
        0.5,
        0.14,
        0.9,
      );
    }
    // The fountain: dark earth, narrow at the foot, spreading as it climbs.
    for (let k = 0; k < 9; k++) {
      const up = 6 + Math.random() * 10;
      this.emit(
        SMOKE,
        x + rnd(0.6),
        y + 0.4,
        z + rnd(0.6),
        rnd(2.2),
        up,
        rnd(2.2),
        1.5 + Math.random() * 1.2,
        0.9,
        3.2 + up * 0.15,
        0.17,
        0.14,
        0.105,
        0.85,
      );
    }
    for (let k = 0; k < 9; k++) this.debris(x, y + 0.4, z, 6, 11, 0.12 + Math.random() * 0.18);
    for (let k = 0; k < 10; k++) {
      this.emit(
        ADDITIVE,
        x,
        y + 0.5,
        z,
        rnd(14),
        5 + Math.random() * 9,
        rnd(14),
        0.5,
        0.16,
        0.04,
        1,
        0.7,
        0.4,
        1,
      );
    }
    for (let k = 0; k < 3; k++) {
      this.emit(
        SMOKE,
        x + rnd(1.5),
        y + 0.5,
        z + rnd(1.5),
        rnd(1),
        0.6,
        rnd(1),
        4 + Math.random() * 2,
        2.5,
        9,
        0.4,
        0.35,
        0.28,
        0.2,
      );
    }
  }

  /** A burst from an autocannon: three fat tracers and small bursts where they land. */
  autocannon(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): void {
    this.emit(ADDITIVE, x0, y0, z0, 0, 0, 0, 0.06, 0.6, 1.0, 1, 0.8, 0.45, 1);
    for (let k = 0; k < 2; k++) {
      this.tracer(
        x0,
        y0,
        z0,
        x1 + rnd(0.5),
        y1 + rnd(0.2),
        z1 + rnd(0.5),
        0.12 + k * 0.05,
        0.11,
        0.9,
      );
    }
    this.emit(
      ADDITIVE,
      x1 + rnd(0.4),
      y1,
      z1 + rnd(0.4),
      0,
      0,
      0,
      0.08,
      0.5,
      0.9,
      1,
      0.8,
      0.5,
      0.9,
    );
    this.emit(
      SMOKE,
      x1 + rnd(0.4),
      y1,
      z1 + rnd(0.4),
      rnd(0.4),
      0.8,
      rnd(0.4),
      1.1,
      0.4,
      1.3,
      0.4,
      0.38,
      0.34,
      0.3,
    );
  }

  /**
   * A vehicle brewing up: a flash that lights the ground, a fireball that rolls upward and
   * turns to black smoke, plates and sparks thrown clear, dust blown out along the ground.
   */
  explosion(x: number, y: number, z: number): void {
    this.light(x, y, z, 26, 0.32, 1, 0.62, 0.3, 0.9);
    this.emit(ADDITIVE, x, y + 0.8, z, 0, 0, 0, 0.14, 3, 7.5, 1, 0.9, 0.65, 1);
    for (let k = 0; k < 9; k++) {
      this.emit(
        ADDITIVE,
        x + rnd(0.7),
        y + 0.8 + Math.random() * 0.6,
        z + rnd(0.7),
        rnd(3.2),
        2.5 + Math.random() * 5,
        rnd(3.2),
        0.55 + Math.random() * 0.6,
        1.3,
        3.6,
        1,
        0.5,
        0.12,
        0.7,
      );
    }
    for (let k = 0; k < 12; k++) {
      this.emit(
        ADDITIVE,
        x,
        y + 1,
        z,
        rnd(17),
        4 + Math.random() * 12,
        rnd(17),
        0.5 + Math.random() * 0.6,
        0.2,
        0.04,
        1,
        0.75,
        0.4,
        1,
      );
    }
    for (let k = 0; k < 7; k++) this.debris(x, y + 0.8, z, 7, 9, 0.16 + Math.random() * 0.2);
    // The fireball's smoke: rises fast, then hangs and drifts.
    for (let k = 0; k < 10; k++) {
      const g = 0.05 + Math.random() * 0.06;
      this.emit(
        SMOKE,
        x + rnd(1),
        y + 1 + Math.random(),
        z + rnd(1),
        rnd(1.8),
        2.5 + Math.random() * 4.5,
        rnd(1.8),
        3 + Math.random() * 3,
        1.6,
        7,
        g,
        g,
        g,
        0.75,
      );
    }
    // What is left when the bang is over (Revolution II): a pale pall that hangs over the
    // place for a quarter of a minute and drifts off down the wind, so a fight leaves the
    // air over it dirty and a street that was shelled looks shelled.
    for (let k = 0; k < 2; k++) {
      const g = 0.34 + Math.random() * 0.1;
      this.emit(
        SMOKE,
        x + rnd(2),
        y + 2.5 + Math.random() * 2,
        z + rnd(2),
        rnd(0.5),
        0.7 + Math.random() * 0.5,
        rnd(0.5),
        13 + Math.random() * 7,
        5,
        15 + Math.random() * 5,
        g,
        g * 0.98,
        g * 0.95,
        0.2,
      );
    }
    // Dust blown outward along the ground.
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * 6.283 + rnd(0.3);
      this.emit(
        SMOKE,
        x + Math.cos(a),
        y + 0.3,
        z + Math.sin(a),
        Math.cos(a) * 9,
        0.4,
        Math.sin(a) * 9,
        1.6 + Math.random() * 0.8,
        1.4,
        5,
        0.42,
        0.37,
        0.29,
        0.3,
      );
    }
  }

  /** A squad going down: dust and a little smoke, nothing theatrical. */
  /** A tank round or a rocket bursting on open ground among men (I3): a flash and thrown earth. */
  burst(x: number, y: number, z: number): void {
    this.emit(ADDITIVE, x, y + 0.4, z, 0, 0, 0, 0.1, 1.6, 3.6, 1, 0.85, 0.55, 1);
    for (let k = 0; k < 5; k++) {
      const up = 3 + Math.random() * 5;
      this.emit(
        SMOKE,
        x + rnd(0.5),
        y + 0.3,
        z + rnd(0.5),
        rnd(1.8),
        up,
        rnd(1.8),
        1.1 + Math.random() * 0.8,
        0.7,
        2.2 + up * 0.15,
        0.19,
        0.16,
        0.12,
        0.8,
      );
    }
  }

  squadHit(x: number, y: number, z: number): void {
    for (let k = 0; k < 3; k++) {
      this.emit(
        SMOKE,
        x + rnd(0.8),
        y + 0.3,
        z + rnd(0.8),
        rnd(0.8),
        0.7 + Math.random(),
        rnd(0.8),
        1.6,
        0.8,
        2.8,
        0.45,
        0.41,
        0.34,
        0.32,
      );
    }
  }

  /**
   * One puff of the oily smoke a burning wreck gives off; `heat` 1 = fresh fire, when
   * flames still lick out of it.
   */
  wreckSmoke(x: number, y: number, z: number, heat: number): void {
    const g = 0.05 + Math.random() * 0.05;
    this.emit(
      SMOKE,
      x + rnd(0.3),
      y + 0.9,
      z + rnd(0.3),
      rnd(0.4),
      2.2 + Math.random() * 1.2,
      rnd(0.4),
      4.5 + Math.random() * 2.5,
      0.9,
      5 + heat * 2,
      g,
      g,
      g * 1.05,
      0.34 + heat * 0.3,
    );
    // Now and then a bigger roll of it that climbs high and leans with the wind: from
    // across the town a burning wreck is a column, not a puff.
    if (Math.random() < 0.22 + heat * 0.2) {
      this.emit(
        SMOKE,
        x + rnd(0.5),
        y + 2,
        z + rnd(0.5),
        rnd(0.3),
        2.6 + Math.random(),
        rnd(0.3),
        11 + Math.random() * 5,
        2.2,
        11 + heat * 4,
        g * 1.6,
        g * 1.6,
        g * 1.7,
        0.26 + heat * 0.16,
      );
    }
    // By night the fire throws a glow over the ground round it.
    if (heat > 0.05) {
      this.light(x, y, z, 13 + heat * 6 + rnd(1.5), 0.7, 1, 0.5, 0.18, 0.1 + heat * 0.22);
    }
    if (Math.random() < heat * 0.9) {
      for (let k = 0; k < 2; k++) {
        this.emit(
          ADDITIVE,
          x + rnd(0.5),
          y + 0.7,
          z + rnd(0.5),
          rnd(0.5),
          1.4 + Math.random(),
          rnd(0.5),
          0.35 + Math.random() * 0.3,
          1.0,
          0.35,
          1,
          0.55,
          0.14,
          0.8,
        );
      }
    }
  }

  /**
   * Fire in a burning building (I1): tongues of flame out of a window, leaning out of the
   * wall (normal nx, nz; zero for flames off a broken top), and dark smoke going up.
   * `heat` 1 is a fresh fire, a quarter a smouldering one.
   */
  windowFire(x: number, y: number, z: number, nx: number, nz: number, heat: number): void {
    const tongues = 1 + Math.round(heat * 2);
    for (let k = 0; k < tongues; k++) {
      this.emit(
        ADDITIVE,
        x + rnd(0.35) + nx * 0.1,
        y + Math.random() * 0.25,
        z + rnd(0.35) + nz * 0.1,
        nx * 0.5 + rnd(0.3),
        1.2 + Math.random() * 1.4,
        nz * 0.5 + rnd(0.3),
        0.45 + Math.random() * 0.35,
        0.7 + heat * 0.5,
        0.25,
        1,
        0.48 + Math.random() * 0.12,
        0.12,
        0.55 + heat * 0.3,
      );
    }
    if (this.night) {
      this.emit(
        ADDITIVE,
        x + nx * 0.6,
        y,
        z + nz * 0.6,
        0,
        0.1,
        0,
        0.5,
        4,
        5,
        1,
        0.5,
        0.16,
        0.05 * heat,
      );
    }
    if (Math.random() < 0.65) {
      const g = 0.06 + Math.random() * 0.05;
      this.emit(
        SMOKE,
        x + nx * 0.4,
        y + 0.6,
        z + nz * 0.4,
        nx * 0.4 + rnd(0.3),
        1.8 + Math.random() * 1.2,
        nz * 0.4 + rnd(0.3),
        4 + Math.random() * 3,
        0.9,
        4 + heat * 2.5,
        g,
        g,
        g * 1.05,
        0.3 + heat * 0.25,
      );
    }
  }

  update(dt: number, camera: THREE.Camera): void {
    // Billboard basis from the camera.
    const e = camera.matrixWorld.elements;
    const rx = e[0],
      ry = e[1],
      rz = e[2];
    const ux = e[4],
      uy = e[5],
      uz = e[6];
    // Camera position, to fade out puffs the lens is inside of or right up against: a
    // sprite that fills the screen costs a full-screen blend per layer and shows nothing.
    const cx = e[12],
      cy = e[13],
      cz = e[14];
    // World units a pixel covers, per unit of distance from the camera.
    const pxk =
      (2 * TAN_HALF_FOV) / Math.max(320, typeof innerHeight === 'number' ? innerHeight : 760);
    for (let kind = 0; kind < 2; kind++) {
      const p = this.p[kind];
      const batch = this.sprites[kind];
      const m = batch.m;
      const t = batch.t;
      const drag = kind === SMOKE ? Math.exp(-1.6 * dt) : Math.exp(-2.5 * dt);
      let n = this.n[kind];
      for (let i = 0; i < n;) {
        const o = i * FIELDS;
        const age = (p[o + 6] += dt);
        const life = p[o + 7];
        if (age >= life) {
          n--;
          p.copyWithin(o, n * FIELDS, (n + 1) * FIELDS);
          continue;
        }
        const size0 = p[o + 8];
        const g = p[o + 16];
        if (g !== 0) {
          // Thrown things keep their speed and fall.
          p[o + 4] += g * dt;
        } else {
          p[o + 3] *= drag;
          p[o + 4] *= drag;
          p[o + 5] *= drag;
          if (kind === SMOKE) {
            // Smoke is taken by the wind.
            p[o + 3] += (WIND_X - p[o + 3]) * 0.5 * dt;
            p[o + 5] += (WIND_Z - p[o + 5]) * 0.5 * dt;
          }
        }
        const x = (p[o] += p[o + 3] * dt);
        const y = (p[o + 1] += p[o + 4] * dt);
        const z = (p[o + 2] += p[o + 5] * dt);
        const k = age / life;
        let grown = size0 + (p[o + 9] - size0) * (1 - (1 - k) * (1 - k));
        const dcx = x - cx;
        const dcy = y - cy;
        const dcz = z - cz;
        const lens = Math.sqrt(dcx * dcx + dcy * dcy + dcz * dcz);
        // A flash never shrinks below a few pixels, however far the camera is.
        const minPx = p[o + 17];
        if (minPx > 0) grown = Math.max(grown, Math.min(3.2, lens * pxk * minPx));
        // 0 when the camera is within half a puff's size of it, 1 beyond two sizes.
        const near = Math.min(1, Math.max(0, (lens - grown * 0.5) / (grown * 1.5)));
        const s = near > 0 ? grown : 0;
        const q = i * 16;
        // Each sprite turns slowly about the line of sight.
        const turn = (p[o + 14] += p[o + 15] * dt);
        const cs = Math.cos(turn) * s;
        const sn = Math.sin(turn) * s;
        m[q] = rx * cs + ux * sn;
        m[q + 1] = ry * cs + uy * sn;
        m[q + 2] = rz * cs + uz * sn;
        m[q + 3] = 0;
        m[q + 4] = ux * cs - rx * sn;
        m[q + 5] = uy * cs - ry * sn;
        m[q + 6] = uz * cs - rz * sn;
        m[q + 7] = 0;
        m[q + 8] = 0;
        m[q + 9] = 0;
        m[q + 10] = 1;
        m[q + 11] = 0;
        m[q + 12] = x;
        m[q + 13] = y;
        m[q + 14] = z;
        m[q + 15] = 1;
        const c = i * 4;
        if (kind === SMOKE) {
          t[c] = p[o + 10];
          t[c + 1] = p[o + 11];
          t[c + 2] = p[o + 12];
        } else {
          // Fire cools as it ages: yellow-white, orange, a dull red at the end.
          t[c] = p[o + 10];
          t[c + 1] = p[o + 11] * (1 - 0.6 * k);
          t[c + 2] = p[o + 12] * (1 - k) * (1 - k);
        }
        // Smoke fades in fast and out slowly; fire just fades out; debris stays solid.
        const fade =
          g !== 0
            ? Math.min(1, (1 - k) * 4)
            : kind === SMOKE
              ? Math.min(1, k * 8) * (1 - k)
              : 1 - k * k;
        t[c + 3] =
          (((Math.abs(p[o + 15]) * 1e4) | 0) & 3) +
          Math.min(1, p[o + 13] * fade * near) * ALPHA_SCALE * 0.999 +
          0.0005;
        i++;
      }
      this.n[kind] = n;
      batch.n = n;
      batch.flush();
    }
    this.count = this.n[0] + this.n[1];

    const lt = this.lt;
    const lb = this.lights;
    let ln = this.ltN;
    for (let i = 0; i < ln;) {
      const o = i * LIGHT_FIELDS;
      const age = (lt[o + 3] += dt);
      const life = lt[o + 4];
      if (age >= life) {
        ln--;
        lt.copyWithin(o, ln * LIGHT_FIELDS, (ln + 1) * LIGHT_FIELDS);
        continue;
      }
      const k = age / life;
      const size = lt[o + 5] * (0.85 + 0.15 * k);
      const q = i * 16;
      const m = lb.m;
      m.fill(0, q, q + 16);
      m[q] = size;
      m[q + 5] = 1;
      m[q + 10] = size;
      m[q + 12] = lt[o];
      m[q + 13] = lt[o + 1];
      m[q + 14] = lt[o + 2];
      m[q + 15] = 1;
      const c = i * 4;
      lb.t[c] = lt[o + 6];
      lb.t[c + 1] = lt[o + 7];
      lb.t[c + 2] = lt[o + 8];
      // In fast, out slowly: overlapping pools from one fire make a steady flicker.
      lb.t[c + 3] = lt[o + 9] * Math.min(1, k * 6) * (1 - k);
      i++;
    }
    this.ltN = ln;
    lb.n = ln;
    lb.flush();

    const tr = this.tr;
    const tb = this.tracers;
    let n = this.trN;
    for (let i = 0; i < n;) {
      const o = i * 10;
      const age = (tr[o + 6] += dt);
      const life = tr[o + 7];
      if (age >= life) {
        n--;
        tr.copyWithin(o, n * 10, (n + 1) * 10);
        continue;
      }
      const dx = tr[o + 3] - tr[o];
      const dy = tr[o + 4] - tr[o + 1];
      const dz = tr[o + 5] - tr[o + 2];
      const d = Math.hypot(dx, dy, dz) || 1;
      const fx = dx / d,
        fy = dy / d,
        fz = dz / d;
      // Right = up x forward (forward is never vertical), up' = forward x right.
      const h = Math.hypot(fx, fz) || 1;
      const ax = fz / h,
        az = -fx / h;
      const bx = fy * az,
        by = fz * ax - fx * az,
        bz = -fy * ax;
      const k = age / life;
      const len = Math.min(d * 0.35, 9);
      const head = k * d;
      const tail = Math.max(0, head - len);
      // A tracer is never thinner than a pixel and a bit, and burns brighter from far off.
      const lens = Math.hypot(tr[o] - cx, tr[o + 1] - cy, tr[o + 2] - cz);
      const thin = lens * pxk * TRACER_PX;
      const w = Math.max(tr[o + 8], Math.min(0.7, thin));
      const far = Math.min(1, Math.max(0, (lens - 90) / 220));
      const q = i * 16;
      const m = tb.m;
      m[q] = ax * w;
      m[q + 1] = 0;
      m[q + 2] = az * w;
      m[q + 3] = 0;
      m[q + 4] = bx * w;
      m[q + 5] = by * w;
      m[q + 6] = bz * w;
      m[q + 7] = 0;
      m[q + 8] = fx * (head - tail);
      m[q + 9] = fy * (head - tail);
      m[q + 10] = fz * (head - tail);
      m[q + 11] = 0;
      m[q + 12] = tr[o] + fx * tail;
      m[q + 13] = tr[o + 1] + fy * tail;
      m[q + 14] = tr[o + 2] + fz * tail;
      m[q + 15] = 1;
      const c = i * 4;
      tb.t[c] = 1;
      tb.t[c + 1] = 0.82;
      tb.t[c + 2] = 0.5;
      tb.t[c + 3] = Math.min(1, tr[o + 9] * (1 + 0.35 * far));
      i++;
    }
    this.trN = n;
    tb.n = n;
    tb.flush();
  }
}

function rnd(spread: number): number {
  return (Math.random() - 0.5) * 2 * spread;
}

function merged(a: THREE.BufferGeometry, b: THREE.BufferGeometry, name: string) {
  const x = a.getAttribute(name);
  const y = b.getAttribute(name);
  const out = new Float32Array(x.array.length + y.array.length);
  out.set(x.array);
  out.set(y.array, x.array.length);
  return new THREE.BufferAttribute(out, x.itemSize);
}
