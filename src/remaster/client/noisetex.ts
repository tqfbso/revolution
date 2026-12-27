// Noise from a texture instead of from arithmetic. The procedural surfaces (surfaces.ts,
// buildingsurfaces.ts) call noise dozens of times per pixel; MaterialX noise in TSL costs
// tens of instructions per call, fractal noise runs 3D Perlin once per octave in a loop and
// Worley visits nine cells. On a MacBook Air that was most of the frame. Here the same
// three kinds of noise are computed once on the CPU into one tiling half-float texture with
// its own mip chain, and every call becomes a single filtered fetch. Mips also filter the
// fine grain at a distance for free.
//
// Channels, each tiling seamlessly across the texture:
//   r  gradient noise, NOISE_CELLS lattice cells across, same gradients and scale as
//      mx_noise_float, about -1..1
//   g  four octaves of that noise (amplitude 1, 0.5, 0.25, 0.125), FBM_CELLS across the
//      base octave, like mx_fractal_noise_float
//   b  squared distance to the nearest Worley feature point, WORLEY_CELLS across
//   a  squared distance to the second nearest, as mx_worley_noise_vec2 gives (metric 1)
import * as THREE from 'three/webgpu';
import { texture, vec2 } from 'three/tsl';

type F = THREE.Node<'float'>;
type V2 = THREE.Node<'vec2'>;

const SIZE = 512;
const NOISE_CELLS = 64;
const FBM_CELLS = 16;
const WORLEY_CELLS = 32;

function hash2(x: number, y: number, seed: number): number {
  let h = Math.imul(x, 0x27d4eb2d) ^ Math.imul(y, 0x165667b1) ^ Math.imul(seed, 0x9e3779b9);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return (h ^ (h >>> 16)) >>> 0;
}

const fade = (t: number) => t * t * t * (t * (t * 6 - 15) + 10);

/** MaterialX's 2D gradient: eight directions picked from the low bits of the hash. */
function grad(h: number, x: number, y: number): number {
  const b = h & 7;
  const u = b < 4 ? x : y;
  const v = 2 * (b < 4 ? y : x);
  return (b & 1 ? -u : u) + (b & 2 ? -v : v);
}

/** Gradient noise with the lattice wrapped every `period` cells, so it tiles. */
function perlin(x: number, y: number, period: number, seed: number): number {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const fx = x - xi;
  const fy = y - yi;
  const x0 = ((xi % period) + period) % period;
  const y0 = ((yi % period) + period) % period;
  const x1 = (x0 + 1) % period;
  const y1 = (y0 + 1) % period;
  const u = fade(fx);
  const v = fade(fy);
  const a = grad(hash2(x0, y0, seed), fx, fy);
  const b = grad(hash2(x1, y0, seed), fx - 1, fy);
  const c = grad(hash2(x0, y1, seed), fx, fy - 1);
  const d = grad(hash2(x1, y1, seed), fx - 1, fy - 1);
  return 0.6616 * (a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v);
}

/** Squared distances to the nearest two jittered feature points, wrapped every `period` cells. */
function worley(x: number, y: number, period: number, out: Float32Array): void {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  let d1 = 1e6;
  let d2 = 1e6;
  for (let j = -1; j <= 1; j++) {
    for (let i = -1; i <= 1; i++) {
      const cx = xi + i;
      const cy = yi + j;
      const wx = ((cx % period) + period) % period;
      const wy = ((cy % period) + period) % period;
      const h = hash2(wx, wy, 7);
      const px = cx + (h & 0xffff) / 0xffff;
      const py = cy + (h >>> 16) / 0xffff;
      const dx = px - x;
      const dy = py - y;
      const d = dx * dx + dy * dy;
      if (d < d1) {
        d2 = d1;
        d1 = d;
      } else if (d < d2) d2 = d;
    }
  }
  out[0] = d1;
  out[1] = d2;
}

function build(): THREE.DataTexture {
  return bake(values());
}

/** What the noise is at every texel, before any mips. */
function values(): Float32Array {
  const level0 = new Float32Array(SIZE * SIZE * 4);
  const w = new Float32Array(2);
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      const i = (y * SIZE + x) * 4;
      const u = (x + 0.5) / SIZE;
      const v = (y + 0.5) / SIZE;
      level0[i] = perlin(u * NOISE_CELLS, v * NOISE_CELLS, NOISE_CELLS, 1);
      let f = 0;
      let amp = 1;
      let cells = FBM_CELLS;
      for (let o = 0; o < 4; o++) {
        f += amp * perlin(u * cells, v * cells, cells, 11 + o);
        amp *= 0.5;
        cells *= 2;
      }
      level0[i + 1] = f;
      worley(u * WORLEY_CELLS, v * WORLEY_CELLS, WORLEY_CELLS, w);
      level0[i + 2] = w[0];
      level0[i + 3] = w[1];
    }
  }
  return level0;
}

/** Makes a tiling texture of one picture of numbers. */
function bake(level0: Float32Array): THREE.DataTexture {
  // the mip chain, box filtered, wrapping like the texture does
  const mipmaps: { data: Uint16Array; width: number; height: number }[] = [];
  let src = level0;
  let size = SIZE;
  for (;;) {
    const half = new Uint16Array(src.length);
    for (let k = 0; k < src.length; k++) half[k] = THREE.DataUtils.toHalfFloat(src[k]);
    mipmaps.push({ data: half, width: size, height: size });
    if (size === 1) break;
    const next = size >> 1;
    const dst = new Float32Array(next * next * 4);
    for (let y = 0; y < next; y++) {
      for (let x = 0; x < next; x++) {
        for (let c = 0; c < 4; c++) {
          const a = (2 * y * size + 2 * x) * 4 + c;
          dst[(y * next + x) * 4 + c] =
            (src[a] + src[a + 4] + src[a + size * 4] + src[a + size * 4 + 4]) * 0.25;
        }
      }
    }
    src = dst;
    size = next;
  }
  const tex = new THREE.DataTexture(
    mipmaps[0].data,
    SIZE,
    SIZE,
    THREE.RGBAFormat,
    THREE.HalfFloatType,
  );
  tex.mipmaps = mipmaps as unknown as THREE.DataTexture['mipmaps'];
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = false;
  tex.anisotropy = sharpness;
  tex.colorSpace = THREE.NoColorSpace;
  tex.needsUpdate = true;
  return tex;
}

let sharpness = 8;
/** How many samples a fetch may take where a surface is seen at a slant; set before the first use. */
export function noiseSharpness(n: number): void {
  sharpness = n;
}

let shared: THREE.DataTexture | null = null;
function noiseTexture(): THREE.DataTexture {
  shared ??= build();
  return shared;
}

let sloped: THREE.DataTexture | null = null;
/** How steeply `fbm` and `noise` rise, per unit of `p`: (fbm along x, fbm along y, noise along x,
 * noise along y). One fetch in place of the three that a slope found by differences takes. The
 * two pairs belong to different scales: read xy at `fbm`'s p, or zw at `noise`'s. */
export function slope(p: V2, of: 'fbm' | 'noise'): THREE.Node<'vec4'> {
  if (!sloped) {
    const v = values();
    const out = new Float32Array(v.length);
    const at = (x: number, y: number, c: number) =>
      v[(((y + SIZE) % SIZE) * SIZE + ((x + SIZE) % SIZE)) * 4 + c];
    const R = 2;
    for (let y = 0; y < SIZE; y++)
      for (let x = 0; x < SIZE; x++) {
        const i = (y * SIZE + x) * 4;
        const [g, n] = [FBM_CELLS, NOISE_CELLS].map((cells) => SIZE / cells / (2 * R));
        out[i] = (at(x + R, y, 1) - at(x - R, y, 1)) * g;
        out[i + 1] = (at(x, y + R, 1) - at(x, y - R, 1)) * g;
        out[i + 2] = (at(x + R, y, 0) - at(x - R, y, 0)) * n;
        out[i + 3] = (at(x, y + R, 0) - at(x, y - R, 0)) * n;
      }
    sloped = bake(out);
  }
  return texture(sloped, p.div(of === 'fbm' ? FBM_CELLS : NOISE_CELLS));
}

/** All four channels of one fetch: (noise at 4p, fbm at p, worley at 2p, second worley at 2p). */
export function grain(p: V2): THREE.Node<'vec4'> {
  return texture(noiseTexture(), p.div(FBM_CELLS));
}

/** Gradient noise, about -1..1, one lattice cell per unit of `p`; stands in for mx_noise_float. */
export function noise(p: V2): F {
  return texture(noiseTexture(), p.div(NOISE_CELLS)).r;
}

/** Four octaves of gradient noise, base cell one unit of `p`; stands in for mx_fractal_noise_float.
 * Inside a branch only some pixels take, give `wide`, how much of `p` one pixel covers: the graphics
 * card cannot work out the mip level there by itself. */
export function fbm(p: V2, wide?: F): F {
  const t = texture(noiseTexture(), p.div(FBM_CELLS));
  return (
    wide
      ? t.level(
          wide
            .mul(SIZE / FBM_CELLS)
            .max(1)
            .log2(),
        )
      : t
  ).g;
}

/** Squared distances to the nearest two Worley points, one cell per unit of `p`; stands in
 * for mx_worley_noise_vec2. */
export function worleyNoise(p: V2): V2 {
  const t = texture(noiseTexture(), p.div(WORLEY_CELLS));
  return vec2(t.b, t.a);
}
