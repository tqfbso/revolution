// The staff map: where every battle starts, and where you go back to when you need to think. It
// is drawn from the survey like a printed sheet, with the plan marked on it in grease pencil.
import type { Battle, Company, Order, Task } from './battle';
import { HEAD, SOUTH, SQUARE } from './battle';
import { BARN, CHURCH, HALL, LAND, SHED, WATER, type Town } from './town';
import { NAMES } from './radio';

const PAPER = '#e4dfd0';
const BLUE = '#23507f';
const RED = '#a3352b';
/** what the sheet shows, in metres */
const VIEW = { x: 0, z: -34, h: 690 };

export interface Sheet {
  el: HTMLElement;
  /** redraws what is marked on it */
  mark(): void;
  show(on: boolean): void;
  readonly shown: boolean;
  at(e: MouseEvent): { x: number; z: number };
  sheet: HTMLCanvasElement;
}

function pencil(g: CanvasRenderingContext2D, pts: [number, number][], seed: number) {
  // A hand does not draw a straight line.
  g.beginPath();
  let first = true;
  for (let i = 0; i + 1 < pts.length; i++) {
    const [ax, ay] = pts[i];
    const [bx, by] = pts[i + 1];
    const n = Math.max(2, Math.ceil(Math.hypot(bx - ax, by - ay) / 14));
    for (let k = first ? 0 : 1; k <= n; k++) {
      const t = k / n;
      const w = Math.sin(seed + i * 3 + k * 1.7) * 1.1 + Math.sin(seed * 2 + k * 0.6) * 1.2;
      const x = ax + (bx - ax) * t + w * 0.7;
      const y = ay + (by - ay) * t + w;
      if (first) g.moveTo(x, y);
      else g.lineTo(x, y);
      first = false;
    }
  }
  g.stroke();
}

export function map(town: Town, battle: () => Battle, state: { pick: Company | null }): Sheet {
  const el = document.createElement('div');
  el.className = 'map';
  const base = document.createElement('canvas');
  const over = document.createElement('canvas');
  el.append(base, over);
  let W = 0;
  let H = 0;
  let k = 1;
  let shown = true;
  const X = (x: number) => W / 2 + (x - VIEW.x) * k;
  const Z = (z: number) => H / 2 + (z - VIEW.z) * k;

  const draw = () => {
    const dpr = Math.min(2, devicePixelRatio);
    W = innerWidth;
    H = innerHeight;
    k = H / VIEW.h;
    for (const c of [base, over]) {
      c.width = W * dpr;
      c.height = H * dpr;
    }
    const g = base.getContext('2d')!;
    g.scale(dpr, dpr);
    g.fillStyle = PAPER;
    g.fillRect(0, 0, W, H);
    g.lineJoin = g.lineCap = 'round';
    const trace = (p: number[], shut: boolean) => {
      g.beginPath();
      for (let i = 0; i < p.length; i += 2)
        if (i) g.lineTo(X(p[i]), Z(p[i + 1]));
        else g.moveTo(X(p[i]), Z(p[i + 1]));
      if (shut) g.closePath();
    };
    const f = town.file;
    for (const r of f.land) {
      const c = (
        {
          [LAND.wood]: '#c3ceab',
          [LAND.grove]: '#ccd4b5',
          [LAND.works]: '#d5cec0',
          [LAND.meadow]: '#dfdfc8',
          [LAND.yard]: '#dfd9c9',
          [LAND.park]: '#d3d8bd',
        } as Record<number, string>
      )[r[0]];
      if (!c) continue;
      trace(town.line(r, 3), true);
      g.fillStyle = c;
      g.fill();
    }
    // Water and contours straight from the ground heights.
    const q = 3;
    const nx = Math.ceil(W / q) + 1;
    const nz = Math.ceil(H / q) + 1;
    const hs = new Float32Array(nx * nz);
    for (let j = 0; j < nz; j++)
      for (let i = 0; i < nx; i++)
        hs[j * nx + i] = town.ground(VIEW.x + (i * q - W / 2) / k, VIEW.z + (j * q - H / 2) / k);
    g.fillStyle = '#a9c2cc';
    for (let j = 0; j < nz - 1; j++)
      for (let i = 0; i < nx - 1; i++)
        if (hs[j * nx + i] < WATER) g.fillRect(i * q - 0.5, j * q - 0.5, q + 1, q + 1);
    const contour = (level: number) => {
      g.beginPath();
      for (let j = 0; j < nz - 1; j++)
        for (let i = 0; i < nx - 1; i++) {
          const a = hs[j * nx + i] - level;
          const b = hs[j * nx + i + 1] - level;
          const c = hs[(j + 1) * nx + i + 1] - level;
          const d = hs[(j + 1) * nx + i] - level;
          const p: number[] = [];
          if (a > 0 !== b > 0) p.push((i + a / (a - b)) * q, j * q);
          if (b > 0 !== c > 0) p.push((i + 1) * q, (j + b / (b - c)) * q);
          if (c > 0 !== d > 0) p.push((i + d / (d - c)) * q, (j + 1) * q);
          if (d > 0 !== a > 0) p.push(i * q, (j + a / (a - d)) * q);
          for (let n = 0; n + 3 < p.length; n += 4) {
            g.moveTo(p[n], p[n + 1]);
            g.lineTo(p[n + 2], p[n + 3]);
          }
        }
      g.stroke();
    };
    g.strokeStyle = '#5b8494';
    g.lineWidth = 1.1;
    contour(WATER);
    for (let l = 2; l < 140; l += 2) {
      g.strokeStyle = l % 10 ? 'rgba(160,116,72,0.42)' : 'rgba(150,100,56,0.75)';
      g.lineWidth = l % 10 ? 0.7 : 1.2;
      contour(l);
    }
    // Roads: a dark casing, then the fill.
    const roads = [...f.roads].sort((a, b) => b[0] - a[0]);
    for (const pass of [0, 1])
      for (const r of roads) {
        const wide = r[0] < 2 ? 7.5 : r[0] < 4 ? 5 : 2;
        if (r[0] >= 4) {
          if (pass) continue;
          g.setLineDash([4, 3]);
          g.strokeStyle = '#8d8474';
          g.lineWidth = 1;
        } else {
          g.setLineDash([]);
          g.strokeStyle = pass ? (r[0] < 2 ? '#e3b98a' : '#f4f0e4') : '#6d665a';
          g.lineWidth = wide * Math.max(1, k * 0.8) + (pass ? 0 : 1.7);
        }
        trace(town.line(r, 2), false);
        g.stroke();
      }
    g.setLineDash([]);
    for (const b of town.bridges) {
      g.save();
      g.translate(X(b.x), Z(b.z));
      g.rotate(Math.atan2(b.s, b.c));
      g.strokeStyle = '#3f3a33';
      g.lineWidth = 2;
      for (const s of [-1, 1]) {
        g.beginPath();
        g.moveTo(-b.hl * k - 4, s * (b.hw * k + 2) + s * 4);
        g.lineTo(-b.hl * k, s * (b.hw * k + 1));
        g.lineTo(b.hl * k, s * (b.hw * k + 1));
        g.lineTo(b.hl * k + 4, s * (b.hw * k + 2) + s * 4);
        g.stroke();
      }
      g.restore();
    }
    for (const h of town.houses) {
      const x = X(h.x);
      const y = Z(h.z);
      if (x < -60 || y < -60 || x > W + 60 || y > H + 60) continue;
      g.save();
      g.translate(x, y);
      g.rotate(Math.atan2(h.s, h.c));
      g.fillStyle =
        h.style === SHED
          ? '#a69c8c'
          : h.style === HALL || h.style === BARN
            ? '#857b6d'
            : h.style === CHURCH
              ? '#2b2722'
              : '#5f564b';
      g.fillRect(-h.hl * k, -h.hw * k, 2 * h.hl * k, 2 * h.hw * k);
      g.restore();
    }
    // The grid, its numbers and the names of things.
    g.strokeStyle = 'rgba(40,60,80,0.3)';
    g.fillStyle = 'rgba(40,60,80,0.75)';
    g.lineWidth = 0.7;
    g.font = '600 11px ui-sans-serif, "Helvetica Neue", Arial, sans-serif';
    for (let m = -1500; m <= 1500; m += 100) {
      const x = X(m);
      const y = Z(m);
      g.beginPath();
      if (x > 0 && x < W) {
        g.moveTo(x, 0);
        g.lineTo(x, H);
        g.fillText(String(42 + m / 100).padStart(2, '0'), x + 3, 12);
      }
      if (y > 0 && y < H) {
        g.moveTo(0, y);
        g.lineTo(W, y);
        g.fillText(String(71 - m / 100).padStart(2, '0'), 4, y - 3);
      }
      g.stroke();
    }
    const name = (
      t: string,
      x: number,
      z: number,
      size: number,
      col: string,
      turn = 0,
      gap = 2,
    ) => {
      g.save();
      g.translate(X(x), Z(z));
      g.rotate(turn);
      g.font = `italic ${size}px "Iowan Old Style", Palatino, Georgia, serif`;
      g.letterSpacing = `${gap}px`;
      g.textAlign = 'center';
      g.lineWidth = 3.5;
      g.strokeStyle = 'rgba(228,223,208,0.8)';
      g.strokeText(t, 0, 0);
      g.fillStyle = col;
      g.fillText(t, 0, 0);
      g.restore();
    };
    name('Velna', -120, 0, 24, '#3f6f82', -0.42, 9);
    name('BRODNA', SQUARE.x - 6, SQUARE.z - 62, 25, '#2d2a25', 0, 8);
    name('town square', SQUARE.x, SQUARE.z - 6, 12, '#2d2a25', 0, 0.5);
    name('main bridge', 66, 40, 13, '#2d2a25', 0, 0.5);
    name('old bridge', -330, -168, 13, '#2d2a25', 0, 0.5);
    // Folds and wear.
    for (const x of [W / 4, W / 2, (3 * W) / 4]) {
      const s = g.createLinearGradient(x - 14, 0, x + 14, 0);
      s.addColorStop(0, 'rgba(90,70,40,0)');
      s.addColorStop(0.48, 'rgba(90,70,40,0.10)');
      s.addColorStop(0.52, 'rgba(255,250,235,0.35)');
      s.addColorStop(1, 'rgba(255,250,235,0)');
      g.fillStyle = s;
      g.fillRect(x - 14, 0, 28, H);
    }
    const v = g.createRadialGradient(W / 2, H / 2, H * 0.4, W / 2, H / 2, W * 0.75);
    v.addColorStop(0, 'rgba(90,70,40,0)');
    v.addColorStop(1, 'rgba(90,70,40,0.22)');
    g.fillStyle = v;
    g.fillRect(0, 0, W, H);
    self.mark();
  };

  const symbol = (
    g: CanvasRenderingContext2D,
    x: number,
    y: number,
    side: number,
    kind: 'inf' | 'mech' | 'tank' | 'mortar',
    label: string,
    on: boolean,
    strong = 1,
  ) => {
    const w = 19;
    const h = 13;
    const col = side ? RED : BLUE;
    g.save();
    g.translate(x, y);
    if (side) g.rotate(Math.PI / 4);
    const [a, b] = side ? [13, 13] : [w, h];
    g.fillStyle = on ? '#fffbe9' : 'rgba(244,240,228,0.94)';
    g.strokeStyle = col;
    g.lineWidth = on ? 3.4 : 2.2;
    g.fillRect(-a, -b, 2 * a, 2 * b);
    g.strokeRect(-a, -b, 2 * a, 2 * b);
    if (side) g.rotate(-Math.PI / 4);
    g.lineWidth = 1.8;
    g.beginPath();
    const r = side ? 9 : 1;
    if (kind === 'inf' || kind === 'mech') {
      const [p, q] = side ? [r, r] : [w, h];
      g.moveTo(-p, -q);
      g.lineTo(p, q);
      g.moveTo(-p, q);
      g.lineTo(p, -q);
    }
    g.stroke();
    if (kind !== 'inf') {
      g.beginPath();
      g.ellipse(0, 0, 11, 6, 0, 0, 7);
      g.stroke();
    }
    g.fillStyle = col;
    g.font = '700 12px "Helvetica Neue", Arial, sans-serif';
    g.textAlign = 'left';
    g.fillText(label, side ? 20 : w + 5, 4);
    if (!side) {
      g.fillStyle = 'rgba(35,80,127,0.25)';
      g.fillRect(-w, h + 4, 2 * w, 3);
      g.fillStyle = col;
      g.fillRect(-w, h + 4, 2 * w * strong, 3);
    }
    g.restore();
  };

  const middle = (co: Company): [number, number] => {
    const b = battle();
    let x = 0;
    let z = 0;
    let n = 0;
    for (const m of b.men)
      if (m.squad.company === co && !m.down) [x, z, n] = [x + m.x, z + m.z, n + 1];
    if (!n)
      for (const c of b.cars)
        if (c.company === co && !c.dead && c.kind !== 'lorry')
          [x, z, n] = [x + c.x, z + c.z, n + 1];
    return n ? [x / n, z / n] : [0, 0];
  };

  const arrow = (g: CanvasRenderingContext2D, from: [number, number], o: Order, seed: number) => {
    const a: [number, number] = [X(from[0]), Z(from[1])];
    const b: [number, number] = [X(o.x), Z(o.z)];
    const pts: [number, number][] = [a];
    // Over the bridge, not through the river.
    if (from[1] > 20 && o.z < -20) {
      const west =
        Math.hypot(from[0] + 287, from[1] + 100) + Math.hypot(o.x + 287, o.z + 220) <
        Math.hypot(from[0] - SOUTH.x, from[1] - SOUTH.z) +
          Math.hypot(o.x - HEAD.x, o.z - HEAD.z) +
          60;
      if (west) pts.push([X(-274), Z(-96)], [X(-300), Z(-224)]);
      else pts.push([X(SOUTH.x), Z(SOUTH.z)], [X(HEAD.x), Z(HEAD.z)]);
    }
    pts.push(b);
    g.strokeStyle = g.fillStyle = 'rgba(28,66,120,0.86)';
    g.lineWidth = o.task === 'support' ? 3 : 4.4;
    g.setLineDash(o.task === 'support' ? [9, 7] : []);
    const p = pts[pts.length - 2];
    const an = Math.atan2(b[1] - p[1], b[0] - p[0]);
    if (Math.hypot(b[0] - a[0], b[1] - a[1]) > 24) pencil(g, pts, seed);
    g.setLineDash([]);
    if (o.task === 'attack') {
      for (const s of [-1, 1])
        pencil(
          g,
          [b, [b[0] - Math.cos(an + s * 0.5) * 20, b[1] - Math.sin(an + s * 0.5) * 20]],
          seed + s,
        );
    } else if (o.task === 'support') {
      const n = [-Math.sin(an), Math.cos(an)];
      const up = Math.atan2(Z(SQUARE.z) - b[1], X(SQUARE.x) - b[0]);
      n[0] = -Math.sin(up);
      n[1] = Math.cos(up);
      pencil(
        g,
        [
          [b[0] - n[0] * 26, b[1] - n[1] * 26],
          [b[0] + n[0] * 26, b[1] + n[1] * 26],
        ],
        seed,
      );
      for (const s of [-1, 1]) {
        const e: [number, number] = [b[0] + n[0] * 22 * s, b[1] + n[1] * 22 * s];
        const t: [number, number] = [e[0] + Math.cos(up) * 26, e[1] + Math.sin(up) * 26];
        pencil(g, [e, t], seed + 4);
        for (const d of [-1, 1])
          pencil(
            g,
            [t, [t[0] - Math.cos(up + d * 0.5) * 9, t[1] - Math.sin(up + d * 0.5) * 9]],
            seed,
          );
      }
    }
  };

  const self: Sheet = {
    el,
    sheet: over,
    get shown() {
      return shown;
    },
    at(e) {
      return { x: VIEW.x + (e.clientX - W / 2) / k, z: VIEW.z + (e.clientY - H / 2) / k };
    },
    show(on) {
      shown = on;
      el.classList.toggle('off', !on);
      if (on) self.mark();
    },
    mark() {
      const b = battle();
      const g = over.getContext('2d')!;
      const dpr = over.width / W;
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      g.clearRect(0, 0, W, H);
      g.lineCap = g.lineJoin = 'round';
      // The objective, ringed in red pencil.
      g.strokeStyle = 'rgba(170,45,35,0.85)';
      g.lineWidth = 3;
      const ring: [number, number][] = [];
      for (let i = 0; i <= 26; i++) {
        const a = (i / 25) * 6.283;
        ring.push([X(SQUARE.x) + Math.cos(a) * 60 * k, Z(SQUARE.z) + Math.sin(a) * 48 * k]);
      }
      pencil(g, ring, 3);
      (['A', 'B', 'C'] as Company[]).forEach((co, i) => {
        const o = b.orders.get(co);
        if (o && o.task !== 'hold') arrow(g, middle(co), o, i * 5 + 1);
      });
      // Theirs: what is known, or before the start, what the scouts think.
      const before = b.now < 0.02;
      for (const q of b.squads) {
        if (q.side !== 1 || q.broken) continue;
        const up = q.men.filter((m) => !m.down);
        if (!up.length) continue;
        if (!before && !up.some((m) => b.now - m.seen < 25)) continue;
        if (before && q.id % 2) continue;
        symbol(g, X(up[0].x), Z(up[0].z), 1, 'inf', before ? '?' : '', false);
      }
      for (const c of b.cars)
        if (c.side === 1 && !c.dead && b.now - c.seen < 20)
          symbol(g, X(c.x), Z(c.z), 1, 'tank', '', false);
      for (const co of ['C', 'B', 'A'] as Company[]) {
        const [x, z] = middle(co);
        const s = strength(b, co);
        if (s > 0)
          symbol(g, X(x), Z(z), 0, co === 'C' ? 'tank' : 'mech', NAMES[co], state.pick === co, s);
      }
    },
  };
  addEventListener('resize', draw);
  draw();
  return self;
}

export function strength(b: Battle, co: Company): number {
  const men = b.men.filter((m) => m.squad.company === co);
  const cars = b.cars.filter((c) => c.company === co && c.kind !== 'lorry');
  const total = men.length + cars.length * 6;
  const left = men.filter((m) => !m.down).length + cars.filter((c) => !c.dead).length * 6;
  return total ? left / total : 0;
}
export const TASKS: [Task, string][] = [
  ['attack', 'Attack'],
  ['support', 'Cover from'],
  ['hold', 'Hold here'],
  ['back', 'Fall back to'],
];
