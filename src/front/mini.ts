// The small round map in the corner: a pale plan of the town, who holds what, and where the eye is.
import { laid } from '../sim/front/kinds';
import type * as THREE from 'three/webgpu';
import { LAND as LAND_, type Town } from '../command/town';
import { M, type Play } from './play';
import { EYES } from '../sim/front/war';

/** the first and the second army of a battle for two, on the other one's map */
const PAIR = ['#b98a1c', '#4d8a48'];
const PX = 520;
const LAND = '#dfe1da';
const PARK: Record<number, string> = { 1: '#d3d9cb', 2: '#cbd2c3' };
const WOODS: number[] = [LAND_.wood, LAND_.grove];

export interface Alert {
  x: number;
  z: number;
  until: number;
  bad: boolean;
}

export function miniMap(
  town: Town,
  places: Play['places'],
  /** metres from the middle to the edge */
  HALF: number,
  /** the woods hide people here, so they are plain to see */
  woods: boolean,
  onLook: (x: number, z: number) => void,
  onOrder: (x: number, z: number) => void,
  /** the pointer is on a place, or on none of them: -1 */
  onSpot: (i: number, x?: number, y?: number) => void,
) {
  const el = document.createElement('div');
  el.id = 'mini';
  const paper = document.createElement('canvas');
  const over = document.createElement('canvas');
  for (const c of [paper, over]) {
    c.width = c.height = PX;
    el.append(c);
  }
  const k = PX / (2 * HALF);
  const X = (x: number) => (x + HALF) * k;
  /** What never changes: the ground, the river and the roads. */
  const plan = document.createElement('canvas');
  plan.width = plan.height = PX;
  {
    const g = plan.getContext('2d')!;
    const trace = (l: readonly number[], shut: boolean) => {
      g.beginPath();
      for (let i = 0; i < l.length; i += 2) g.lineTo(X(l[i]), X(l[i + 1]));
      if (shut) g.closePath();
    };
    g.fillStyle = LAND;
    g.fillRect(0, 0, PX, PX);
    for (const r of town.file.land) {
      const c = woods && WOODS.includes(r[0]) ? '#b3c0ae' : PARK[r[0]];
      if (!c) continue;
      trace(town.line(r, 3), true);
      g.fillStyle = c;
      g.fill();
    }
    // Laid over the land, not mixed into it: reading a canvas back is slow and can fail.
    const img = new ImageData(PX, PX);
    for (let j = 0; j < PX; j++)
      for (let i = 0; i < PX; i++) {
        const y = town.ground((i + 0.5) / k - HALF, (j + 0.5) / k - HALF);
        if (y > -0.6) continue;
        // Half and half at the water's edge, so that it does not look like stairs.
        img.data.set([180, 196, 202, 255 * Math.min(1, (-0.6 - y) / 0.4)], (j * PX + i) * 4);
      }
    const water = document.createElement('canvas');
    water.width = water.height = PX;
    water.getContext('2d')!.putImageData(img, 0, 0);
    g.drawImage(water, 0, 0);
    g.lineJoin = g.lineCap = 'round';
    const roads = town.file.roads.filter((r) => r[0] < 4).sort((a, b) => b[0] - a[0]);
    for (const top of [false, true])
      for (const r of roads) {
        trace(town.line(r, 2), false);
        g.lineWidth = (r[0] < 2 ? 5 : 3) + (top ? 0 : 1.6);
        g.strokeStyle = top ? '#f6f6f2' : '#c3c5bd';
        g.stroke();
      }
  }
  let now = places;
  const base = (p: Play) => {
    now = p.places;
    const g = paper.getContext('2d')!;
    g.drawImage(plan, 0, 0);
    const { fallen } = p.war.ground;
    for (const h of town.houses) {
      const [x, y] = [X(h.x), X(h.z)];
      if (x < 0 || y < 0 || x > PX || y > PX) continue;
      g.save();
      g.translate(x, y);
      g.rotate(Math.atan2(h.s, h.c));
      g.fillStyle = fallen[h.id] ? '#c9cbc3' : h.hl > 16 ? '#7c7e78' : '#8f918a';
      g.fillRect(-h.hl * k, -h.hw * k, 2 * h.hl * k, 2 * h.hw * k);
      g.restore();
    }
  };
  const at = (e: MouseEvent) => {
    const r = el.getBoundingClientRect();
    return {
      x: ((e.clientX - r.left) / r.width) * 2 * HALF - HALF,
      z: ((e.clientY - r.top) / r.height) * 2 * HALF - HALF,
    };
  };
  let held = false;
  el.addEventListener('pointerdown', (e) => {
    const p = at(e);
    if (e.button === 2) onOrder(p.x, p.z);
    else if (e.button === 0) {
      held = true;
      el.setPointerCapture(e.pointerId);
      onLook(p.x, p.z);
    }
  });
  el.addEventListener('pointermove', (e) => {
    const p = at(e);
    if (held) return onLook(p.x, p.z);
    const i = now.findIndex((o) => Math.hypot(o.x - p.x, o.z - p.z) < o.r * 1.5);
    const r = el.getBoundingClientRect();
    onSpot(i, r.left, i < 0 ? 0 : r.top + (X(now[i].z) / PX) * r.height);
  });
  el.addEventListener('pointerleave', () => onSpot(-1));
  el.addEventListener('pointerup', () => (held = false));
  return {
    el,
    base,
    draw(p: Play, camera: THREE.PerspectiveCamera, look: THREE.Vector3, alerts: readonly Alert[]) {
      const w = p.war;
      const g = over.getContext('2d')!;
      g.clearRect(0, 0, PX, PX);
      const side = (s: number) => (s < 0 ? '#5d6466' : s === p.me ? '#2f6ea6' : '#b5432f');
      p.places.forEach((o, i) => {
        const h = w.holds[i].side;
        g.beginPath();
        g.arc(X(o.x), X(o.z), o.r * k, 0, 7);
        g.globalAlpha = h < 0 ? 0.08 : 0.26;
        g.fillStyle = side(h);
        g.fill();
        g.globalAlpha = 1;
        g.lineWidth = 2.5;
        g.strokeStyle = side(h);
        g.stroke();
      });
      /** the other one's of two, in a colour of its own */
      const his = (o: { side: 0 | 1; by: 0 | 1 }) =>
        p.two && o.side === p.me && o.by !== p.by ? PAIR[o.by] : null;
      const dot = (x: number, z: number, r: number, c: string) => {
        g.fillStyle = '#ffffffd0';
        g.fillRect(X(x / M) - r - 1, X(z / M) - r - 1, r * 2 + 2, r * 2 + 2);
        g.fillStyle = c;
        g.fillRect(X(x / M) - r, X(z / M) - r, r * 2, r * 2);
      };
      for (const b of w.buildings) {
        if (b.dead || (b.side !== p.me && !b.known)) continue;
        const big = b.kind === 'command' ? 9 : laid(b.kind) ? 1.5 : 5;
        dot(b.x, b.z, big, his(b) ?? side(b.side));
        if (b.kind === 'command') {
          g.fillStyle = '#fff';
          g.fillRect(X(b.x / M) - 3, X(b.z / M) - 3, 6, 6);
        }
      }
      for (const d of w.eyes) {
        g.beginPath();
        g.arc(X(d.x / M), X(d.z / M), d.side === p.me ? (EYES.wide / M) * k : 5, 0, 7);
        g.lineWidth = 2;
        g.strokeStyle = side(d.side);
        g.stroke();
      }
      for (const u of w.live) {
        if (u.dead || u.gone || !p.seen(u)) continue;
        dot(u.x, u.z, u.foot ? 2 : 3.4, his(u) ?? side(u.side));
      }
      const t = performance.now();
      // Where each of the two is to go.
      if (p.two && !p.two.goal.over)
        for (const by of [(1 - p.by) as 0 | 1, p.by]) {
          const o = p.two.target(by);
          const own = by === p.by;
          g.beginPath();
          g.arc(
            X(o.x / M),
            X(o.z / M),
            (o.r / M) * k + (own ? 5 + 4 * Math.sin(t / 260) : 0),
            0,
            7,
          );
          g.lineWidth = own ? 7 : 4;
          g.strokeStyle = own ? '#e0a21b' : PAIR[by];
          g.stroke();
        }
      for (const a of alerts) {
        if (a.until < t) continue;
        const f = ((a.until - t) / 900) % 1;
        g.beginPath();
        g.arc(X(a.x), X(a.z), 8 + f * 22, 0, 7);
        g.lineWidth = 3;
        g.strokeStyle = a.bad ? '#b5432f' : '#23282a';
        g.stroke();
      }
      // What the eye sees: the ground at the four corners of the screen, roughly.
      const yaw = Math.atan2(camera.position.x - look.x, camera.position.z - look.z);
      const d = camera.position.distanceTo(look);
      const wide = d * 0.27 * camera.aspect;
      const c = (r: number, f: number): [number, number] => [
        X(look.x + r * Math.cos(yaw) - f * Math.sin(yaw)),
        X(look.z - r * Math.sin(yaw) - f * Math.cos(yaw)),
      ];
      g.beginPath();
      g.moveTo(...c(-wide * 0.8, -d * 0.3));
      g.lineTo(...c(wide * 0.8, -d * 0.3));
      g.lineTo(...c(wide * 1.35, d * 0.5));
      g.lineTo(...c(-wide * 1.35, d * 0.5));
      g.closePath();
      g.lineWidth = 2.5;
      g.strokeStyle = '#23282a';
      g.stroke();
    },
  };
}
