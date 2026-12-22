// Foot soldiers: a jointed figure posed on the CPU and drawn as instanced parts.
//
// A man is a handful of rigid pieces (torso, head, thighs, shins, arms, rifle). Each frame a
// pose is blended from a few key stances, the joints are placed from it, and every piece
// goes to its own instanced batch with a full frame. That keeps soldiers on exactly the
// same material, shadow and upload path as the vehicles: nothing new for the GPU to get
// wrong, at the price of a few thousand small matrix writes a frame.
//
// The figure is modelled in metres at true proportions and scaled to the map, where a man
// stands a little taller than scale so he reads from an RTS camera. Forward is +Z, his
// right is -X, the origin is the ground under his hips.
import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { LARGE } from '../sim/size';
import type { Batch } from './batch';
import { box, boxed, cyl, merge, under } from './kit';
import { loft, setWear, type Ring } from './shape';

/** The colours of one army's kit. Build the rig with another to dress another faction. */
export interface Uniform {
  cloth: number;
  vest: number;
  pack: number;
  helmet: number;
  boots: number;
  gloves: number;
  skin: number;
  weapon: number;
}

/** No nation's pattern: worn olive drab cloth, darker webbing, black rifle. */
export const NEUTRAL: Uniform = {
  cloth: 0x8b8763,
  vest: 0x5e6146,
  pack: 0x6a6a48,
  helmet: 0x6c7052,
  boots: 0x1b1a18,
  gloves: 0x2a2b26,
  skin: 0x9a7a62,
  weapon: 0x17181a,
};

/**
 * Map units per metre of soldier: 1.8 m of man stands 0.62 units tall. On the large ground
 * he is a tenth over true scale, to be seen among its houses.
 */
const S = LARGE ? 0.55 : 0.62 / 1.8;
/** The same, for whoever sets a weapon down beside the men (models.ts, drills.ts). */
export const MAN_SCALE = S;

/**
 * What each army's men wear, as it should look once the army's coat is over it
 * (kit.ts COATS): the alliance in worn tan and olive, Russia in dark green, China in
 * sand khaki with olive webbing.
 */
const WORN: Uniform[] = [
  NEUTRAL,
  NEUTRAL,
  {
    cloth: 0x5d6a48,
    vest: 0x454d38,
    pack: 0x4f573c,
    helmet: 0x4a5340,
    boots: 0x1b1a18,
    gloves: 0x2a2b26,
    skin: 0x9a7a62,
    weapon: 0x17181a,
  },
  {
    cloth: 0x9c9675,
    vest: 0x6c6d4b,
    pack: 0x77754f,
    helmet: 0x858263,
    boots: 0x1b1a18,
    gloves: 0x2a2b26,
    skin: 0x9a7a62,
    weapon: 0x17181a,
  },
  // The rebels: a field jacket over their own clothes, a chest rig, a dark woollen cap.
  {
    cloth: 0x6f6a55,
    vest: 0x4a4636,
    pack: 0x3f4a52,
    helmet: 0x2e3034,
    boots: 0x2a221b,
    gloves: 0x2a2b26,
    skin: 0x9a7a62,
    weapon: 0x17181a,
  },
];

/** The vertex colours that come out as `WORN[faction]` under that faction's coat. */
function uniformOf(faction: number): Uniform {
  const w = WORN[faction] ?? NEUTRAL;
  const u = {} as Uniform;
  for (const k of Object.keys(w) as (keyof Uniform)[]) u[k] = under(w[k], faction);
  return u;
}

/** What a man carries: a rifle, the squad's machine gun, or a rifle and a rocket tube on his back. */
export const ARM_RIFLE = 0;
export const ARM_MG = 1;
export const ARM_TUBE = 2;
const THIGH = 0.44;
const SHIN = 0.48;
const NECK = 0.52;
const SHOULDER = 0.46;
const SHOULDER_X = 0.2;
const HIP_X = 0.09;
const UPPER = 0.29;
const FORE = 0.3;
/** Where the support hand holds the rifle, and where the muzzle is, ahead of the grip. */
const HANDGUARD = 0.2;
const MUZZLE = 0.62;

// A key stance: lean, left thigh, left knee, right thigh, right knee, head, then the rifle
// grip (x, height above the hips, z), the rifle's pitch, and the lowest the hips may sit.
// Angles are radians; a thigh swings forward for positive values, a knee only folds back.
const STAND_READY = [0.05, 0.06, 0.1, -0.06, 0.1, 0.05, -0.04, 0.26, 0.24, -0.5, 0];
const STAND_FIRE = [0.14, 0.28, 0.3, -0.22, 0.12, 0.1, -0.12, 0.47, 0.27, 0, 0];
const RUN = [0.3, 0, 0.25, 0, 0.25, 0.12, -0.05, 0.28, 0.24, -0.3, 0];
const KNEEL_READY = [0.12, 1.6, 1.75, -0.1, 1.7, 0.05, -0.05, 0.2, 0.3, -0.45, 0];
const KNEEL_FIRE = [0.22, 1.6, 1.75, -0.1, 1.7, 0.12, -0.12, 0.42, 0.3, 0, 0];
const PRONE_READY = [1.42, -1.5, 0.05, -1.5, 0.05, 0.55, -0.12, 0.02, 0.62, 0, 0.13];
const PRONE_FIRE = [1.4, -1.5, 0.05, -1.38, 0.18, 0.5, -0.12, 0.05, 0.66, 0.02, 0.13];
const FIELDS = STAND_READY.length;

/** The most men drawn in full detail at once; the rest of a crowd falls to the simple figure. */
export const NEAR_MEN = 4096;
export const FAR_MEN = 20000;

/**
 * The still figures of the distance (decision 135): the middle-distance man baked whole in
 * a few fixed poses, one instance a man instead of eight posed pieces. Six stances and a
 * stride of eight frames. Each is [kneel, prone, run, aim, stride].
 */
const STILLS: [number, number, number, number, number][] = [
  [0, 0, 0, 0, 0],
  [0, 0, 0, 1, 0],
  [1, 0, 0, 0, 0],
  [1, 0, 0, 1, 0],
  [0, 1, 0, 0, 0],
  [0, 1, 0, 1, 0],
];
export const STRIDE_FRAMES = 8;
for (let k = 0; k < STRIDE_FRAMES; k++)
  STILLS.push([0, 0, 1, 0, (k / STRIDE_FRAMES) * Math.PI * 2]);
/** Room in each still pose's batch: a pose at the halt may hold most of an army, a stride frame an eighth of the runners. */
const STILL_MEN = 8192;
const STRIDE_MEN = 4096;

/**
 * How the dead lie (I1, decision 136): a stance of `man`, then a turn of the whole figure
 * to put it on the ground, and which side the rifle fell. Each is [kneel, prone, run,
 * stride, roll about the line of his body from front to back, pitch about his hips,
 * rifle side]. No two read alike from above, so a field of them is not a field of copies.
 */
const DEAD: [number, number, number, number, number, number, number][] = [
  [0, 1, 0, 0, 0, 0, 1], // face down, arms out ahead
  [0, 1, 0, 0, Math.PI, 0, -1], // rolled onto his back
  [1, 0, 0, 0, Math.PI / 2, 0, 1], // on his side, knees drawn up
  [0, 0, 1, Math.PI / 2, Math.PI / 2, 0, -1], // down on his side in mid-stride
  [0, 0, 1, (3 * Math.PI) / 2, -Math.PI / 2, 0, 1], // the same, the other way
  [0, 0, 0, 0, -Math.PI / 2, 0.35, 1], // on his other side, legs straight
  [0, 0, 0, 0, 0, -Math.PI / 2, -1], // flat on his back
  [0, 0.55, 0, 0, -Math.PI / 2, 0, -1], // curled on his side
];
export const DEAD_POSES = DEAD.length;

/** Which still pose stands for a man in this blend of stances (the inputs of `man`). */
export function stillPose(
  kneel: number,
  prone: number,
  run: number,
  aim: number,
  stride: number,
): number {
  const wP = prone;
  const wK = kneel * (1 - prone);
  const wS = 1 - wP - wK;
  if (wS >= wP && wS >= wK && run * wS > 0.5) {
    const turn = stride / (Math.PI * 2);
    const k = Math.round((turn - Math.floor(turn)) * STRIDE_FRAMES) % STRIDE_FRAMES;
    return 6 + k;
  }
  const fire = aim > 0.5 ? 1 : 0;
  if (wP >= wK && wP > wS) return 4 + fire;
  if (wK > wS) return 2 + fire;
  return fire;
}

/** Builds one batch for a piece of the figure at a level of detail. */
export type MakeBatch = (g: THREE.BufferGeometry, capacity: number, lod: number) => Batch;

export class Soldiers {
  /** Where the last man's muzzle is and which way it points, for the flash. */
  readonly muzzle = new Float32Array(5);
  private readonly torso: Batch;
  private readonly head: Batch;
  private readonly thigh: Batch;
  private readonly shin: Batch;
  private readonly upper: Batch;
  private readonly fore: Batch;
  private readonly rifle: Batch;
  private readonly mg: Batch;
  private readonly tube: Batch;
  private readonly body1: Batch;
  private readonly thigh1: Batch;
  private readonly shin1: Batch;
  private readonly rifle1: Batch;
  private readonly arm1: Batch;
  /** One batch per still pose, and where each pose's muzzle is in the man's own frame. */
  private readonly stills: Batch[];
  /** The same poses in boxes, for men too far off to show a shape (decision 161). */
  private readonly blocks: Batch[];
  private readonly stillMuzzle: Float32Array;
  /** While baking the still poses: the pieces `put` would have drawn, and their frames. */
  private capture: { piece: THREE.BufferGeometry; f: number[] }[] | null = null;
  private readonly pieceOf = new Map<Batch, THREE.BufferGeometry>();
  private readonly p = new Float32Array(FIELDS);
  private readonly f = new Float32Array(12);
  private ox = 0;
  private oy = 0;
  private oz = 0;
  private sin = 0;
  private cos = 1;
  private r = 0;
  private g = 0;
  private b = 0;
  private a = 0;
  /** Set by `drill` for the next man: his hands leave the rifle for these places. */
  private task = false;
  private readonly hands = new Float32Array(7);

  /** The men of the army of `faction` (sim/factions.ts): its helmets, packs and rifles. */
  constructor(make: MakeBatch, faction = 0) {
    const m = buildParts(uniformOf(faction), faction);
    this.torso = make(m.torso, NEAR_MEN, 0);
    this.head = make(m.head, NEAR_MEN, 0);
    this.thigh = make(m.thigh, NEAR_MEN * 2, 0);
    this.shin = make(m.shin, NEAR_MEN * 2, 0);
    this.upper = make(m.upper, NEAR_MEN * 2, 0);
    this.fore = make(m.fore, NEAR_MEN * 2, 0);
    this.rifle = make(m.rifle, NEAR_MEN, 0);
    this.mg = make(m.mg, NEAR_MEN >> 2, 0);
    this.tube = make(m.tube, NEAR_MEN >> 2, 0);
    this.body1 = make(m.body1, FAR_MEN, 1);
    this.thigh1 = make(m.thigh1, FAR_MEN * 2, 1);
    this.shin1 = make(m.shin1, FAR_MEN * 2, 1);
    this.rifle1 = make(m.rifle1, FAR_MEN, 1);
    this.arm1 = make(m.arm1, FAR_MEN * 2, 1);

    // Bake the still poses from the very pieces and posing the middle distance uses, so a
    // man crossing from one to the other changes at most the angle of a knee.
    const pieces: [Batch, THREE.BufferGeometry][] = [
      [this.body1, m.body1],
      [this.thigh1, m.thigh1],
      [this.shin1, m.shin1],
      [this.rifle1, m.rifle1],
      [this.arm1, m.arm1],
    ];
    for (const [b, g] of pieces) this.pieceOf.set(b, g);
    // The near pieces too: the dead are baked from them (deadPoses).
    for (const [b, g] of [
      [this.torso, m.torso],
      [this.head, m.head],
      [this.thigh, m.thigh],
      [this.shin, m.shin],
      [this.upper, m.upper],
      [this.fore, m.fore],
      [this.rifle, m.rifle],
      [this.mg, m.mg],
      [this.tube, m.tube],
    ] as const)
      this.pieceOf.set(b, g);
    this.stillMuzzle = new Float32Array(STILLS.length * 3);
    const frame = new THREE.Matrix4();
    // A still figure is baked from the lean pieces, posed exactly as the middle ones are.
    const lean = new Map<THREE.BufferGeometry, THREE.BufferGeometry>([
      [m.body1, m.body2],
      [m.thigh1, m.thigh2],
      [m.shin1, m.shin2],
      [m.arm1, m.arm2],
      [m.rifle1, m.rifle2],
    ]);
    const cubes: THREE.BufferGeometry[] = [];
    const blocks: Batch[] = [];
    this.blocks = blocks;
    this.stills = STILLS.map(([kneel, prone, run, aim, stride], k) => {
      this.capture = [];
      this.man(1, 0, 0, 0, 0, 1, kneel, prone, run, aim, stride, 0, 1, 1, 1, 0);
      this.stillMuzzle.set(this.muzzle.subarray(0, 3), k * 3);
      const parts = this.capture.map(({ piece, f }) => {
        frame.set(
          f[0],
          f[3],
          f[6],
          f[9],
          f[1],
          f[4],
          f[7],
          f[10],
          f[2],
          f[5],
          f[8],
          f[11],
          0,
          0,
          0,
          1,
        );
        // Each piece as the box round it, a body as trunk and head: a fifth of the triangles.
        piece.computeBoundingBox();
        const bb = piece.boundingBox!;
        const cuts = piece === m.body1 ? [bb.min.y + (bb.max.y - bb.min.y) * 0.74] : [];
        // The trunk carries the army's colour: at this size it is all that tells sides apart.
        boxed(piece, { cuts }).forEach((b, part) => {
          if (piece === m.body1 && part === 0) b.getAttribute('teamMask').array.fill(0.55);
          cubes.push(b.applyMatrix4(frame));
        });
        const g = (lean.get(piece) ?? piece).clone();
        g.deleteAttribute('aTint'); // the middle-distance batch's own, not the shape's
        return g.applyMatrix4(frame);
      });
      this.capture = null;
      const g = mergeGeometries(parts);
      for (const p of parts) p.dispose();
      const block = mergeGeometries(cubes);
      for (const c of cubes) c.dispose();
      cubes.length = 0;
      blocks.push(make(block, k < 6 ? STILL_MEN : STRIDE_MEN, 1));
      return make(g, k < 6 ? STILL_MEN : STRIDE_MEN, 1);
    });
  }

  /**
   * Draw one distant man as a still figure: `pose` from `stillPose`, standing at (x, y, z)
   * facing (sin, cos). Sets `muzzle` like `man`. False when that pose has no room left this
   * frame, and the caller poses him in pieces instead.
   */
  still(
    pose: number,
    x: number,
    y: number,
    z: number,
    sin: number,
    cos: number,
    r: number,
    g: number,
    b: number,
    a: number,
    blocky = false,
  ): boolean {
    const batch = (blocky ? this.blocks : this.stills)[pose];
    if (batch.n >= batch.capacity) return false;
    batch.put(x, y, z, sin, cos, 1, r, g, b, a);
    const q = pose * 3;
    const lx = this.stillMuzzle[q];
    const lz = this.stillMuzzle[q + 2];
    const mz = this.muzzle;
    mz[0] = x + lx * cos + lz * sin;
    mz[1] = y + this.stillMuzzle[q + 1];
    mz[2] = z + lz * cos - lx * sin;
    mz[3] = sin;
    mz[4] = cos;
    return true;
  }

  /**
   * The dead (I1): each pose of `DEAD` baked whole, as the near (`lod` 0) or the middle
   * figure, lying on the ground with its origin at the middle of the body, and the rifle
   * beside it. Bodies stay all game, so a body is one instance and nothing else.
   */
  deadPoses(lod: number): THREE.BufferGeometry[] {
    const gun = [...this.pieceOf].find(([b]) => b === (lod === 0 ? this.rifle : this.rifle1));
    const rifle = gun ? gun[1] : null;
    const frame = new THREE.Matrix4();
    return DEAD.map(([kneel, prone, run, stride, roll, pitch, side]) => {
      this.capture = [];
      this.man(lod, 0, 0, 0, 0, 1, kneel, prone, run, 0, stride, 0, 1, 1, 1, 0);
      const parts = this.capture
        .filter(({ piece }) => piece !== rifle)
        .map(({ piece, f }) => {
          frame.set(
            f[0],
            f[3],
            f[6],
            f[9],
            f[1],
            f[4],
            f[7],
            f[10],
            f[2],
            f[5],
            f[8],
            f[11],
            0,
            0,
            0,
            1,
          );
          const g = piece.clone();
          g.deleteAttribute('aTint');
          return g.applyMatrix4(frame);
        });
      this.capture = null;
      const body = mergeGeometries(parts);
      for (const p of parts) p.dispose();
      body.applyMatrix4(
        new THREE.Matrix4().makeRotationX(pitch).multiply(new THREE.Matrix4().makeRotationZ(roll)),
      );
      body.computeBoundingBox();
      const bb = body.boundingBox!;
      body.translate(-(bb.min.x + bb.max.x) / 2, -bb.min.y - 0.006, -(bb.min.z + bb.max.z) / 2);
      if (rifle === null) return body;
      // The rifle where it fell: on its side, a little off the line of the body.
      const g = rifle.clone();
      g.deleteAttribute('aTint');
      g.scale(S, S, S)
        .rotateZ(Math.PI / 2)
        .rotateY(0.5 * side + 0.2);
      g.computeBoundingBox();
      const rb = g.boundingBox!;
      g.translate(
        side * ((bb.max.x - bb.min.x) / 2 + 0.06) - (rb.min.x + rb.max.x) / 2,
        -rb.min.y,
        0.05 * side - (rb.min.z + rb.max.z) / 2,
      );
      const out = mergeGeometries([body, g]);
      body.dispose();
      g.dispose();
      return out;
    });
  }

  /** Whether another man fits at full detail this frame. */
  get roomNear(): boolean {
    return this.torso.n < NEAR_MEN;
  }

  /** Triangles in one man at each level of detail. */
  triangles(): [number, number] {
    const t = (b: Batch) => (b.mesh.geometry.index?.count ?? 0) / 3;
    return [
      t(this.torso) +
        t(this.head) +
        2 * (t(this.thigh) + t(this.shin) + t(this.upper) + t(this.fore)) +
        t(this.rifle),
      t(this.body1) + 2 * (t(this.thigh1) + t(this.shin1) + t(this.arm1)) + t(this.rifle1),
    ];
  }

  /**
   * Draw one man standing at (x, y, z) facing (sin, cos). `kneel`, `prone`, `run` and `aim`
   * are 0 to 1 and blend the stance; `stride` is where he is in his step; `kick` is recoil;
   * `look` turns his head (radians, positive to his left).
   */
  man(
    lod: number,
    x: number,
    y: number,
    z: number,
    sin: number,
    cos: number,
    kneel: number,
    prone: number,
    run: number,
    aim: number,
    stride: number,
    kick: number,
    r: number,
    g: number,
    b: number,
    a: number,
    look = 0,
    arm = ARM_RIFLE,
    breath = 0,
  ): void {
    const task = this.task;
    this.task = false;
    const hands = this.hands;
    this.ox = x;
    this.oy = y;
    this.oz = z;
    this.sin = sin;
    this.cos = cos;
    this.r = r;
    this.g = g;
    this.b = b;
    this.a = a;

    // Blend the stance. Prone wins over kneeling, kneeling over standing; running only
    // counts on his feet.
    const wP = prone;
    const wK = kneel * (1 - prone);
    const wS = 1 - wP - wK;
    const go = run * wS;
    const p = this.p;
    for (let k = 0; k < FIELDS; k++) {
      const stand = STAND_READY[k] + (STAND_FIRE[k] - STAND_READY[k]) * aim;
      p[k] =
        wS * (stand + (RUN[k] - stand) * run) +
        wK * (KNEEL_READY[k] + (KNEEL_FIRE[k] - KNEEL_READY[k]) * aim) +
        wP * (PRONE_READY[k] + (PRONE_FIRE[k] - PRONE_READY[k]) * aim);
    }
    const swing = Math.sin(stride);
    const lift = Math.cos(stride);
    // He breathes at the halt, and bows over a weapon he serves.
    const lean = p[0] + 0.02 * breath * (1 - go) + (task ? hands[6] : 0);
    const thL = p[1] + 0.75 * swing * go;
    const knL = p[2] + 0.9 * (lift > 0 ? lift : 0) * go;
    const thR = p[3] - 0.75 * swing * go;
    const knR = p[4] + 0.9 * (lift < 0 ? -lift : 0) * go;

    // The hips sit as low as the lowest knee or foot allows, so feet stay on the ground
    // through a stride and a knee meets it when he kneels.
    const kneeL = THIGH * Math.cos(thL);
    const kneeR = THIGH * Math.cos(thR);
    const footL = kneeL + SHIN * Math.cos(thL - knL);
    const footR = kneeR + SHIN * Math.cos(thR - knR);
    const hy = Math.max(p[10], kneeL + 0.06, kneeR + 0.06, footL, footR);
    const hz = -0.3 * wP;

    const sl = Math.sin(lean);
    const cl = Math.cos(lean);
    const neckY = hy + NECK * cl;
    const neckZ = hz + NECK * sl;
    const shY = hy + SHOULDER * cl;
    const shZ = hz + SHOULDER * sl;

    // The rifle: held where the stance says, bobbing a little on the run, kicked back on a shot.
    const pitch = p[9] + 0.05 * swing * go;
    const sp = Math.sin(pitch);
    const cp = Math.cos(pitch);
    const gx = p[6];
    const gy = hy + p[7] + (0.02 * lift * go - kick * sp) + 0.006 * breath * (1 - go);
    const gz = hz + p[8] - kick * cp;
    const mz = this.muzzle;
    mz[0] = x + (gx * cos + (gz + MUZZLE * cp) * sin) * S;
    mz[1] = y + (gy + MUZZLE * sp + 0.035) * S;
    mz[2] = z + (-gx * sin + (gz + MUZZLE * cp) * cos) * S;
    mz[3] = sin;
    mz[4] = cos;

    if (lod === 0) {
      this.sag(this.torso, 0, hy, hz, -lean);
      // The head turns on the neck: he watches his arc when he is not looking down his sights.
      const hs = Math.sin(-p[5]);
      const hc = Math.cos(-p[5]);
      const ls = Math.sin(look);
      const lc = Math.cos(look);
      this.put(
        this.head,
        0,
        neckY,
        neckZ,
        lc,
        -ls * hs,
        -ls * hc,
        0,
        hc,
        -hs,
        ls,
        lc * hs,
        lc * hc,
      );
      this.leg(this.thigh, this.shin, HIP_X, hy, hz, thL, knL);
      this.leg(this.thigh, this.shin, -HIP_X, hy, hz, thR, knR);
      if (arm === ARM_TUBE) this.sag(this.tube, 0, hy, hz, -lean);
      if (task) {
        // Both hands on the weapon he serves, his rifle slung muzzle down beside the pack.
        this.sag(
          this.rifle,
          -0.2,
          hy + 0.4 * cl + 0.19 * sl,
          hz + 0.4 * sl - 0.19 * cl,
          -1.2 - lean,
        );
        this.reach(-1, shY, shZ, hands[3], hy + hands[4], hz + hands[5], wP);
        this.reach(1, shY, shZ, hands[0], hy + hands[1], hz + hands[2], wP);
      } else {
        this.sag(arm === ARM_MG ? this.mg : this.rifle, gx, gy, gz, pitch);
        // Trigger hand on the grip, support hand out on the handguard.
        this.reach(-1, shY, shZ, gx, gy - 0.02, gz, wP);
        this.reach(1, shY, shZ, gx, gy + HANDGUARD * sp, gz + HANDGUARD * cp, wP);
      }
    } else {
      this.sag(this.body1, 0, hy, hz, -lean);
      this.leg(this.thigh1, this.shin1, HIP_X, hy, hz, thL, knL);
      this.leg(this.thigh1, this.shin1, -HIP_X, hy, hz, thR, knR);
      if (task) {
        this.sag(
          this.rifle1,
          -0.2,
          hy + 0.4 * cl + 0.19 * sl,
          hz + 0.4 * sl - 0.19 * cl,
          -1.2 - lean,
        );
        this.point(-1, shY, shZ, hands[3], hy + hands[4], hz + hands[5]);
        this.point(1, shY, shZ, hands[0], hy + hands[1], hz + hands[2]);
      } else {
        this.sag(this.rifle1, gx, gy, gz, pitch);
        // One straight bone a side, from the shoulder at the hand: enough to read as arms.
        this.point(-1, shY, shZ, gx, gy - 0.02, gz);
        this.point(1, shY, shZ, gx, gy + HANDGUARD * sp, gz + HANDGUARD * cp);
      }
    }
  }

  /**
   * The next man drawn serves a weapon instead of holding his rifle: his left and right
   * hands go to these places in his own frame (metres; heights are above his hips), he bows
   * forward by `bow` radians, and his rifle rides on his back.
   */
  drill(lx: number, ly: number, lz: number, rx: number, ry: number, rz: number, bow: number): void {
    const h = this.hands;
    h[0] = lx;
    h[1] = ly;
    h[2] = lz;
    h[3] = rx;
    h[4] = ry;
    h[5] = rz;
    h[6] = bow;
    this.task = true;
  }

  /** A thigh from the hip and a shin from the knee it ends at. */
  private leg(
    thigh: Batch,
    shin: Batch,
    x: number,
    hy: number,
    hz: number,
    a: number,
    knee: number,
  ): void {
    this.sag(thigh, x, hy, hz, a);
    this.sag(shin, x, hy - THIGH * Math.cos(a), hz + THIGH * Math.sin(a), a - knee);
  }

  /** A piece turned only in the fore-and-aft plane: its down swings forward by `a`. */
  private sag(b: Batch, jx: number, jy: number, jz: number, a: number): void {
    const s = Math.sin(a);
    const c = Math.cos(a);
    this.put(b, jx, jy, jz, 1, 0, 0, 0, c, -s, 0, s, c);
  }

  /** An arm from its shoulder to a hand position: two bones, the elbow out of the way. */
  private reach(
    side: number,
    shY: number,
    shZ: number,
    tx: number,
    ty: number,
    tz: number,
    prone: number,
  ): void {
    const sx = side * SHOULDER_X;
    let nx = tx - sx;
    let ny = ty - shY;
    let nz = tz - shZ;
    const len = Math.hypot(nx, ny, nz) || 1e-6;
    const d = Math.min(Math.max(len, 0.08), UPPER + FORE - 0.005);
    nx /= len;
    ny /= len;
    nz /= len;
    // The elbow points down and out when he is up, flat out to the side when he lies.
    let ex = side * (0.5 + prone);
    let ey = -1 + 0.9 * prone;
    let ez = -0.3 * (1 - prone);
    const along = ex * nx + ey * ny + ez * nz;
    ex -= along * nx;
    ey -= along * ny;
    ez -= along * nz;
    const el = Math.hypot(ex, ey, ez) || 1e-6;
    const reachAlong = (UPPER * UPPER - FORE * FORE + d * d) / (2 * d);
    const out = Math.sqrt(Math.max(0, UPPER * UPPER - reachAlong * reachAlong)) / el;
    const kx = nx * reachAlong + ex * out;
    const ky = ny * reachAlong + ey * out;
    const kz = nz * reachAlong + ez * out;
    this.bone(this.upper, sx, shY, shZ, kx / UPPER, ky / UPPER, kz / UPPER);
    const hx = nx * d - kx;
    const hyy = ny * d - ky;
    const hzz = nz * d - kz;
    const hl = Math.hypot(hx, hyy, hzz) || 1e-6;
    this.bone(this.fore, sx + kx, shY + ky, shZ + kz, hx / hl, hyy / hl, hzz / hl);
  }

  /** The middle-distance arm: a single piece from the shoulder toward the hand. */
  private point(side: number, shY: number, shZ: number, tx: number, ty: number, tz: number) {
    const sx = side * SHOULDER_X;
    const nx = tx - sx;
    const ny = ty - shY;
    const nz = tz - shZ;
    const len = Math.hypot(nx, ny, nz) || 1e-6;
    this.bone(this.arm1, sx, shY, shZ, nx / len, ny / len, nz / len);
  }

  /** A piece whose length runs from its joint along the unit vector (dx, dy, dz). */
  private bone(b: Batch, jx: number, jy: number, jz: number, dx: number, dy: number, dz: number) {
    const yx = -dx;
    const yy = -dy;
    const yz = -dz;
    // Sideways axis: square to the bone and to forward, or to up when the bone runs forward.
    let xx = yy;
    let xy = -yx;
    let xz = 0;
    let l = Math.hypot(xx, xy);
    if (l < 0.2) {
      xx = -yz;
      xy = 0;
      xz = yx;
      l = Math.hypot(xx, xz);
      if (yz > 0) {
        xx = -xx;
        xz = -xz;
      }
    }
    xx /= l;
    xy /= l;
    xz /= l;
    this.put(
      b,
      jx,
      jy,
      jz,
      xx,
      xy,
      xz,
      yx,
      yy,
      yz,
      xy * yz - xz * yy,
      xz * yx - xx * yz,
      xx * yy - xy * yx,
    );
  }

  /** Write one piece: a joint and three axes in the man's own frame, turned and placed. */
  private put(
    b: Batch,
    jx: number,
    jy: number,
    jz: number,
    xx: number,
    xy: number,
    xz: number,
    yx: number,
    yy: number,
    yz: number,
    zx: number,
    zy: number,
    zz: number,
  ): void {
    const f = this.f;
    const s = this.sin;
    const capture = this.capture;
    const c = this.cos;
    f[0] = (xx * c + xz * s) * S;
    f[1] = xy * S;
    f[2] = (xz * c - xx * s) * S;
    f[3] = (yx * c + yz * s) * S;
    f[4] = yy * S;
    f[5] = (yz * c - yx * s) * S;
    f[6] = (zx * c + zz * s) * S;
    f[7] = zy * S;
    f[8] = (zz * c - zx * s) * S;
    f[9] = this.ox + (jx * c + jz * s) * S;
    f[10] = this.oy + jy * S;
    f[11] = this.oz + (jz * c - jx * s) * S;
    if (capture) capture.push({ piece: this.pieceOf.get(b)!, f: Array.from(f) });
    else b.frame(f, this.r, this.g, this.b, this.a);
  }
}

/**
 * The pieces of the figure, in metres, each with its joint at the origin. Bodies and limbs
 * are skins over rings (shape.ts), so a man has shoulders, a waist, calves and a helmet
 * with a curve to it; his kit is boxes, which is what kit is. The middle-distance figure
 * is the same man with fewer points.
 */
function buildParts(u: Uniform, faction: number) {
  setWear(0.018);
  const cloth = { cloth: true };
  const body = (seg: number, fine: boolean): Ring[] => {
    const r: Ring[] = [
      { y: -0.03, rx: 0.14, rz: 0.095 },
      { y: 0.06, rx: 0.168, rz: 0.115 },
      { y: 0.17, rx: 0.148, rz: 0.098 },
      { y: 0.3, rx: 0.172, rz: 0.115 },
      { y: 0.42, rx: 0.2, rz: 0.118 },
      { y: 0.485, rx: 0.165, rz: 0.095 },
      { y: 0.53, rx: 0.055, rz: 0.058 },
    ];
    return fine || seg > 5 ? r : [r[0], r[1], r[2], r[4], r[5], r[6]];
  };
  const carrier = (seg: number) =>
    loft(
      [
        { y: 0.15, rx: 0.165, rz: 0.118 },
        { y: 0.19, rx: 0.19, rz: 0.142 },
        { y: 0.41, rx: 0.196, rz: 0.148 },
        { y: 0.455, rx: 0.165, rz: 0.118 },
      ],
      { seg, square: 3.6, color: u.vest, ...cloth },
    );
  // The pack: the alliance's tall assault pack, Russia's small squat one, China's slim one.
  const pack = (seg: number) =>
    loft(
      faction === 2 || faction === 4
        ? [
            { y: 0.17, rx: 0.14, rz: 0.07 },
            { y: 0.21, rx: 0.16, rz: 0.1 },
            { y: 0.37, rx: 0.155, rz: 0.1 },
            { y: 0.41, rx: 0.13, rz: 0.07 },
          ]
        : faction === 3
          ? [
              { y: 0.16, rx: 0.115, rz: 0.06 },
              { y: 0.2, rx: 0.135, rz: 0.078 },
              { y: 0.43, rx: 0.13, rz: 0.074 },
              { y: 0.47, rx: 0.105, rz: 0.055 },
            ]
          : [
              { y: 0.15, rx: 0.13, rz: 0.07 },
              { y: 0.2, rx: 0.155, rz: 0.092 },
              { y: 0.44, rx: 0.15, rz: 0.088 },
              { y: 0.5, rx: 0.12, rz: 0.062 },
            ],
      { seg, square: 3.2, color: u.pack, at: [0, 0, faction === 3 ? -0.2 : -0.215], ...cloth },
    );
  const skull = (seg: number, at: number) =>
    loft(
      [
        { y: 0, rx: 0.052, rz: 0.055 },
        { y: 0.055, rx: 0.05, rz: 0.058 },
        { y: 0.085, rx: 0.07, rz: 0.082, z: 0.008 },
        { y: 0.15, rx: 0.08, rz: 0.094, z: 0.006 },
        { y: 0.2, rx: 0.074, rz: 0.086 },
      ],
      { seg, color: u.skin, at: [0, at, 0] },
    );
  // The helmet is most of what tells one army's man from another's at a glance: the
  // alliance's high-cut shell that clears the ears for a headset, Russia's deep round pot
  // that covers them, China's with a flared rim all round.
  const helmet = (seg: number, at: number) =>
    loft(
      faction === 4
        ? [
            // No helmet: a knitted cap pulled down over the ears.
            { y: 0.118, rx: 0.083, rz: 0.097, z: 0.004 },
            { y: 0.16, rx: 0.087, rz: 0.101, z: 0.004 },
            { y: 0.212, rx: 0.079, rz: 0.091 },
            { y: 0.238, rx: 0.04, rz: 0.047 },
          ]
        : faction === 2
          ? [
              { y: 0.085, rx: 0.108, rz: 0.118, z: -0.014 },
              { y: 0.12, rx: 0.116, rz: 0.132, z: -0.008 },
              { y: 0.2, rx: 0.112, rz: 0.128, z: -0.006 },
              { y: 0.262, rx: 0.084, rz: 0.098 },
              { y: 0.29, rx: 0.036, rz: 0.044 },
            ]
          : faction === 3
            ? [
                { y: 0.112, rx: 0.126, rz: 0.146, z: -0.004 },
                { y: 0.132, rx: 0.11, rz: 0.128, z: -0.006 },
                { y: 0.205, rx: 0.104, rz: 0.121, z: -0.004 },
                { y: 0.255, rx: 0.078, rz: 0.092 },
                { y: 0.276, rx: 0.034, rz: 0.042 },
              ]
            : [
                { y: 0.128, rx: 0.106, rz: 0.124, z: -0.006 },
                { y: 0.15, rx: 0.11, rz: 0.128, z: -0.006 },
                { y: 0.215, rx: 0.103, rz: 0.12, z: -0.004 },
                { y: 0.262, rx: 0.076, rz: 0.09 },
                { y: 0.284, rx: 0.034, rz: 0.042 },
              ],
      { seg, color: u.helmet, team: 0.1, at: [0, at, 0] },
    );

  const torso = merge([
    loft(body(10, true), { seg: 10, square: 2.5, color: u.cloth, ...cloth }),
    carrier(8),
    pack(8),
    box(0.345, 0.045, 0.24, { at: [0, 0.14, 0], color: u.vest, ...cloth }), // belt
    // Magazine pouches across the front, a pouch on each hip.
    box(0.085, 0.125, 0.05, { at: [-0.095, 0.25, 0.165], color: u.pack, ...cloth }),
    box(0.085, 0.125, 0.05, { at: [0, 0.25, 0.168], color: u.pack, ...cloth }),
    box(0.085, 0.125, 0.05, { at: [0.095, 0.25, 0.165], color: u.pack, ...cloth }),
    box(0.06, 0.11, 0.11, { at: [0.185, 0.12, -0.02], color: u.pack, ...cloth }),
    box(0.06, 0.11, 0.11, { at: [-0.185, 0.12, 0.0], color: u.pack, ...cloth }),
    box(0.2, 0.03, 0.02, { at: [0, 0.35, 0.152], team: 1 }), // name tape: the army's colour
    ...(faction === 4
      ? [
          // Two rockets for the launcher up out of the pack, a water bottle on the belt,
          // and a strip of cloth in the army's colour tied round the arm and the neck.
          cyl(0.03, 0.3, 'y', { at: [0.07, 0.52, -0.2], color: u.weapon }, 6),
          cyl(0.03, 0.3, 'y', { at: [-0.05, 0.5, -0.21], rot: [0, 0, 0.15], color: u.weapon }, 6),
          cyl(0.045, 0.12, 'y', { at: [-0.16, 0.13, -0.12], color: u.gloves }, 7),
          box(0.2, 0.05, 0.19, { at: [0, 0.475, 0.0], team: 1 }),
        ]
      : faction === 2
        ? [
            // A sleeping mat rolled under the pack, a medical pouch on the back of the belt.
            cyl(0.065, 0.36, 'x', { at: [0, 0.13, -0.19], color: u.vest, ...cloth }, 7),
            box(0.1, 0.09, 0.06, { at: [0.1, 0.11, -0.14], color: u.pack, ...cloth }),
          ]
        : faction === 3
          ? [
              // A canteen on the hip and the folded spade's handle up the side of the pack.
              cyl(0.05, 0.13, 'y', { at: [-0.15, 0.13, -0.13], color: u.vest, ...cloth }, 7),
              box(0.035, 0.34, 0.035, { at: [0.15, 0.34, -0.22], color: u.weapon }),
              box(0.09, 0.11, 0.03, { at: [0.15, 0.18, -0.22], color: u.weapon }),
            ]
          : [
              // A radio high on the left with its aerial, a bedroll across the top of the pack.
              box(0.07, 0.1, 0.045, { at: [0.11, 0.39, 0.158], color: u.gloves }),
              box(0.012, 0.16, 0.012, { at: [0.135, 0.5, 0.15], color: u.weapon }),
              cyl(0.055, 0.3, 'x', { at: [0, 0.545, -0.2], color: u.cloth, ...cloth }, 7),
            ]),
  ]);
  const head = merge([
    skull(8, 0),
    helmet(9, 0),
    box(0.15, 0.03, 0.02, { at: [0, 0.135, 0.092], color: u.weapon }), // glasses
    box(0.07, 0.05, 0.012, {
      at: [0, 0.2, faction === 2 ? -0.131 : faction === 4 ? -0.104 : -0.123],
      team: 1,
    }), // helmet patch, seen from behind
    ...(faction === 4
      ? []
      : faction === 2
        ? [
            // Goggles pushed up on the front of the helmet.
            box(0.16, 0.05, 0.03, { at: [0, 0.215, 0.118], color: u.weapon }),
          ]
        : faction === 3
          ? [box(0.04, 0.04, 0.012, { at: [0, 0.19, 0.122], team: 1 })] // the badge on the front
          : [
              box(0.05, 0.035, 0.045, { at: [0, 0.225, 0.118], color: u.weapon }), // night-sight mount
              box(0.03, 0.075, 0.075, { at: [0.098, 0.12, 0], color: u.gloves }), // headset
              box(0.03, 0.075, 0.075, { at: [-0.098, 0.12, 0], color: u.gloves }),
            ]),
  ]);
  const thighRings: Ring[] = [
    { y: 0.03, rx: 0.08, rz: 0.092 },
    { y: -0.1, rx: 0.084, rz: 0.096, z: 0.006 },
    { y: -0.3, rx: 0.068, rz: 0.076 },
    { y: -THIGH, rx: 0.058, rz: 0.064 },
  ];
  const thigh = merge([
    loft(thighRings, { seg: 8, color: u.cloth, ...cloth }),
    box(0.03, 0.14, 0.11, { at: [0, -0.22, 0], color: u.cloth, ...cloth }), // cargo pocket
  ]);
  const shinRings = (toe: number): Ring[] => [
    { y: 0.025, rx: 0.058, rz: 0.064 },
    { y: -0.1, rx: 0.058, rz: 0.07, z: -0.012 },
    { y: -0.27, rx: 0.045, rz: 0.05 },
    { y: -0.35, rx: 0.047, rz: 0.054, color: u.boots },
    { y: -0.43, rx: 0.052, rz: 0.1 * toe, z: 0.045, color: u.boots },
    { y: -SHIN, rx: 0.054, rz: 0.125 * toe, z: 0.058, color: u.boots },
  ];
  const shin = merge([
    loft(shinRings(1), { seg: 8, square: 2.4, color: u.cloth, ...cloth }),
    loft(
      [
        { y: -0.07, rx: 0.05, rz: 0.02 },
        { y: -0.02, rx: 0.062, rz: 0.03 },
        { y: 0.035, rx: 0.05, rz: 0.02 },
      ],
      { seg: 6, color: u.vest, at: [0, 0, 0.062] },
    ), // knee pad
  ]);
  const upper = merge([
    loft(
      [
        { y: 0.045, rx: 0.03, rz: 0.035 },
        { y: 0.01, rx: 0.06, rz: 0.066 },
        { y: -0.1, rx: 0.052, rz: 0.058 },
        { y: -UPPER - 0.01, rx: 0.044, rz: 0.048 },
      ],
      { seg: 7, color: u.cloth, ...cloth },
    ),
    // The army's colour on both sleeves (the piece serves either arm).
    box(0.125, 0.075, 0.07, { at: [0, -0.07, 0], team: 1 }),
  ]);
  const fore = loft(
    [
      { y: 0.01, rx: 0.045, rz: 0.048 },
      { y: -0.08, rx: 0.046, rz: 0.048 },
      { y: -0.21, rx: 0.036, rz: 0.038 },
      { y: -0.225, rx: 0.04, rz: 0.044, color: u.gloves },
      { y: -0.3, rx: 0.038, rz: 0.048, color: u.gloves },
    ],
    { seg: 7, color: u.cloth, ...cloth },
  );
  // Weapons are a third thicker than life so they do not vanish at arm's length from the
  // camera. The grip is at the origin, the muzzle 0.62 ahead of it on every one.
  // The rebels (I8) carry what the invader carries: taken, bought or left behind.
  const eastern = faction === 2 || faction === 4;
  const steel = under(0x2b2e2c, faction);
  const wood = under(0x4a3524, faction);
  const rifle = eastern
    ? // Russia: a long-stroke rifle. Curved magazine, gas tube over the barrel, a
      // front sight post, no optic to speak of.
      merge([
        box(0.045, 0.065, 0.3, { at: [0, 0.035, 0.03], color: u.weapon }),
        box(0.036, 0.1, 0.055, { at: [0, -0.05, 0.115], rot: [0.3, 0, 0], color: wood }),
        box(0.036, 0.09, 0.055, { at: [0, -0.125, 0.155], rot: [0.62, 0, 0], color: wood }),
        box(0.036, 0.1, 0.045, { at: [0, -0.04, -0.03], rot: [-0.35, 0, 0], color: u.weapon }),
        box(0.03, 0.05, 0.22, { at: [0, 0.03, -0.22], color: u.weapon }),
        box(0.04, 0.1, 0.03, { at: [0, 0.01, -0.33], color: steel }),
        box(0.05, 0.055, 0.17, { at: [0, 0.035, 0.265], color: wood }),
        cyl(0.014, 0.28, 'z', { at: [0, 0.03, 0.47], color: steel }, 5),
        cyl(0.016, 0.2, 'z', { at: [0, 0.062, 0.3], color: steel }, 5),
        box(0.016, 0.06, 0.02, { at: [0, 0.065, 0.52], color: u.weapon }),
        cyl(0.022, 0.06, 'z', { at: [0, 0.03, 0.59], color: u.weapon }, 6),
        box(0.022, 0.025, 0.06, { at: [0, 0.08, 0.0], color: u.weapon }),
      ])
    : faction === 3
      ? // China: a bullpup. The magazine sits behind the grip, a carrying handle runs
        // along the top, the barrel is short out of the front.
        merge([
          box(0.05, 0.085, 0.5, { at: [0, 0.035, -0.06], color: u.weapon }),
          box(0.038, 0.15, 0.06, { at: [0, -0.07, -0.17], rot: [0.25, 0, 0], color: steel }),
          box(0.036, 0.1, 0.045, { at: [0, -0.04, 0.0], rot: [-0.3, 0, 0], color: u.weapon }),
          box(0.012, 0.06, 0.1, { at: [0, -0.035, 0.07], color: u.weapon }),
          box(0.022, 0.02, 0.3, { at: [0, 0.135, 0.0], color: u.weapon }),
          box(0.022, 0.06, 0.025, { at: [0, 0.105, 0.14], color: u.weapon }),
          box(0.022, 0.06, 0.025, { at: [0, 0.105, -0.14], color: u.weapon }),
          box(0.046, 0.06, 0.16, { at: [0, 0.03, 0.26], color: steel }),
          cyl(0.014, 0.26, 'z', { at: [0, 0.04, 0.46], color: steel }, 5),
          cyl(0.022, 0.06, 'z', { at: [0, 0.04, 0.59], color: u.weapon }, 6),
        ])
      : // The alliance: a carbine with optic, magazine, stock and suppressor.
        merge([
          box(0.045, 0.07, 0.26, { at: [0, 0.035, 0.04], color: u.weapon }),
          box(0.036, 0.14, 0.055, { at: [0, -0.065, 0.1], rot: [0.22, 0, 0], color: steel }),
          box(0.036, 0.1, 0.045, { at: [0, -0.04, -0.03], rot: [-0.35, 0, 0], color: u.weapon }),
          box(0.034, 0.05, 0.2, { at: [0, 0.035, -0.19], color: u.weapon }),
          box(0.042, 0.11, 0.035, { at: [0, 0.012, -0.3], color: steel }),
          cyl(0.03, 0.27, 'z', { at: [0, 0.04, 0.3], color: steel }, 7),
          cyl(0.013, 0.12, 'z', { at: [0, 0.04, 0.48], color: u.weapon }, 5),
          cyl(0.023, 0.14, 'z', { at: [0, 0.04, 0.56], color: steel }, 6),
          cyl(0.026, 0.1, 'z', { at: [0, 0.105, 0.05], color: u.weapon }, 6),
          box(0.02, 0.03, 0.05, { at: [0, 0.078, 0.05], color: u.weapon }),
        ]);
  // The squad's machine gun: a long heavy barrel, a box of belt under it, a folded bipod.
  // Russia's has its box slung low and a long flash hider; the others a squarer box.
  const mg = merge([
    box(0.055, 0.085, 0.36, { at: [0, 0.04, 0.02], color: u.weapon }),
    box(0.036, 0.1, 0.045, { at: [0, -0.04, -0.03], rot: [-0.35, 0, 0], color: u.weapon }),
    box(0.04, 0.07, 0.24, { at: [0, 0.03, -0.25], color: eastern ? wood : u.weapon }),
    box(0.045, 0.12, 0.035, { at: [0, 0.01, -0.37], color: steel }),
    eastern
      ? box(0.09, 0.11, 0.2, { at: [0.01, -0.075, 0.1], color: steel })
      : box(0.12, 0.12, 0.13, { at: [0.035, -0.07, 0.11], color: u.pack, cloth: true }),
    cyl(0.03, 0.2, 'z', { at: [0, 0.045, 0.3], color: steel }, 6),
    cyl(0.018, 0.3, 'z', { at: [0, 0.045, 0.47], color: steel }, 5),
    cyl(0.024, eastern ? 0.1 : 0.05, 'z', { at: [0, 0.045, 0.59], color: u.weapon }, 6),
    box(0.02, 0.02, 0.26, { at: [0.03, -0.005, 0.44], color: u.weapon }), // bipod, folded
    box(0.02, 0.02, 0.26, { at: [-0.03, -0.005, 0.44], color: u.weapon }),
    box(0.02, 0.05, 0.12, { at: [0, 0.105, 0.02], color: u.weapon }), // carrying handle
  ]);
  // The squad's rocket, slung across the back outside the pack; its joint is the hips, as
  // the torso's. Russia's is the thin tube with the fat warhead standing above the shoulder
  // that everyone knows; the others carry a plain disposable tube.
  const across = {
    at: [0.02, 0.36, -0.335] as [number, number, number],
    rot: [0.12, 0, -0.5] as [number, number, number],
  };
  const tube = eastern
    ? merge([
        cyl(0.03, 0.9, 'y', { ...across, color: steel }, 6),
        cyl(0.042, 0.3, 'y', { at: [0.02, 0.33, -0.335], rot: across.rot, color: wood }, 6),
        cyl(0.062, 0.2, 'y', { at: [0.272, 0.84, -0.4], rot: across.rot, color: u.vest }, 7, 0.02),
        cyl(0.03, 0.12, 'y', { at: [0.2, 0.7, -0.38], rot: across.rot, color: u.vest }, 6, 0.062),
        cyl(0.03, 0.1, 'y', { at: [-0.215, -0.07, -0.28], rot: across.rot, color: steel }, 6, 0.05),
      ])
    : merge([
        cyl(
          faction === 3 ? 0.055 : 0.05,
          faction === 3 ? 0.9 : 1.0,
          'y',
          { ...across, color: u.vest },
          7,
        ),
        cyl(0.062, 0.07, 'y', { at: [0.25, 0.79, -0.39], rot: across.rot, color: u.weapon }, 7),
        cyl(0.062, 0.07, 'y', { at: [-0.21, -0.07, -0.28], rot: across.rot, color: u.weapon }, 7),
        box(0.03, 0.05, 0.1, { at: [0.06, 0.43, -0.39], rot: across.rot, color: u.weapon }),
      ]);

  // The middle distance: the same man in one piece above the hips, with straight arms.
  const body1 = merge([
    loft(body(5, false), { seg: 6, square: 2.5, color: u.cloth, ...cloth }),
    carrier(4),
    box(0.27, 0.32, 0.15, { at: [0, 0.32, -0.21], color: u.pack, ...cloth }),
    skull(5, 0.52),
    helmet(6, 0.52),
  ]);
  const thigh1 = loft([thighRings[0], thighRings[1], thighRings[3]], {
    seg: 5,
    color: u.cloth,
    ...cloth,
  });
  const s1 = shinRings(1);
  const shin1 = loft([s1[0], s1[1], s1[3], s1[4], s1[5]], {
    seg: 5,
    square: 2.4,
    color: u.cloth,
    ...cloth,
  });
  const arm1 = loft(
    [
      { y: 0.03, rx: 0.058, rz: 0.062 },
      { y: -0.28, rx: 0.044, rz: 0.046 },
      { y: -0.47, rx: 0.036, rz: 0.04, team: 0 },
      { y: -0.55, rx: 0.038, rz: 0.044, color: u.gloves },
    ],
    { seg: 4, color: u.cloth, team: 0.5, ...cloth },
  );
  const rifle1 = merge([
    box(0.05, 0.08, 0.62, { at: [0, 0.03, -0.02], color: u.weapon }),
    box(0.04, 0.04, 0.34, { at: [0, 0.04, 0.45], color: steel }),
    box(0.04, 0.13, 0.05, { at: [0, -0.06, 0.1], color: steel }),
  ]);
  // The still figure (80 m and beyond): the same man again with square limbs left open at
  // the ends, a plate for the load carrier and one box for the rifle: under half the
  // triangles. At that size a limb is three pixels wide and no open end can be seen.
  const open = { cap: 'none' as const };
  const body2 = merge([
    loft(body(5, false), { seg: 4, square: 2.5, color: u.cloth, ...cloth, ...open }),
    box(0.27, 0.32, 0.15, { at: [0, 0.32, -0.21], color: u.pack, ...cloth }),
    box(0.3, 0.26, 0.05, { at: [0, 0.3, 0.1], color: u.vest, ...cloth }),
    loft(
      [
        { y: 0, rx: 0.052, rz: 0.055 },
        { y: 0.085, rx: 0.07, rz: 0.082, z: 0.008 },
        { y: 0.2, rx: 0.074, rz: 0.086 },
      ],
      { seg: 4, color: u.skin, at: [0, 0.52, 0], ...open },
    ),
    helmet(5, 0.52),
  ]);
  const thigh2 = loft([thighRings[0], thighRings[3]], {
    seg: 4,
    color: u.cloth,
    ...cloth,
    ...open,
  });
  const shin2 = loft([s1[0], s1[3], s1[5]], {
    seg: 4,
    square: 2.4,
    color: u.cloth,
    ...cloth,
    ...open,
  });
  const arm2 = loft(
    [
      { y: 0.03, rx: 0.058, rz: 0.062 },
      { y: -0.47, rx: 0.036, rz: 0.04, team: 0 },
      { y: -0.55, rx: 0.038, rz: 0.044, color: u.gloves },
    ],
    { seg: 4, color: u.cloth, team: 0.5, ...cloth, ...open },
  );
  const rifle2 = box(0.05, 0.08, 0.96, { at: [0, 0.03, 0.15], color: u.weapon });
  setWear(0.045);
  return {
    body2,
    thigh2,
    shin2,
    arm2,
    rifle2,
    torso,
    head,
    thigh,
    shin,
    upper,
    fore,
    rifle,
    mg,
    tube,
    body1,
    thigh1,
    shin1,
    arm1,
    rifle1,
  };
}
