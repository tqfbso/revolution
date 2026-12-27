// What the rest of the game asks of the air (dust, smoke, bursts), answered by The Velna's: the same
// calls as client/effects.ts, in the game's own units.
import * as THREE from 'three/webgpu';
import type { Effects } from '../client/effects';
import { type Fx, WIND } from './command/fx';
import { toMetres } from './forces';

const rnd = (a: number, b: number) => a + Math.random() * (b - a);

export class Air implements Pick<Effects, keyof Effects> {
  readonly group = new THREE.Group();
  count = 0;
  thin = 0;
  dustiness = 1;
  night = false;
  /** none until the scene is open */
  fx: Fx | null = null;

  private black(x: number, y: number, z: number, size: number, life: number, alpha: number): void {
    const k = rnd(0.045, 0.075);
    this.fx?.puff({
      x: x + rnd(-0.6, 0.6),
      y,
      z: z + rnd(-0.6, 0.6),
      vx: WIND.x * 0.9,
      vy: rnd(3.6, 6),
      vz: WIND.z * 0.9,
      size,
      grow: size * 0.5,
      life,
      alpha,
      r: k,
      g: k,
      b: k,
    });
  }
  private flame(x: number, y: number, z: number, size: number): void {
    this.fx?.puff({
      sheet: 2,
      x,
      y: y + size * 0.5,
      z,
      size: size * rnd(1.6, 2.2),
      grow: 0.1,
      life: 1.6,
      roll: 1.6,
      start: rnd(0, 40),
      alpha: 1,
      r: 0.09,
      g: 0.08,
      b: 0.075,
      spin: 0,
      turn: rnd(-0.12, 0.12),
    });
  }

  dust(ux: number, uy: number, uz: number, paved: boolean, big: number): void {
    if (this.dustiness <= 0) return;
    const [x, y, z] = toMetres([ux, uy, uz]);
    this.fx?.wisp({
      x: x + rnd(-1, 1),
      y: y + 0.15,
      z: z + rnd(-1, 1),
      vy: rnd(0.1, 0.4),
      size: 0.5 * big,
      grow: 0.8 * big,
      life: rnd(1.2, 2.6),
      alpha: paved ? 0.06 : 0.16,
    });
  }
  squadHit(ux: number, uy: number, uz: number): void {
    const [x, y, z] = toMetres([ux, uy, uz]);
    for (let i = 0; i < 2; i++)
      this.fx?.wisp(
        {
          x: x + rnd(-1.4, 1.4),
          y: y + 0.4,
          z: z + rnd(-1.4, 1.4),
          vx: rnd(-1, 1),
          vy: rnd(0.4, 1.4),
          vz: rnd(-1, 1),
          size: 0.9,
          grow: 1.1,
          life: rnd(1.4, 2.8),
          alpha: 0.3,
        },
        420,
      );
  }
  burst(ux: number, uy: number, uz: number): void {
    const [x, y, z] = toMetres([ux, uy, uz]);
    this.fx?.blast(x, y, z, 0.6);
  }
  shellImpact(ux: number, uy: number, uz: number): void {
    const [x, y, z] = toMetres([ux, uy, uz]);
    this.fx?.blast(x, y, z, 1.35);
  }
  explosion(ux: number, uy: number, uz: number): void {
    const [x, y, z] = toMetres([ux, uy, uz]);
    this.fx?.blast(x, y + 0.6, z, 1.15, false, 0.3);
    for (let i = 0; i < 5; i++) this.black(x, y + 1.5, z, rnd(2, 3.4), rnd(5, 9), 0.7);
    for (let i = 0; i < 3; i++) this.flame(x + rnd(-1, 1), y + 1, z + rnd(-1, 1), 1.5);
  }
  wreckSmoke(ux: number, uy: number, uz: number, heat: number): void {
    const [x, y, z] = toMetres([ux, uy, uz]);
    this.black(x, y + 1.4, z, 1.3 + heat * 0.7, rnd(5, 9), 0.38 + heat * 0.32);
    if (Math.random() < heat * 0.9) this.flame(x + rnd(-0.6, 0.6), y + 1.2, z, 0.8 + heat * 0.7);
  }
  windowFire(ux: number, uy: number, uz: number, nx: number, nz: number, heat: number): void {
    const [x, y, z] = toMetres([ux, uy, uz]);
    this.flame(x + nx * 0.4, y, z + nz * 0.4, 0.7 + heat * 0.7);
    if (Math.random() < 0.6)
      this.black(x + nx, y + 1.2, z + nz, 1 + heat * 0.7, rnd(4, 8), 0.3 + heat * 0.25);
  }
  smokeScreen(ux: number, uy: number, uz: number): void {
    const [x, y, z] = toMetres([ux, uy, uz]);
    this.fx?.puff({
      x: x + rnd(-16, 16),
      y: y + rnd(1, 5),
      z: z + rnd(-16, 16),
      vx: WIND.x,
      vy: rnd(0.15, 0.5),
      vz: WIND.z,
      size: 9,
      grow: 1.4,
      life: rnd(6, 9),
      alpha: 0.75,
      r: 0.5,
      g: 0.51,
      b: 0.52,
    });
  }
  flare(ux: number, uy: number, uz: number): void {
    const [x, y, z] = toMetres([ux, uy, uz]);
    this.fx?.flame(x, y, z, 0, 1, 0, 2.2);
  }

  // What guns do is the painter's (forces.ts): it knows where their muzzles are.
  cannonShot(): void {}
  muzzle(): void {}
  rifleBurst(): void {}
  missile(): void {}
  howitzer(): void {}
  mortar(): void {}
  autocannon(): void {}
  /** The scene steps it, with the eye in metres. */
  update(): void {}
}
