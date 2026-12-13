// Fixed-point helpers for the simulation. Every simulation quantity is an integer.
//
// Lengths are millimetres (1 m = 1000). A slice map is at most 500 m across, so a squared
// 3D distance is at most 3 * (5e5)^2 = 7.5e11, far below 2^53: plain JavaScript number
// arithmetic on these integers is exact and therefore identical in every engine.
// Angles are in units of 1/65536 of a turn. Trig comes from an integer table, never Math.sin.

export const MM = 1000; // one metre
export const TURN = 65536; // one full turn
export const TRIG_ONE = 1 << 14; // sin and cos are scaled by this

/** Metres (float) to millimetres. Only for constants and input at the simulation boundary. */
export function mm(metres: number): number {
  return Math.round(metres * MM);
}

/**
 * Integer square root: floor(sqrt(n)) for 0 <= n < 2^53.
 * The correction loops make the result exact even if an engine's Math.sqrt is off by an ulp.
 */
export function isqrt(n: number): number {
  if (n <= 0) return 0;
  let r = Math.floor(Math.sqrt(n));
  while (r * r > n) r--;
  while ((r + 1) * (r + 1) <= n) r++;
  return r;
}

export function clampInt(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

/** Integer division rounding toward zero, exact for safe integers. */
export function idiv(a: number, b: number): number {
  return Math.trunc(a / b);
}

// Quarter-wave sine table with 4096 entries, built by integer CORDIC-free recurrence:
// the values are generated once from a polynomial in integers so no engine's Math.sin is used.
const QUARTER = 4096;
const SIN_TABLE = buildSinTable();

function buildSinTable(): Int32Array {
  // Bhaskara-free approach: rotate a vector by a fixed small angle in exact integer steps
  // would drift; instead use the Taylor series in rational integer arithmetic (BigInt-free,
  // all intermediates below 2^53) for x in [0, pi/2] with x scaled by 2^20.
  const t = new Int32Array(QUARTER + 1);
  const PI_HALF_S = 1647099; // round(pi/2 * 2^20)
  const S = 1 << 20;
  for (let i = 0; i <= QUARTER; i++) {
    const x = Math.floor((PI_HALF_S * i) / QUARTER); // x * 2^20, exact integer
    // sin x = x - x^3/6 + x^5/120 - x^7/5040 + x^9/362880 - x^11/39916800
    let term = x;
    let sum = x;
    for (let k = 1; k <= 6; k++) {
      // term *= -x^2 / ((2k)(2k+1)), in 2^20 scale; split to keep products below 2^53
      term = -Math.trunc((Math.trunc((term * x) / S) * x) / S / (2 * k * (2 * k + 1)));
      sum += term;
    }
    t[i] = Math.round((sum * TRIG_ONE) / S);
  }
  t[QUARTER] = TRIG_ONE;
  return t;
}

/** sin of an angle in 1/65536 turns, scaled by TRIG_ONE. */
export function isin(a: number): number {
  const u = ((a % TURN) + TURN) % TURN; // 0..65535
  const q = u >> 14; // quadrant
  const r = (u & 16383) >> 2; // 0..4095 within the quadrant
  switch (q) {
    case 0:
      return SIN_TABLE[r];
    case 1:
      return SIN_TABLE[QUARTER - r];
    case 2:
      return -SIN_TABLE[r];
    default:
      return -SIN_TABLE[QUARTER - r];
  }
}

export function icos(a: number): number {
  return isin(a + TURN / 4);
}

/** atan2 in 1/65536 turns, integer only (binary search on the tangent via the table). */
export function iatan2(y: number, x: number): number {
  if (x === 0 && y === 0) return 0;
  const ax = Math.abs(x);
  const ay = Math.abs(y);
  // angle in [0, quarter] of (ax, ay): find largest a with tan(a) <= ay/ax.
  let lo = 0;
  let hi = TURN / 4;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    // sin(mid) * ax <= cos(mid) * ay  <=>  tan(mid) <= ay/ax
    if (isin(mid) * ax <= icos(mid) * ay) lo = mid;
    else hi = mid - 1;
  }
  let a = lo;
  if (x < 0) a = TURN / 2 - a;
  if (y < 0) a = TURN - a;
  return a % TURN;
}
