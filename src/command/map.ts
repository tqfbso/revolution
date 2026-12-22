// The staff map: where every battle starts, and where you go back to when you need to think. It
// is drawn from the survey like a printed sheet, with the plan marked on it in grease pencil.
import type { Company, Play } from './play';
import { places } from './play';
import { NAMES } from './radio';
import { BARN, CHURCH, HALL, LAND, SHED, WATER, type Town } from './town';

const PAPER = '#e4dfd0';
const BLUE = '#23507f';
const RED = '#a3352b';
/** what the sheet shows, in metres */
const VIEW = { x: 0, z: 56, h: 1330 };

export interface Sheet {
  el: HTMLElement;
  /** redraws what is marked on it */
  mark(): void;
  show(on: boolean): void;
  readonly shown: boolean;
  at(e: MouseEvent): { x: number; z: number };
  /** our company whose symbol is under the pointer, or -1 */
  hit(e: MouseEvent): number;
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

export function map(town: Town, battle: () => Play, state: { slot: number }): Sheet {
  const el = document.createElement('div');
  el.className = 'map';
  const base = document.createElement('canvas');
  const over = document.createElement('canvas');
  el.append(base, over);
  let W = 0;
  let H = 0;
  let k = 1;
  let shown = true;
  /** pixels the sheet lies to the right, so that the order slip does not cover our left */
  let shift = 0;
  const X = (x: number) => W / 2 + shift + (x - VIEW.x) * k;
  const Z = (z: number) => H / 2 + (z - VIEW.z) * k;

  const draw = () => {
    const dpr = Math.min(2, devicePixelRatio);
    W = innerWidth;
    H = innerHeight;
    k = H / VIEW.h;
    shift = Math.max(0, 400 - (W / 2 - 480 * k));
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
        hs[j * nx + i] = town.ground(
          VIEW.x + (i * q - W / 2 - shift) / k,
          VIEW.z + (j * q - H / 2) / k,
        );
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
    for (let l = 5; l < 140; l += 5) {
      g.strokeStyle = l % 25 ? 'rgba(160,116,72,0.42)' : 'rgba(150,100,56,0.75)';
      g.lineWidth = l % 25 ? 0.7 : 1.2;
      contour(l);
    }
    // Roads: a dark casing, then the fill.
    const roads = [...f.roads].sort((a, b) => b[0] - a[0]);
    for (const pass of [0, 1])
      for (const r of roads) {
        const wide = r[0] < 2 ? 5.6 : r[0] < 4 ? 3.4 : 2;
        if (r[0] >= 4) {
          if (pass) continue;
          g.setLineDash([4, 3]);
          g.strokeStyle = '#8d8474';
          g.lineWidth = 1;
        } else {
          g.setLineDash([]);
          g.strokeStyle = pass ? (r[0] < 2 ? '#e3b98a' : '#f4f0e4') : '#6d665a';
          g.lineWidth = wide * Math.max(0.8, k * 0.9) + (pass ? 0 : 1.5);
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
    name('Velna', -170, -34, 21, '#3f6f82', -0.42, 8);
    name('BRODNA', -70, -330, 24, '#2d2a25', 0, 8);
    name('main bridge', 40, 62, 12, '#2d2a25', 0, 0.5);
    for (const [key, text, dy] of [
      ['south', 'south bank', 84],
      ['west', 'west bank', 84],
      ['old', 'old bridge', -70],
      ['square', 'town square', -74],
      ['cross', 'bridgehead', 74],
      ['junction', 'crossroads', -66],
      ['station', 'station', -80],
    ] as const) {
      const p = places.find((q) => q.key === key)!;
      name(text, p.x, p.z + dy, 14, '#2d2a25', 0, 0.5);
    }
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
    kind: Company['kind'],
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
    if (kind !== 'tank' && kind !== 'supply') {
      const [p, q] = side ? [r, r] : [w, h];
      g.moveTo(-p, -q);
      g.lineTo(p, q);
      if (kind !== 'scout') {
        g.moveTo(-p, q);
        g.lineTo(p, -q);
      }
    }
    g.stroke();
    if (kind === 'mech' || kind === 'tank') {
      g.beginPath();
      g.ellipse(0, 0, 11, 6, 0, 0, 7);
      g.stroke();
    }
    g.fillStyle = col;
    g.font = '700 12px "Helvetica Neue", Arial, sans-serif';
    g.textAlign = 'left';
    g.lineWidth = 3;
    g.strokeStyle = 'rgba(228,223,208,0.9)';
    g.strokeText(label, side ? 20 : w + 5, 4);
    g.fillText(label, side ? 20 : w + 5, 4);
    if (!side) {
      g.fillStyle = 'rgba(35,80,127,0.25)';
      g.fillRect(-w, h + 4, 2 * w, 3);
      g.fillStyle = col;
      g.fillRect(-w, h + 4, 2 * w * strong, 3);
    }
    g.restore();
  };

  const arrow = (g: CanvasRenderingContext2D, p_: Play, co: Company, seed: number) => {
    const o = co.order;
    const pts = p_.path(co).map(([x, z]): [number, number] => [X(x), Z(z)]);
    const a = pts[0];
    const b = pts.pop()!;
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
      const up = Math.PI / 2 - (co.face / 65536) * 2 * Math.PI;
      const n = [-Math.sin(up), Math.cos(up)];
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

  interface Piece {
    x: number;
    y: number;
    side: number;
    kind: Company['kind'];
    label: string;
    on: boolean;
    strong: number;
    slot: number;
  }
  const pieces: Piece[] = [];
  const theirs = (x: number, z: number, kind: Company['kind']) =>
    pieces.push({ x: X(x), y: Z(z), side: 1, kind, label: '', on: false, strong: 1, slot: -1 });

  const self: Sheet = {
    el,
    hit(e) {
      const on = pieces.filter(
        (q) => q.slot >= 0 && Math.abs(q.x - e.clientX) < 22 && Math.abs(q.y - e.clientY) < 18,
      );
      return on.length ? on[on.length - 1].slot : -1;
    },
    sheet: over,
    get shown() {
      return shown;
    },
    at(e) {
      return { x: VIEW.x + (e.clientX - W / 2 - shift) / k, z: VIEW.z + (e.clientY - H / 2) / k };
    },
    show(on) {
      shown = on;
      el.classList.toggle('off', !on);
      if (on) self.mark();
    },
    mark() {
      const p = battle();
      const b = p.battle;
      const g = over.getContext('2d')!;
      const dpr = over.width / W;
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      g.clearRect(0, 0, W, H);
      g.lineCap = g.lineJoin = 'round';
      // The places, ringed in the colour of whoever has them.
      places.forEach((q, n) => {
        const side = p.game.holds[n].side;
        const main = q.key === 'square' || q.key === 'cross';
        g.strokeStyle = side ? 'rgba(170,45,35,0.85)' : 'rgba(28,66,120,0.9)';
        g.fillStyle = side ? 'rgba(170,45,35,0.07)' : 'rgba(28,66,120,0.12)';
        g.lineWidth = main ? 3.6 : 2.2;
        const ring: [number, number][] = [];
        for (let i = 0; i <= 26; i++) {
          const a = (i / 25) * 6.283;
          ring.push([X(q.x) + Math.cos(a) * q.r * k, Z(q.z) + Math.sin(a) * q.r * 0.86 * k]);
        }
        pencil(g, ring, 3 + n);
        g.fill();
      });
      const mine = p.mine();
      mine.forEach((co, i) => {
        if (p.ready(co) && co.order.task !== 'hold') arrow(g, p, co, i * 5 + 1);
      });
      pieces.length = 0;
      // Theirs: a company where men of it have been seen, or before the start where the scouts
      // think there is one.
      for (const co of b.companies) {
        if (!co.side || co.kind === 'supply' || co.gone || co.spent) continue;
        if (!b.live) {
          if (co.kind === 'tank' || co.slot === 4) continue;
          const m = p.middle(co.id);
          theirs(m.x, m.z, 'foot');
          continue;
        }
        let [x, z, n] = [0, 0, 0];
        for (const m of [...b.men, ...b.cars])
          if (m.co === co.id && b.alive(m) && p.since(m.seen) < 40)
            [x, z, n] = [x + m.x / 1000, z + m.z / 1000, n + 1];
        if (n) theirs(x / n, z / n, co.kind);
      }
      // Our lorries on the road.
      for (const v of p.game.convoys) {
        const co = b.companies[v.co];
        if (co.side || co.gone) continue;
        const m = p.middle(v.co);
        if (!m.n) continue;
        g.fillStyle = BLUE;
        g.strokeStyle = '#f4f0e4';
        g.lineWidth = 1.5;
        g.fillRect(X(m.x) - 7, Z(m.z) - 4, 14, 8);
        g.strokeRect(X(m.x) - 7, Z(m.z) - 4, 14, 8);
      }
      for (let i = mine.length - 1; i >= 0; i--) {
        const co = mine[i];
        if (!p.ready(co)) continue;
        const m = p.middle(co.id);
        const who = NAMES[p.who(co.id)];
        if (m.n)
          pieces.push({
            x: X(m.x),
            y: Z(m.z),
            side: 0,
            kind: co.kind,
            label: who,
            on: state.slot === i,
            strong: p.strength(co),
            slot: i,
          });
      }
      // Companies that stand together are put side by side, so that each can be read and clicked.
      for (let r = 0; r < 12; r++)
        for (let i = 0; i < pieces.length; i++)
          for (let j = 0; j < i; j++) {
            const [a, c] = [pieces[i], pieces[j]];
            const [dx, dy] = [a.x - c.x, a.y - c.y];
            const [ox, oy] = [44 - Math.abs(dx), 38 - Math.abs(dy)];
            if (ox <= 0 || oy <= 0) continue;
            const s = (dy < 0 ? -oy : oy) / 2;
            a.y += s;
            c.y -= s;
          }
      for (const m of pieces) symbol(g, m.x, m.y, m.side, m.kind, m.label, m.on, m.strong);
    },
  };
  addEventListener('resize', draw);
  draw();
  return self;
}
