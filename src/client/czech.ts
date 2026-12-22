// The houses of the Heartland map: a Central European town as it stands. Every building of
// the survey is drawn at its own length, width and turn, so what is made here is a list of
// parts in the building's own frame: its middle at (0, 0), its long side along x. The
// structure view (structures.ts) turns the finished mesh and puts it in its place.
import { fromFx } from '../sim/fixed';
import { FLOOR_HEIGHT } from '../sim/map';
import {
  HS_BARN,
  HS_CHURCH,
  HS_CIVIC,
  HS_FLATS,
  HS_GARAGES,
  HS_HALL,
  HS_TOWN,
} from '../sim/heartland';
import type { Part, Ruin } from './structures';
import {
  SURF_BRICK,
  SURF_FELT,
  SURF_PANEL,
  SURF_PLASTER,
  SURF_RUBBLE,
  SURF_SACK,
  SURF_SHEET,
  SURF_TILE,
} from './surfaces';

const FLOOR = fromFx(FLOOR_HEIGHT) * 1.7;
const GLASS = 0x1b2126;
const SOOT = 0x0d0c0b;
const SACK = 0x9c8c69;

/** Lime plaster in the colours of a Bohemian street. */
const PLASTER = [
  0xaaa189, 0xa89873, 0xb0ab9f, 0xa08a5f, 0x99a086, 0xa88a74, 0x9a9890, 0x8f9695, 0xb1a47d,
  0x9d927c,
];
const TOWN_PLASTER = [
  0xb39d68, 0xa9847a, 0x9aa587, 0xb4ab94, 0xa27a5c, 0x8d9aa0, 0xb5a585, 0xa89890, 0x9c8a55,
];
const ROOF_TILE = [
  0x6b4839, 0x634034, 0x74503f, 0x5c4338, 0x7b5945, 0x54463e, 0x4a4a4b, 0x6d5345, 0x5a3f36,
];
const PANEL_TINTS = [0xa7a498, 0xaaa184, 0x9da396, 0xa79a90];
const ACCENTS = [0xa8794a, 0x7e8f66, 0x77899a, 0xa3664d, 0xb09a5a];
const SHEETS = [0x8c8f8e, 0x7c868c, 0x959282, 0x6f7a74, 0x8a7f72];
const DOORS = [0x4d3a2a, 0x3f4a3c, 0x5a4634, 0x6a6a66, 0x3a424a];

export function chance(seed: number, k: number): number {
  let h = Math.imul(seed + 11, 0x27d4eb2d) ^ Math.imul(k + 7, 0x165667b1);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h ^= h >>> 13;
  return (h >>> 0) / 4294967296;
}

export interface House {
  id: number;
  /** Length along x and width along z. */
  l: number;
  w: number;
  base: number;
  floors: number;
  style: number;
  /** Bit 1: the end at -x adjoins a neighbour; bit 2: the end at +x. */
  ends: number;
}

/** The plaster (or brick, or sheet) a building is made of: a ruin of it is made of the same. */
export function wallOf(h: House): { color: number; surf: number } {
  const pick = (list: readonly number[], k: number) =>
    list[Math.floor(chance(h.id, k) * list.length)];
  switch (h.style) {
    case HS_TOWN:
    case HS_CIVIC:
      return { color: pick(TOWN_PLASTER, 1), surf: SURF_PLASTER };
    case HS_FLATS:
      return { color: pick(PANEL_TINTS, 1), surf: SURF_PANEL };
    case HS_HALL:
      return chance(h.id, 2) < 0.55
        ? { color: pick(SHEETS, 1), surf: SURF_SHEET }
        : { color: 0x99958a, surf: SURF_PANEL };
    case HS_BARN:
      return chance(h.id, 2) < 0.4
        ? { color: 0x7d5140, surf: SURF_BRICK }
        : { color: pick(PLASTER, 1), surf: SURF_PLASTER };
    case HS_CHURCH:
      return { color: 0xb3a988, surf: SURF_PLASTER };
    case HS_GARAGES:
      return { color: 0x8f8b80, surf: SURF_PLASTER };
    default:
      return chance(h.id, 2) < 0.07
        ? { color: 0x855a46, surf: SURF_BRICK }
        : { color: pick(PLASTER, 1), surf: SURF_PLASTER };
  }
}

const steepOf = (h: House): boolean => {
  if (h.style === HS_FLATS || h.style === HS_GARAGES) return false;
  if (h.style === HS_HALL) return false;
  if (h.style === HS_CIVIC) return h.w < 11 && chance(h.id, 3) < 0.75;
  return h.w < 15;
};

/** Height of the roof over the eaves. */
export function riseOf(h: House): number {
  if (steepOf(h)) {
    const pitch = h.style === HS_CHURCH ? 0.62 : 0.4 + 0.1 * chance(h.id, 4);
    return Math.min(h.style === HS_CHURCH ? 7 : 4.6, h.w * pitch);
  }
  if (h.style === HS_HALL) return Math.min(1.6, h.w * 0.07) + 0.2;
  return 0.35;
}

/** A gabled roof: two slopes of tiles (or sheet) and the wall under them at each end. */
function gable(
  parts: Part[],
  x0: number,
  x1: number,
  w: number,
  y: number,
  rise: number,
  roof: number,
  surf: number,
  wall: { color: number; surf: number },
  shade: number,
  over: [number, number],
): void {
  const l = x1 - x0;
  const cx = (x0 + x1) / 2;
  const half = w / 2;
  const slope = Math.atan2(rise, half);
  const eave = 0.32;
  const len = Math.hypot(half, rise) + eave;
  parts.push({
    size: [l - 0.06, rise - 0.05, w - 0.05],
    at: [cx, y, 0],
    hip: 0,
    ridge: 'x',
    color: wall.color,
    surf: wall.surf,
    shade,
  });
  for (const side of [-1, 1]) {
    // The middle of the slope, from past the eave up to the ridge.
    const mid = (len / 2 - eave) as number;
    const along = mid * Math.cos(slope);
    const up = mid * Math.sin(slope);
    parts.push({
      size: [l + over[0] + over[1], 0.12, len],
      at: [cx + (over[1] - over[0]) / 2, y + up + 0.05, side * (half - along)],
      rot: [side * slope, 0, 0],
      color: roof,
      surf,
      shade,
    });
  }
}

/** Sandbags along the foot of the walls: a house made into a strongpoint. */
function sandbags(parts: Part[], h: House): void {
  for (const side of [-1, 1]) {
    parts.push({
      size: [h.l + 0.6, 0.5, 0.36],
      at: [0, h.base + 0.25, side * (h.w / 2 + 0.18)],
      color: SACK,
      surf: SURF_SACK,
      shade: 0.92,
    });
    parts.push({
      size: [0.36, 0.5, h.w + 0.6],
      at: [side * (h.l / 2 + 0.18), h.base + 0.25, 0],
      color: SACK,
      surf: SURF_SACK,
      shade: 0.88,
    });
    parts.push({
      size: [h.l * 0.4, 0.4, 0.3],
      at: [side * h.l * 0.22, h.base + 0.66, side * (h.w / 2 + 0.16)],
      color: SACK,
      surf: SURF_SACK,
    });
  }
}

/** Holes knocked in the walls, one bit a face (north, east, south, west in its own frame). */
function breaches(parts: Part[], h: House, holes: number, color: number): void {
  for (let f = 0; f < 4; f++) {
    if ((holes & (1 << f)) === 0) continue;
    const alongX = f === 0 || f === 2;
    const side = f === 1 || f === 2 ? 1 : -1;
    const len = alongX ? h.l : h.w;
    const out = (alongX ? h.w : h.l) / 2;
    const gap = Math.min(len * 0.5, 2.6);
    const t = (chance(h.id, 880 + f) - 0.5) * (len - gap) * 0.5;
    for (let k = 0; k < 3; k++) {
      const gw = gap * (1 - k * 0.28);
      const gy = Math.min(h.floors * FLOOR * 0.8, FLOOR * 1.5) * (0.45 + k * 0.28);
      parts.push({
        size: alongX ? [gw, gy, 0.2] : [0.2, gy, gw],
        at: alongX ? [t, h.base + gy / 2, side * out] : [side * out, h.base + gy / 2, t],
        color: SOOT,
      });
    }
    for (let k = 0; k < 7; k++) {
      const s = 0.25 + chance(h.id, 890 + f * 9 + k) * 0.5;
      const o = out + 0.2 + chance(h.id, 930 + f * 9 + k) * 1.1;
      const a = t + (chance(h.id, 960 + f * 9 + k) - 0.5) * gap * 1.4;
      parts.push({
        size: [s, s * 0.5, s * 0.8],
        at: alongX ? [a, h.base + s * 0.2, side * o] : [side * o, h.base + s * 0.2, a],
        rot: [chance(h.id, 990 + k) - 0.5, chance(h.id, 995 + k) * 3, 0.2],
        color,
        shade: 0.55,
        surf: SURF_RUBBLE,
      });
    }
  }
}

/** A house as it stands, whole or shot up but with nothing fallen in yet. */
export function houseParts(h: House, damaged: boolean, holes: number, fort: boolean): Part[] {
  const parts: Part[] = [];
  const { id, l, w, base, floors, style, ends } = h;
  const wall = wallOf(h);
  const r = (k: number) => chance(id, k);
  const wear = (damaged ? 0.66 : 0.95) + 0.1 * r(5);
  const top = base + floors * FLOOR;
  const steep = steepOf(h);
  const rise = riseOf(h);
  // The walls go well into the ground: the town lies on slopes.
  parts.push({ size: [l + 0.1, 4.5, w + 0.1], at: [0, base - 1.95, 0], color: 0x6d685d });
  parts.push({
    size: [l, floors * FLOOR, w],
    at: [0, base + (floors * FLOOR) / 2, 0],
    color: wall.color,
    surf: wall.surf,
    shade: wear,
  });
  const pane = (
    side: number,
    x: number,
    y: number,
    pw: number,
    ph: number,
    k: number,
    end = false,
  ): void => {
    const out = damaged && r(2000 + k) < 0.55;
    parts.push({
      size: end ? [0.05, ph, pw] : [pw, ph, 0.05],
      at: end ? [side * (l / 2 + 0.02), y, x] : [x, y, side * (w / 2 + 0.02)],
      color: out ? SOOT : GLASS,
      gloss: out ? 0 : 1,
    });
    if (out && r(2300 + k) < 0.6) {
      // Soot up the wall over a window that burnt out.
      parts.push({
        size: end ? [0.05, 0.7, pw * 0.9] : [pw * 0.9, 0.7, 0.05],
        at: end
          ? [side * (l / 2 + 0.01), y + ph * 0.5 + 0.3, x]
          : [x, y + ph * 0.5 + 0.3, side * (w / 2 + 0.01)],
        color: 0x2a2724,
      });
    }
  };
  const rowOf = (len: number, every: number) => Math.max(1, Math.round((len - 0.5) / every));

  if (style === HS_FLATS) {
    const accent = ACCENTS[Math.floor(r(6) * ACCENTS.length)];
    const n = rowOf(l, 1.6);
    const at = (i: number) => ((i + 0.5) / n - 0.5) * (l - 0.4);
    const stairs = Math.max(4, Math.round(8 + 4 * r(7)));
    for (let i = 0; i < n; i++) {
      const isStair = i % stairs === stairs >> 1;
      if (isStair) {
        for (const side of [-1, 1])
          parts.push({
            size: [1.3, floors * FLOOR, 0.06],
            at: [at(i), base + (floors * FLOOR) / 2, side * (w / 2 + 0.01)],
            color: accent,
            shade: wear,
            surf: SURF_PLASTER,
          });
        parts.push({
          size: [1.0, 1.0, 0.05],
          at: [at(i), base + 0.5, w / 2 + 0.06],
          color: GLASS,
          gloss: 1,
        });
        parts.push({
          size: [1.7, 0.12, 0.9],
          at: [at(i), base + 1.2, w / 2 + 0.45],
          color: 0x77756e,
        });
      }
      for (let f = 0; f < floors; f++) {
        const y = base + f * FLOOR + FLOOR * 0.56;
        pane(-1, at(i), y, 0.66, 0.66, i * 20 + f);
        if (!(isStair && f === 0)) pane(1, at(i), y, 0.66, 0.66, i * 20 + f + 900);
      }
    }
    // Balconies up the sunny side, a stack to every other bay.
    for (let i = 1; i < n; i += 3) {
      if (i % stairs === stairs >> 1) continue;
      for (let f = 1; f < floors; f++) {
        parts.push({
          size: [1.4, 0.55, 0.62],
          at: [at(i), base + f * FLOOR + 0.2, -(w / 2 + 0.31)],
          color: f % 2 === 0 ? accent : wall.color,
          shade: wear * 0.92,
          surf: SURF_PLASTER,
        });
      }
    }
    parts.push({
      size: [l + 0.1, 0.35, w + 0.1],
      at: [0, top + 0.17, 0],
      color: 0x8b877c,
      shade: wear,
    });
    parts.push({
      size: [l - 0.5, 0.1, w - 0.5],
      at: [0, top + 0.33, 0],
      color: 0x4c4b48,
      surf: SURF_FELT,
    });
    for (let i = 0; i < Math.max(1, l / 14); i++)
      parts.push({
        size: [2.4, 1.3, 2.4],
        at: [((i + 0.5) / Math.max(1, Math.floor(l / 14) + 1) - 0.4) * l * 0.8, top + 0.9, 0],
        color: wall.color,
        shade: wear * 0.9,
        surf: SURF_PLASTER,
      });
  } else if (style === HS_HALL) {
    const metal = wall.surf === SURF_SHEET;
    // A band of windows under the eaves, gates along one side, a low roof with roof lights.
    const y = top - 0.55;
    for (const side of [-1, 1])
      parts.push({
        size: [l - 1.2, 0.5, 0.05],
        at: [0, y, side * (w / 2 + 0.02)],
        color: 0x39424a,
        gloss: 0.7,
      });
    const gates = Math.max(1, Math.min(6, Math.floor(l / 7)));
    for (let i = 0; i < gates; i++) {
      const gh = Math.min(1.9, floors * FLOOR - 0.75);
      if (gh < 0.7) break;
      parts.push({
        size: [2.1, gh, 0.06],
        at: [((i + 0.5) / gates - 0.5) * l, base + gh / 2, w / 2 + 0.02],
        color: [0x5b666b, 0x6d5548, 0x59624f][Math.floor(r(8) * 3)],
        surf: SURF_SHEET,
      });
    }
    const roof = metal ? SHEETS[Math.floor(r(9) * SHEETS.length)] : 0x55534e;
    parts.push({
      size: [l + 0.5, rise, w + 0.5],
      at: [0, top, 0],
      hip: 0,
      ridge: 'x',
      color: roof,
      surf: metal ? SURF_SHEET : SURF_FELT,
      shade: wear * 0.9,
    });
    const lights = Math.min(8, Math.floor(l / 5));
    const lean = Math.atan2(rise, w / 2);
    for (let i = 0; i < lights; i++) {
      for (const side of [-1, 1])
        parts.push({
          size: [0.9, 0.05, w * 0.28],
          at: [((i + 0.5) / lights - 0.5) * l, top + rise * 0.5 + 0.05, side * w * 0.25],
          rot: [side * lean, 0, 0],
          color: 0x7c8a8e,
          gloss: 0.4,
        });
    }
  } else if (style === HS_GARAGES) {
    parts.push({
      size: [l + 0.3, 0.16, w + 0.4],
      at: [0, top + 0.05, 0],
      color: 0x4f4d49,
      surf: SURF_FELT,
    });
    const n = Math.max(1, Math.round(l / 1.65));
    for (let i = 0; i < n; i++)
      parts.push({
        size: [1.25, 1.05, 0.05],
        at: [((i + 0.5) / n - 0.5) * l, base + 0.52, w / 2 + 0.02],
        color: [0x4b5d4b, 0x5a4436, 0x5f6466, 0x3f4f60, 0x74604a][Math.floor(r(30 + i) * 5)],
        shade: 0.8 + 0.3 * r(60 + i),
        surf: SURF_SHEET,
      });
  } else {
    // Everything with a pitched roof: cottages, town houses, barns, the churches, schools.
    const barn = style === HS_BARN;
    const church = style === HS_CHURCH;
    const town = style === HS_TOWN || style === HS_CIVIC;
    const every = town ? 1.45 : 1.75;
    const n = rowOf(l, every);
    const at = (i: number) => ((i + 0.5) / n - 0.5) * (l - 0.5);
    const door = Math.floor(r(10) * n);
    const doorSide = r(11) < 0.5 ? -1 : 1;
    const shop = style === HS_TOWN && r(12) < 0.4;
    if (church) {
      const m = rowOf(l * 0.8, 2.4);
      for (let i = 0; i < m; i++) {
        for (const side of [-1, 1])
          parts.push({
            size: [0.62, Math.min(2.6, floors * FLOOR * 0.6), 0.05],
            at: [
              ((i + 0.5) / m - 0.5) * l * 0.8,
              base + floors * FLOOR * 0.55,
              side * (w / 2 + 0.02),
            ],
            color: 0x232a30,
            gloss: 0.9,
          });
      }
    } else if (barn) {
      const gh = Math.min(floors * FLOOR - 0.15, 2);
      const m = Math.max(1, Math.floor(l / 11));
      for (let i = 0; i < m; i++)
        for (const side of [-1, 1])
          parts.push({
            size: [1.9, gh, 0.06],
            at: [((i + 0.5) / m - 0.5) * l, base + gh / 2, side * (w / 2 + 0.02)],
            color: 0x4a3828,
            shade: 0.8 + 0.4 * r(20 + i),
          });
      for (let i = 0; i < n; i += 2)
        for (const side of [-1, 1])
          pane(side, at(i), base + FLOOR * 0.72, 0.5, 0.32, i + side * 9 + 40);
    } else {
      for (let f = 0; f < floors; f++) {
        const y = base + f * FLOOR + FLOOR * 0.56;
        for (let i = 0; i < n; i++) {
          for (const side of [-1, 1]) {
            if (f === 0 && i === door && side === doorSide) {
              parts.push({
                size: [0.52, 1.05, 0.06],
                at: [at(i), base + 0.52, side * (w / 2 + 0.02)],
                color: DOORS[Math.floor(r(13) * DOORS.length)],
              });
              if (!town)
                parts.push({
                  size: [1.0, 0.09, 0.7],
                  at: [at(i), base + 1.18, side * (w / 2 + 0.34)],
                  color: 0x5b3a2c,
                  surf: SURF_TILE,
                });
              continue;
            }
            const k = i * 8 + f * 200 + (side + 1) * 700;
            if (!town && r(100 + k) < 0.16) continue;
            if (f === 0 && shop && side === doorSide) {
              pane(side, at(i), base + 0.62, 1.05, 0.95, k);
              continue;
            }
            if (town)
              // The band of white plaster round every window of a town house.
              parts.push({
                size: [0.74, 0.88, 0.04],
                at: [at(i), y, side * (w / 2 + 0.005)],
                color: 0xb9b3a4,
                shade: wear,
              });
            pane(side, at(i), y, 0.52, 0.66, k);
          }
        }
        // Gable ends, unless a neighbour stands against them.
        const m = Math.max(1, rowOf(w, 2.2));
        for (const side of [-1, 1]) {
          if (ends & (side < 0 ? 1 : 2)) continue;
          for (let i = 0; i < m; i++) {
            if (r(400 + i + f * 9 + side) < 0.3) continue;
            pane(
              side,
              ((i + 0.5) / m - 0.5) * (w - 0.6),
              y,
              0.52,
              0.66,
              1500 + i + f * 9 + side,
              true,
            );
          }
        }
      }
    }
    if (town) {
      // Cornice under the eaves and a string course over the ground floor.
      parts.push({
        size: [l + 0.16, 0.2, w + 0.36],
        at: [0, top - 0.08, 0],
        color: 0xb0aa9c,
        shade: wear,
      });
      if (floors > 1)
        parts.push({
          size: [l + 0.06, 0.1, w + 0.12],
          at: [0, base + FLOOR + 0.02, 0],
          color: 0xb0aa9c,
          shade: wear,
        });
    }
    if (!steep) {
      parts.push({
        size: [l + 0.1, 0.4, w + 0.1],
        at: [0, top + 0.18, 0],
        color: 0x8b877c,
        shade: wear,
      });
      parts.push({
        size: [l - 0.6, 0.1, w - 0.6],
        at: [0, top + 0.36, 0],
        color: 0x504e4a,
        surf: SURF_FELT,
      });
      for (let i = 0; i < 3; i++)
        parts.push({
          size: [1 + r(70 + i), 0.7, 1 + r(80 + i)],
          at: [(r(90 + i) - 0.5) * l * 0.7, top + 0.65, (r(95 + i) - 0.5) * w * 0.6],
          color: 0x7f7d76,
          surf: SURF_SHEET,
        });
    } else {
      const sheet = barn && r(14) < 0.5;
      const roof = sheet
        ? SHEETS[Math.floor(r(15) * SHEETS.length)]
        : church
          ? 0x5c4034
          : ROOF_TILE[Math.floor(r(15) * ROOF_TILE.length)];
      const surf = sheet ? SURF_SHEET : SURF_TILE;
      const free = ends === 0;
      // One roof in five is hipped: drawn in at both ends, no gables.
      const hipped = !barn && !church && free && (l < w * 1.35 || r(16) < 0.16);
      if (hipped) {
        parts.push({
          size: [l + 0.6, rise + 0.1, w + 0.6],
          at: [0, top - 0.05, 0],
          hip: w * 0.42,
          ridge: 'x',
          color: roof,
          surf,
          shade: wear,
        });
      } else {
        const over: [number, number] = [ends & 1 ? 0 : 0.24, ends & 2 ? 0 : 0.24];
        gable(parts, -l / 2, l / 2, w, top, rise, roof, surf, wall, wear, over);
        if (!barn && !church && rise > 1.6) {
          for (const side of [-1, 1])
            if (!(ends & (side < 0 ? 1 : 2)))
              pane(side, 0, top + rise * 0.36, 0.5, 0.6, 1900 + side, true);
        }
      }
      const lean = Math.atan2(rise, w / 2);
      if (!barn && !church) {
        const pots = 1 + (l > 9 ? 1 : 0);
        for (let i = 0; i < pots; i++)
          parts.push({
            size: [0.42, 1.5, 0.42],
            at: [
              (i ? -1 : 1) * l * (0.12 + 0.22 * r(17 + i)),
              top + rise + 0.05,
              (r(19) - 0.5) * 0.8,
            ],
            color: r(18) < 0.5 ? 0x7a4f3f : 0x9b968a,
            surf: SURF_BRICK,
            shade: 0.9,
          });
        const slopeAt = (t: number, side: number): [number, number] => [
          top + rise * (1 - t) + 0.16,
          (side * t * w) / 2,
        ];
        const m = Math.floor((l - 1.5) / 2.6);
        for (let i = 0; i < m; i++) {
          const x = ((i + 0.5) / m - 0.5) * (l - 1.5);
          const side = r(210 + i) < 0.5 ? -1 : 1;
          const p = r(230 + i);
          const [y, z] = slopeAt(0.55, side);
          if (town && p < 0.3 && rise > 2) {
            // A dormer: a little house of its own in the slope.
            const [dy, dz] = slopeAt(0.66, side);
            parts.push({
              size: [1.05, 1.1, 1.5],
              at: [x, dy + 0.3, dz - side * 0.35],
              color: wall.color,
              surf: SURF_PLASTER,
              shade: wear,
            });
            parts.push({
              size: [1.3, 0.55, 1.8],
              at: [x, dy + 0.84, dz - side * 0.35],
              hip: 0,
              ridge: 'z',
              color: roof,
              surf,
              shade: wear,
            });
            parts.push({
              size: [0.6, 0.66, 0.05],
              at: [x, dy + 0.35, dz + side * 0.42],
              color: GLASS,
              gloss: 1,
            });
          } else if (p < 0.5) {
            parts.push({
              size: [0.45, 0.05, 0.62],
              at: [x, y, z],
              rot: [side * lean, 0, 0],
              color: 0x2b343b,
              gloss: 0.9,
            });
          } else if (p > 0.965 && side > 0) {
            // Solar panels, here and there on a roof to the south.
            parts.push({
              size: [2.3, 0.05, 1.5],
              at: [x, y + 0.02, z],
              rot: [side * lean, 0, 0],
              color: 0x18202c,
              gloss: 0.7,
            });
          }
        }
      }
      if (damaged) {
        // Shell holes in the tiles, with the laths showing dark.
        for (let i = 0; i < 2 + l / 6; i++) {
          const side = r(300 + i) < 0.5 ? -1 : 1;
          const t = 0.25 + 0.55 * r(310 + i);
          const s = 0.7 + 1.3 * r(320 + i);
          parts.push({
            size: [s, 0.05, s * 0.8],
            at: [(r(330 + i) - 0.5) * (l - 2), top + rise * (1 - t) + 0.17, (side * t * w) / 2],
            rot: [side * lean, 0.6 * r(340 + i) * 0, 0],
            color: 0x1c1815,
          });
        }
      }
      if (church) {
        // The tower at the west end: plaster, a clock, and the copper onion on top.
        const s = Math.min(4.2, w * 0.62);
        const th = floors * FLOOR + rise * 1.25 + 3;
        const x = -l / 2 - s * 0.3;
        const green = 0x54756a;
        parts.push({
          size: [s, th + 2, s],
          at: [x, base + th / 2 - 1, 0],
          color: wall.color,
          surf: SURF_PLASTER,
          shade: wear * 1.04,
        });
        parts.push({ size: [s + 0.4, 0.3, s + 0.4], at: [x, base + th, 0], color: 0xb8b2a2 });
        for (const [dx, dz] of [
          [1, 0],
          [-1, 0],
          [0, 1],
          [0, -1],
        ]) {
          parts.push({
            size: dx ? [0.05, 1.7, 0.8] : [0.8, 1.7, 0.05],
            at: [x + (dx * s) / 2 + dx * 0.03, base + th - 1.7, (dz * s) / 2 + dz * 0.03],
            color: 0x1c1d1c,
          });
          parts.push({
            size: dx ? [0.06, 1, 1] : [1, 1, 0.06],
            at: [x + (dx * s) / 2 + dx * 0.03, base + th - 3.4, (dz * s) / 2 + dz * 0.03],
            color: 0xcac4b0,
          });
        }
        const lift = (y: number, size: number, high: number, taper: number) =>
          parts.push({
            size: [size, high, size],
            at: [x, base + th + y + high / 2, 0],
            taper: [taper, taper],
            color: green,
            surf: SURF_SHEET,
          });
        lift(0.15, s * 1.06, 0.8, s * 0.12);
        lift(0.95, s * 0.98, 1.1, -s * 0.03);
        lift(2.05, s * 1.04, 1.5, s * 0.36);
        parts.push({ size: [s * 0.3, 1.3, s * 0.3], at: [x, base + th + 4.1, 0], color: 0xb0aa98 });
        lift(4.75, s * 0.42, 0.9, s * 0.17);
        parts.push({ size: [0.09, 2, 0.09], at: [x, base + th + 6.5, 0], color: 0xa08a4a });
        parts.push({ size: [0.09, 0.09, 0.7], at: [x, base + th + 6.9, 0], color: 0xa08a4a });
      }
    }
  }
  if (holes) breaches(parts, h, holes, wall.color);
  if (fort) sandbags(parts, h);
  return parts;
}

/** Storeys gone at a level of loss (structures.ts `lostFloors`): the roof goes first. */
const gone = (level: number, floors: number) => Math.min(floors - 1, Math.max(0, level - 1));

/**
 * A house part of which has come down: section by section (see Ruin) the roof, then the
 * storeys. What stands keeps its walls, windows and roof; what fell is a broken top with the
 * floor showing, bare rafters, and a heap in the street.
 */
export function brokenParts(h: House, ruin: Ruin, holes: number, fort: boolean): Part[] {
  const parts: Part[] = [];
  const { id, l, w, base, floors } = h;
  const wall = wallOf(h);
  const r = (k: number) => chance(id, k);
  const wear = 0.6;
  const { gx, gz } = ruin;
  const sx = l / gx;
  const sz = w / gz;
  const rise = riseOf(h);
  const steep = steepOf(h);
  const roof = steep ? ROOF_TILE[Math.floor(r(15) * ROOF_TILE.length)] : 0x4c4b48;
  const levelAt = (i: number, j: number) =>
    i < 0 || j < 0 || i >= gx || j >= gz ? 99 : ruin.loss[j * gx + i];
  parts.push({ size: [l + 0.1, 4.5, w + 0.1], at: [0, base - 1.95, 0], color: 0x5f5a50 });
  for (let j = 0; j < gz; j++) {
    for (let i = 0; i < gx; i++) {
      const c = j * gx + i;
      const level = ruin.loss[c];
      const up = Math.max(1, floors - gone(level, floors));
      const cx = (i + 0.5) * sx - l / 2;
      const cz = (j + 0.5) * sz - w / 2;
      const hh = up * FLOOR - (level > 0 ? FLOOR * 0.35 * r(700 + c) : 0);
      const soot = level > 0 ? 0.75 : 1;
      // The inside of the storeys left, and the walls outside standing a little higher.
      const deck = level > 0 ? hh - 0.7 : hh;
      parts.push({
        size: [sx - 0.02, deck, sz - 0.02],
        at: [cx, base + deck / 2, cz],
        color: level > 0 ? 0x4e4a43 : wall.color,
        surf: level > 0 ? SURF_RUBBLE : wall.surf,
        shade: level > 0 ? 0.62 : wear,
      });
      for (const [di, dj] of [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ]) {
        const outside = i + di < 0 || i + di >= gx || j + dj < 0 || j + dj >= gz;
        const beside = levelAt(i + di, j + dj);
        if (!outside && beside <= level) continue;
        const len = di ? sz : sx;
        const n = Math.max(2, Math.round(len / 1.1));
        for (let q = 0; q < n; q++) {
          const t = ((q + 0.5) / n - 0.5) * len;
          const k = c * 40 + q * 4 + (di ? 1 : 2) + (di + dj > 0 ? 100 : 0);
          const high = level > 0 ? hh * (0.72 + 0.34 * r(1000 + k)) : hh;
          const px = cx + (di * sx) / 2 - di * 0.1 + (di ? 0 : t);
          const pz = cz + (dj * sz) / 2 - dj * 0.1 + (dj ? 0 : t);
          if (level > 0 || !outside)
            parts.push({
              size: di ? [0.24, high, len / n + 0.02] : [len / n + 0.02, high, 0.24],
              at: [px, base + high / 2, pz],
              color: outside ? wall.color : 0x8d857a,
              surf: wall.surf,
              shade: wear * soot * (0.85 + 0.3 * r(1100 + k)),
            });
          if (!outside || q % 2 !== 0) continue;
          for (let f = 0; f < up; f++) {
            const y = base + f * FLOOR + FLOOR * 0.56;
            if (y + 0.3 > base + high) break;
            const dark = level > 0 || r(1200 + k + f) < 0.6;
            parts.push({
              size: di ? [0.05, 0.66, 0.54] : [0.54, 0.66, 0.05],
              at: [px + di * 0.13, y, pz + dj * 0.13],
              color: dark ? SOOT : GLASS,
              gloss: dark ? 0 : 1,
            });
          }
        }
      }
      if (level > 0) {
        // What fell: on the broken floor, and in the street below.
        for (let q = 0; q < 4 + sx * sz * 0.12; q++) {
          const s = 0.4 + 1.2 * r(1300 + c * 20 + q);
          parts.push({
            size: [s, 0.14 + 0.3 * r(1310 + q), s * 0.7],
            at: [
              cx + (r(1320 + c * 20 + q) - 0.5) * sx * 0.8,
              base + deck + 0.05,
              cz + (r(1340 + c * 20 + q) - 0.5) * sz * 0.8,
            ],
            rot: [r(1360 + q) - 0.5, r(1370 + c + q) * 3, r(1380 + q) - 0.5],
            color: q % 3 === 0 ? roof : wall.color,
            surf: SURF_RUBBLE,
            shade: 0.45,
          });
        }
        const ox = i === 0 ? -1 : i === gx - 1 ? 1 : 0;
        const oz = j === 0 ? -1 : j === gz - 1 ? 1 : 0;
        for (let q = 0; q < 3 + level * 2 && (ox || oz); q++) {
          const s = 0.3 + 0.8 * r(1400 + c * 20 + q);
          const byX = oz === 0 || (ox !== 0 && q % 2 === 0);
          const far = 0.3 + 1.3 * r(1420 + c * 20 + q);
          parts.push({
            size: [s, s * 0.5, s * 0.8],
            at: byX
              ? [ox * (l / 2 + far), base + s * 0.15, cz + (r(1440 + q + c) - 0.5) * sz]
              : [cx + (r(1440 + q + c) - 0.5) * sx, base + s * 0.15, oz * (w / 2 + far)],
            rot: [r(1460 + q) - 0.5, r(1470 + q) * 3, r(1480 + q) - 0.5],
            color: q % 3 === 0 ? roof : wall.color,
            surf: SURF_RUBBLE,
            shade: 0.55,
          });
        }
      }
    }
  }
  // The roof, over each stretch of the house where nothing under it has gone.
  const top = base + floors * FLOOR;
  let from = -1;
  for (let i = 0; i <= gx; i++) {
    let whole = i < gx;
    let bare = i < gx;
    for (let j = 0; j < gz && i < gx; j++) {
      if (levelAt(i, j) > 0) whole = false;
      if (levelAt(i, j) > 1) bare = false;
    }
    if (whole && from < 0) from = i;
    if (!whole && from >= 0) {
      const x0 = from * sx - l / 2;
      const x1 = i * sx - l / 2;
      if (steep) gable(parts, x0, x1, w, top, rise, roof, SURF_TILE, wall, wear, [0.1, 0.1]);
      else
        parts.push({
          size: [x1 - x0, 0.35, w],
          at: [(x0 + x1) / 2, top + 0.17, 0],
          color: roof,
          surf: SURF_FELT,
          shade: 0.8,
        });
      from = -1;
    }
    if (!whole && bare && steep) {
      // The tiles are off: rafters against the sky.
      const lean = Math.atan2(rise, w / 2);
      const len = Math.hypot(w / 2, rise);
      for (let q = 0; q < sx / 0.9; q++) {
        for (const side of [-1, 1]) {
          if (r(1500 + i * 30 + q * 2 + side) < 0.3) continue;
          parts.push({
            size: [0.12, 0.12, len],
            at: [i * sx - l / 2 + (q + 0.5) * 0.9, top + rise / 2, (side * w) / 4],
            rot: [side * lean, 0, 0],
            color: 0x1f1a16,
          });
        }
      }
    }
  }
  if (holes) breaches(parts, h, holes, wall.color);
  if (fort) sandbags(parts, h);
  return parts;
}

/**
 * A length of a road bridge: `l` along x, `w` wide, its deck at `y` in the middle and rising
 * by `slope` (radians) toward +x, over a bed at `bed`. Every second length stands on a pier.
 * Down, its slab lies broken in the river.
 */
export function bridgePiece(
  id: number,
  l: number,
  w: number,
  y: number,
  slope: number,
  bed: number,
  down: boolean,
  pier: boolean,
): Part[] {
  const parts: Part[] = [];
  const CONCRETE = 0x8f8b80;
  const slab = (
    len: number,
    at: [number, number, number],
    rot: [number, number, number],
    shade: number,
  ) => {
    parts.push({ size: [len, 0.75, w - 0.3], at, rot, color: CONCRETE, shade, surf: SURF_PLASTER });
  };
  if (down) {
    const low = Math.max(bed + 0.3, -0.7);
    slab(l * 0.48, [-l * 0.24, low, 0.3], [0.1, 0.1, -0.35], 0.5);
    slab(l * 0.46, [l * 0.25, low, -0.3], [-0.12, -0.08, 0.4], 0.45);
    for (let k = 0; k < 6; k++)
      parts.push({
        size: [0.8 + chance(id, k), 0.5, 0.7],
        at: [(chance(id, 10 + k) - 0.5) * l, low + 0.3, (chance(id, 20 + k) - 0.5) * w],
        rot: [chance(id, 30 + k), chance(id, 40 + k) * 3, 0.3],
        color: CONCRETE,
        shade: 0.5,
        surf: SURF_RUBBLE,
      });
  } else {
    const len = l / Math.cos(slope) + 0.03;
    const rot: [number, number, number] = [0, 0, slope];
    slab(len, [0, y - 0.4, 0], rot, 0.85);
    parts.push({
      size: [len, 0.05, w - 2.1],
      at: [0, y + 0.005, 0],
      rot,
      color: 0x43464b,
      surf: SURF_FELT,
    });
    for (let k = 0; k < 2; k++)
      parts.push({
        size: [l * 0.22, 0.02, 0.13],
        at: [(k - 0.5) * l * 0.5, y + 0.04 + (k - 0.5) * l * 0.5 * Math.tan(slope), 0],
        rot,
        color: 0xb5b3a8,
      });
    for (const side of [-1, 1]) {
      parts.push({
        size: [len, 0.16, 0.85],
        at: [0, y + 0.06, side * (w / 2 - 0.6)],
        rot,
        color: 0x9c988d,
        surf: SURF_PLASTER,
      });
      for (const h of [0.35, 0.68])
        parts.push({
          size: [len, 0.07, 0.07],
          at: [0, y + h, side * (w / 2 - 0.25)],
          rot,
          color: 0x5b6266,
        });
      const posts = Math.max(2, Math.round(l / 1.7));
      for (let k = 0; k < posts; k++) {
        const x = ((k + 0.5) / posts - 0.5) * l;
        parts.push({
          size: [0.08, 0.66, 0.08],
          at: [x, y + x * Math.tan(slope) + 0.36, side * (w / 2 - 0.25)],
          color: 0x5b6266,
        });
      }
    }
  }
  if (pier) {
    const top = y - 0.75 - (down ? 0.8 : 0);
    parts.push({
      size: [1.2, Math.max(0.6, top - bed + 1.5), w - 1.8],
      at: [0, (top + bed - 1.5) / 2, 0],
      color: CONCRETE,
      shade: 0.72,
      surf: SURF_PLASTER,
    });
  }
  return parts;
}
