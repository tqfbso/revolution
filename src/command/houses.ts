// The town's houses. Every wall and roof of the survey is real geometry; windows, doors, plaster,
// tiles and damp are worked out per pixel, with the glass set back in the wall by parallax. Houses
// near the fight also have floors and rooms, and can have holes shot through them.
import * as THREE from 'three/webgpu';
import {
  attribute,
  cameraPosition,
  color,
  cross,
  Discard,
  float,
  Fn,
  frontFacing,
  fwidth,
  If,
  int,
  ivec2,
  Loop,
  mix,
  normalWorldGeometry,
  positionLocal,
  positionWorld,
  smoothstep,
  textureLoad,
  varying,
  vec2,
  vec3,
  vec4,
} from 'three/tsl';
import { fbm, noise } from '../client/noisetex';
import { build } from './build';
import { looks, topOf } from './looks';
import {
  ASHLAR,
  BLANK,
  BOARDS,
  BRICK,
  BRICKS,
  CLAD,
  FLAT,
  FRONT,
  GABLE,
  PAN,
  PANELS,
  pitchOf,
  PLASTER,
  RIBS,
  ROOM,
  SEAMS,
  Shell,
  SLATES,
  STRIPS,
  TILES,
  TIMBER,
  TRIM,
  WALL,
} from './shell';
import {
  BARN,
  CHURCH,
  CIVIC,
  FLATS,
  GARAGES,
  HALL,
  HOUSE,
  NEAR,
  SHED,
  TOWNHOUSE,
  type House,
  type Town,
} from './town';
import { snowed } from './weather';

type F = THREE.Node<'float'>;

/** Houses this close to the middle of the fight can be broken. */
const BREAK = 420;
const BX = -40;
const BZ = -190;
const HOLES = 7;

function surface(m: THREE.MeshStandardNodeMaterial, holes: THREE.DataTexture | null) {
  const out = Fn(() => {
    const wall = varying(attribute<'vec4'>('wall', 'vec4'));
    const info = varying(attribute<'vec4'>('info', 'vec4'));
    const paint = varying(attribute<'vec3'>('color', 'vec3'));
    const kind = wall.w.add(0.5).floor().toVar();
    // The sort of house, what its walls are made of and what its roof is covered with, in one number.
    const what = info.x.add(0.5).floor().toVar();
    const style = what.mod(16).toVar();
    const skin = what.div(16).floor().mod(16).toVar();
    const cover = what.div(256).floor().toVar();
    const seed = info.y.add(0.5).floor().div(512).toVar();
    const fh = info.z.mul(20).add(0.5).floor().div(20).toVar();
    const tag = info.w.add(0.5).floor().toVar();
    const floors = tag.mod(32);
    const p = positionWorld;
    const n = normalWorldGeometry;
    const c = vec3(0).toVar();
    const rough = float(0.9).toVar();
    const V = cameraPosition.sub(p).toVar();
    const dist = V.length().toVar();
    V.divAssign(dist);
    const hv = vec2(p.x.add(p.z), p.y);
    const near = smoothstep(170, 50, dist).toVar();
    const grime = fbm(vec2(hv.x.mul(0.35), hv.y.mul(0.35)).add(seed.mul(77))).toVar();
    const fine = fbm(hv.mul(2.1)).toVar();

    // ---- plaster, tiles, trim
    const windowed = kind.equal(WALL).or(kind.greaterThanEqual(FRONT));
    const bareWall = windowed.or(kind.equal(BLANK));
    // What sort of house: smart fronts have white mouldings, stone corners and a grooved base.
    const pick = (k: number) => seed.mul(k).fract();
    const smart = style.equal(TOWNHOUSE).or(style.equal(CIVIC));
    const plaster = skin.equal(PLASTER);
    const groove = smart.and(plaster).and(pick(23).lessThan(0.4));
    const pale = mix(paint, vec3(0.53, 0.5, 0.43), 0.62).toVar();
    const brick = Fn(() => {
      const q = vec2(hv.x.div(0.3), hv.y.div(0.105));
      const r = q.y.floor();
      const x = q.x.add(r.mul(0.5));
      const fx = x.fract();
      const fy = q.y.fract();
      const joint = smoothstep(0.04, 0.09, fx)
        .mul(smoothstep(0.96, 0.92, fx))
        .mul(smoothstep(0.1, 0.22, fy));
      const tone = vec2(x.floor(), r).dot(vec2(12.989, 78.233)).sin().mul(43758.5).fract();
      const b = mix(color(0x74503f), color(0x8d6a52), tone);
      return mix(color(0x8a8275), mix(b, color(0x6b5648), 0.25), mix(float(0.75), joint, near));
    })();
    // One piece of wall: from its middle to where the next begins, and how far along and up it is.
    const pitch = smart
      .select(
        pitchOf(TOWNHOUSE),
        style.equal(FLATS).select(
          pitchOf(FLATS),
          style
            .equal(HALL)
            .or(style.equal(BARN))
            .select(
              pitchOf(HALL),
              style
                .equal(GARAGES)
                .select(
                  pitchOf(GARAGES),
                  style.equal(CHURCH).select(pitchOf(CHURCH), pitchOf(HOUSE)),
                ),
            ),
        ),
      )
      .toVar();
    const attic = kind.equal(GABLE).and(wall.y.greaterThan(floors.mul(fh)));
    const cols = attic.select(1, wall.z.div(pitch).floor().max(1)).toVar();
    const chance = (a: F, b: F) =>
      vec2(a.add(seed.mul(17)), b)
        .dot(vec2(12.989, 78.233))
        .sin()
        .mul(43758.5)
        .fract();
    /** about how much of the wall one pixel covers */
    const pixel = dist.mul(0.0011).toVar();
    const blur = pixel.add(0.006).toVar();
    /** A line `wide` across where `d` is 0, no sharper than a pixel. */
    const stripe = (d: F, wide: number) =>
      smoothstep(blur.mul(0.5).add(wide * 0.5), blur.mul(-0.5).add(wide * 0.5), d.abs()).mul(
        float(wide).div(blur).min(1),
      );
    /** What the wall is made of, over the paint: `c` comes in as painted plaster. */
    const material = () => {
      If(skin.equal(BRICKS), () => {
        const q = vec2(wall.x.div(0.27), wall.y.div(0.09));
        const r = q.y.floor();
        const x = q.x.add(r.mul(0.5));
        const joint = smoothstep(0.03, 0.09, x.fract())
          .mul(smoothstep(0.98, 0.92, x.fract()))
          .mul(smoothstep(0.08, 0.24, q.y.fract()));
        const one = c.mul(chance(x.floor(), r).mul(0.4).add(0.8));
        const laid = mix(mix(c, vec3(0.42, 0.4, 0.36), 0.42), one, joint);
        // Seen from high up the joints only make it paler.
        c.assign(mix(mix(c, vec3(0.42, 0.4, 0.36), 0.14), laid, smoothstep(75, 28, dist)));
      })
        .ElseIf(skin.equal(TIMBER), () => {
          const free = kind.equal(BLANK).or(attic);
          const w = free.select(2.6, wall.z.div(cols));
          const u = free.select(wall.x.sub(wall.z.mul(0.5)).div(2.6).add(0.5), wall.x.div(w));
          const at = u.fract().sub(0.5).mul(w);
          const a = at.abs();
          const f = wall.y.div(fh);
          const v = f.fract().mul(fh);
          const flank = float(0.72);
          const post = stripe(a.sub(flank), 0.17).max(stripe(a.sub(w.mul(0.5)), 0.2));
          const rail = stripe(v.sub(0.1), 0.22)
            .max(stripe(v.sub(fh), 0.1))
            .max(
              stripe(v.sub(0.84), 0.15).mul(free.select(1, a.lessThan(w.mul(0.5)).select(1, 0))),
            );
          // Braces lean in some of the fields beside a window.
          const lean = a.sub(flank).div(w.mul(0.5).sub(flank).max(0.2));
          const way = chance(u.floor(), f.floor());
          const slope = way.lessThan(0.5).select(lean, lean.oneMinus());
          const brace = stripe(v.sub(slope.mul(fh.sub(0.3)).add(0.15)).mul(0.42), 0.15)
            .mul(a.greaterThan(flank).select(1, 0))
            .mul(way.sub(0.5).abs().greaterThan(0.14).select(1, 0));
          // The ground floor of a taller house is of stone and plaster.
          const above = floors.greaterThan(1).select(smoothstep(fh.sub(0.02), fh, wall.y), 1);
          const beam = post.max(rail).max(brace).mul(above);
          const wood = mix(vec3(0.075, 0.052, 0.036), vec3(0.12, 0.09, 0.065), pick(67)).mul(
            fine.mul(0.5).add(1),
          );
          c.assign(mix(c, wood, beam));
        })
        .ElseIf(skin.equal(BOARDS), () => {
          const q = wall.x.div(0.2);
          const tone = chance(
            q.floor(),
            wall.y
              .div(3.1)
              .add(chance(q.floor(), float(3)))
              .floor(),
          );
          const gap = smoothstep(0.0, 0.1, q.fract()).mul(0.55).add(0.45);
          const grain = fbm(vec2(wall.x.mul(9), wall.y.mul(0.5)), pixel.mul(3));
          const plank = tone.mul(0.5).add(0.75).mul(gap).mul(grain.mul(0.25).add(1));
          c.assign(mix(c, vec3(c.dot(vec3(0.33))).mul(1.15), grime.mul(0.5).add(0.3).saturate()));
          c.mulAssign(mix(float(0.95), plank, near));
        })
        .ElseIf(skin.equal(PANELS).or(skin.equal(STRIPS)), () => {
          const w = kind.equal(BLANK).select(2.9, wall.z.div(cols));
          const u = wall.x.div(w);
          const f = wall.y.div(fh);
          const line = stripe(u.add(0.5).fract().sub(0.5).mul(w), 0.07).max(
            stripe(f.add(0.5).fract().sub(0.5).mul(fh), 0.08),
          );
          c.mulAssign(chance(u.floor(), f.floor()).mul(0.16).add(0.93));
          // Water runs out of the joints and leaves them darker below.
          const wet = smoothstep(0.75, 1, f.fract()).mul(smoothstep(-0.1, 0.5, grime));
          c.mulAssign(wet.mul(0.16).oneMinus());
          c.assign(mix(c, c.mul(0.42), line.mul(0.85)));
        })
        .ElseIf(skin.equal(CLAD), () => {
          const foot = smoothstep(1.02, 0.98, wall.y);
          const u = wall.x.div(1.05);
          const rib = wall.x.mul(6.2832 / 0.21).sin();
          const tone = chance(u.floor(), wall.y.div(3.6).floor()).mul(0.14).add(0.93);
          const lap = stripe(wall.y.div(3.6).fract().sub(0.5).mul(3.6), 0.05).max(
            stripe(u.fract().sub(0.5).mul(1.05), 0.03),
          );
          const sheet = c.mul(tone).mul(rib.mul(near).mul(0.2).add(1)).toVar();
          sheet.mulAssign(lap.mul(0.35).oneMinus());
          // Rust comes down from the laps.
          const run = fbm(
            vec2(wall.x.mul(1.1), wall.y.mul(0.16)).add(seed.mul(31)),
            pixel.mul(0.7),
          );
          const rust = smoothstep(0.25, 0.8, run.add(fine.mul(0.25)));
          sheet.assign(mix(sheet, vec3(0.15, 0.095, 0.065), rust.mul(0.45)));
          c.assign(mix(sheet, vec3(0.27, 0.265, 0.25).mul(grime.mul(0.3).add(1)), foot));
          rough.assign(mix(float(0.62), float(0.93), foot.max(rust)));
        })
        .ElseIf(skin.equal(ASHLAR), () => {
          const r = wall.y.div(0.46).floor();
          const u = wall.x.div(0.85).add(chance(r, float(1)));
          const joint = stripe(u.fract().sub(0.5).mul(0.85), 0.05).max(
            stripe(wall.y.div(0.46).fract().sub(0.5).mul(0.46), 0.05),
          );
          c.mulAssign(
            chance(u.add(0.5).floor(), wall.y.div(0.46).add(0.5).floor()).mul(0.42).add(0.8),
          );
          c.mulAssign(joint.mul(0.5).oneMinus());
        });
    };
    If(bareWall, () => {
      const aged = mix(vec3(paint.dot(vec3(0.3, 0.6, 0.1))), paint, 0.86).mul(0.92);
      c.assign(aged.mul(grime.mul(0.24).add(fine.mul(0.1)).add(1)));
      material();
      const foot = smart.select(0.85, 0.5);
      If(windowed.and(skin.notEqual(CLAD)).and(skin.notEqual(BOARDS)), () => {
        // The ground floor in courses of mock stone, corner stones, and a hard plinth.
        const low = smoothstep(fh.add(0.02), fh.sub(0.02), wall.y).mul(groove.select(1, 0));
        const line = smoothstep(0.05, 0.02, wall.y.div(0.42).fract().sub(0.5).abs());
        c.assign(mix(c, mix(c, pale, 0.35).mul(line.mul(near).mul(0.35).oneMinus()), low));
        const edge = wall.x.min(wall.z.sub(wall.x));
        const stone = smoothstep(
          0.02,
          0.0,
          edge.sub(wall.y.div(0.84).fract().step(0.5).mul(0.22).add(0.38)),
        );
        c.assign(
          mix(
            c,
            pale,
            stone.mul(
              smart
                .and(plaster.or(skin.equal(BRICKS)))
                .and(pick(41).lessThan(0.45))
                .select(0.8, 0),
            ),
          ),
        );
        const base = smoothstep(foot.add(0.02), foot, wall.y);
        const tint = mix(vec3(0.2, 0.19, 0.17), paint.mul(0.5), pick(19).step(0.5));
        c.assign(
          mix(c, tint.mul(fine.mul(0.2).add(1)), base.mul(style.equal(HALL).select(0.3, 0.85))),
        );
        c.mulAssign(smoothstep(0.05, 0.0, wall.y.sub(foot).abs()).mul(near).mul(0.25).oneMinus());
      });
      // Rain runs down it, damp climbs up it, and plaster has let go low down.
      const run = fbm(vec2(hv.x.mul(1.9), hv.y.mul(0.16)).add(seed.mul(13)));
      c.mulAssign(smoothstep(0.1, 0.9, run).mul(0.24).oneMinus());
      const damp = smoothstep(1.7, 0.0, wall.y.add(grime.mul(1.4)).sub(0.4));
      c.assign(mix(c, c.mul(vec3(0.62, 0.62, 0.56)), damp.mul(0.8)));
      const gone = smoothstep(
        0.6,
        0.67,
        grime
          .add(smoothstep(2.6, 0.2, wall.y).mul(0.42))
          .add(fine.mul(0.14))
          .sub(seed.mul(0.35)),
      );
      const peels = plaster.or(skin.equal(TIMBER)).select(1, 0);
      c.assign(mix(c, brick, gone.mul(windowed.select(0.9, 0.7)).mul(peels)));
    });
    If(kind.equal(BRICK), () => {
      c.assign(brick.mul(grime.mul(0.3).add(0.9)));
    });
    If(kind.equal(TILES).and(cover.greaterThanEqual(SEAMS)), () => {
      // Metal: long bays with a raised seam, or corrugated sheets that overlap.
      const ribs = cover.equal(RIBS);
      const u = wall.x.div(ribs.select(0.95, 0.58));
      const v = wall.y.div(ribs.select(2.6, 5.2)).add(ribs.select(0, chance(u.floor(), float(5))));
      const seam = stripe(u.fract().sub(0.5).mul(0.58), 0.05).mul(ribs.select(0.12, 0.5));
      const lap = stripe(v.fract().sub(0.5).mul(3), 0.05).mul(ribs.select(0.4, 0.2));
      const wave = wall.x
        .mul(6.2832 / 0.18)
        .sin()
        .mul(near)
        .mul(ribs.select(0.2, 0));
      c.assign(paint.mul(chance(u.add(0.5).floor(), v.add(0.5).floor()).mul(0.2).add(0.9)));
      c.mulAssign(wave.add(1).mul(seam.max(lap).oneMinus()));
      // Rust runs down the slope with the rain.
      const run = fbm(vec2(wall.x.mul(0.9), wall.y.mul(0.13)).add(seed.mul(31)), pixel.mul(0.6));
      const rust = smoothstep(0.15, 0.8, run.add(fine.mul(0.25)).add(seed.mul(0.3)).sub(0.1));
      c.assign(mix(c, vec3(0.15, 0.095, 0.065), rust.mul(ribs.select(0.5, 0.18))));
      rough.assign(mix(float(0.55), float(0.92), rust));
    });
    If(kind.equal(TILES).and(cover.lessThan(SEAMS)), () => {
      // Courses of clay tiles, each a little different, moss where it stays wet.
      const slate = cover.equal(SLATES);
      const q = vec2(wall.x.div(slate.select(0.3, 0.24)), wall.y.div(slate.select(0.22, 0.3)));
      const r = q.y.floor();
      const pan = cover.equal(PAN);
      const x = q.x.add(pan.select(0, r.mod(2).mul(0.5)));
      const tone = vec2(x.floor(), r).dot(vec2(12.9898, 78.233)).sin().mul(43758.5).fract();
      const shade = smoothstep(0.0, 0.22, q.y.fract()).mul(0.42).add(0.58);
      // Hollow tiles stand in rows up the slope, light on one side and dark on the other.
      const hollow = x.fract().mul(6.2832).sin().mul(0.26).add(0.94);
      const side = pan.select(hollow, smoothstep(0.0, 0.1, x.fract()).mul(0.2).add(0.8));
      c.assign(
        paint.mul(
          tone
            .mul(slate.select(0.5, 0.34))
            .add(slate.select(0.75, 0.82))
            .mul(shade)
            .mul(side)
            .sub(1)
            .mul(near)
            .add(1),
        ),
      );
      // Where the roof has been mended the tiles are newer, in straight-edged patches.
      const patch = vec2(wall.x.div(2.4).floor(), wall.y.div(1.5).floor()).add(seed.mul(61));
      const mended = patch.dot(vec2(41.3, 17.9)).sin().mul(43758.5).fract().step(0.95);
      c.assign(mix(c, mix(c, vec3(0.3, 0.13, 0.07), 0.55), mended.mul(slate.select(0.05, 0.3))));
      c.mulAssign(grime.mul(0.22).add(0.98));
      c.assign(
        mix(
          c,
          color(0x4e5139),
          smoothstep(0.25, 0.85, grime.add(fine.mul(0.4)).add(n.z.mul(-0.25))).mul(
            slate.select(0.2, 0.42),
          ),
        ),
      );
      rough.assign(
        mix(slate.select(0.5, 0.76), slate.select(0.75, 0.9), smoothstep(-0.3, 0.5, fine)),
      );
    });
    If(kind.equal(TRIM), () => {
      c.assign(paint.mul(grime.mul(0.16).add(fine.mul(0.1)).add(1)));
      rough.assign(0.8);
    });
    If(kind.equal(FLAT), () => {
      c.assign(paint.mul(grime.mul(0.24).add(1)));
      rough.assign(mix(float(0.9), float(0.25), smoothstep(0.35, 0.6, grime)));
    });
    If(kind.equal(ROOM), () => {
      c.assign(paint.mul(grime.mul(0.22).add(0.75)));
    });

    // ---- windows and doors
    If(windowed, () => {
      const isTown = smart;
      const church = style.equal(CHURCH);
      const big = style.equal(HALL).or(style.equal(BARN));
      const top = attic;
      const cw = wall.z.div(cols);
      const T = cross(vec3(0, 1, 0), n);
      const depth = float(0.17);
      const vn = V.dot(n).max(0.12);
      const du = V.dot(T).negate().div(vn).mul(depth);
      const dv = V.y.negate().div(vn).mul(depth);
      const ci = wall.x.div(cw).floor();
      const fi = wall.y.div(fh).floor();
      const x = wall.x.sub(ci.add(0.5).mul(cw)).toVar();
      const y = wall.y.sub(fi.mul(fh)).toVar();
      const id = vec2(ci.add(seed.mul(91)), fi.add(seed.mul(37)));
      const rnd = id.dot(vec2(12.9898, 78.233)).sin().mul(43758.5453).fract().toVar();
      const rnd2 = id.dot(vec2(39.346, 11.135)).sin().mul(43758.5453).fract().toVar();
      const ground = fi.equal(0);
      const face = kind.equal(FRONT);
      const door = ground
        .and(face)
        .and(ci.equal(seed.mul(53).fract().mul(cols).floor()))
        .or(style.equal(GARAGES).and(face));
      const shop = ground.and(isTown).and(face).and(pick(17).greaterThan(0.4)).and(door.not());
      const strip = skin.equal(STRIPS).and(top.not()).and(shop.not());
      const has = fi
        .greaterThanEqual(0)
        .and(fi.lessThan(floors).or(top))
        .and(style.notEqual(GARAGES).or(face))
        .and(
          rnd
            .greaterThan(big.select(0.45, church.select(-1, 0.07)))
            .or(door)
            .or(strip)
            .or(top),
        );
      const hw = door
        .select(
          style.equal(GARAGES).select(1.2, big.select(1.5, 0.56)),
          shop.select(
            cw.mul(0.38),
            big.select(
              1.1,
              strip.select(
                cw.mul(0.46),
                style.equal(FLATS).select(0.8, church.select(0.75, top.select(0.45, 0.57))),
              ),
            ),
          ),
        )
        .toVar();
      const y0 = door
        .select(
          -0.05,
          shop.select(
            0.5,
            big.select(skin.equal(BRICKS).select(1, 1.9), top.select(0.8, church.select(1.3, 0.9))),
          ),
        )
        .toVar();
      const y1 = door
        .select(
          big.select(3.0, 2.2),
          shop.select(
            2.55,
            big.select(3.1, top.select(1.95, church.select(4.3, isTown.select(2.6, 2.35)))),
          ),
        )
        .toVar();
      const e = fwidth(wall.x).add(fwidth(wall.y)).mul(0.5).add(0.004);
      // Church windows and some shops and doors in town are round at the top.
      const arch = church
        .or(big.and(skin.equal(BRICKS)).and(door.not()))
        .or(ground.and(isTown).and(strip.not()).and(pick(31).lessThan(0.45)))
        .select(1, 0)
        .toVar();
      const inside = (a: F, b: F, m: number) => {
        const r = hw.add(m);
        const k = a.div(r).abs().min(1);
        const drop = k.mul(k).oneMinus().max(0).sqrt().oneMinus().mul(r).mul(arch);
        return smoothstep(r, r.sub(e), a.abs())
          .mul(smoothstep(y0.sub(m), y0.sub(m).add(e), b))
          .mul(smoothstep(y1.add(m), y1.add(m).sub(e), b.add(drop)));
      };
      const on = has.select(1, 0);
      const hole = inside(x, y, 0).mul(on).toVar();
      // the raised surround and the stone sill, and rain marks below its ends
      const frameAround = inside(x, y, 0.15)
        .mul(on)
        .mul(isTown.select(0.95, pick(11).greaterThan(0.45).select(0.85, 0.25)))
        .mul(plaster.select(1, skin.equal(BRICKS).select(0.55, 0.15)))
        .mul(door.select(0.7, 1));
      // Shutters folded back on cottages; a moulded hood over the windows of a smart front.
      const wing = style
        .equal(HOUSE)
        .and(pick(13).lessThan(0.36))
        .and(has)
        .and(door.not())
        .and(top.not())
        .select(1, 0);
      const across = x.abs().sub(hw).sub(0.3);
      const shutter = smoothstep(0.27, 0.27 - 0.02, across.abs())
        .mul(smoothstep(y0.sub(0.06), y0.sub(0.03), y))
        .mul(smoothstep(y1.add(0.06), y1.add(0.03), y))
        .mul(wing);
      const slat = smoothstep(0.1, 0.5, y.div(0.075).fract())
        .mul(0.45)
        .add(0.6)
        .mul(smoothstep(0.2, 0.22, across.abs()).mul(0.35).add(0.85));
      const hood = isTown
        .and(has)
        .and(door.not())
        .and(shop.not())
        .and(plaster.or(skin.equal(BRICKS)))
        .and(pick(47).lessThan(0.6))
        .select(1, 0);
      const over = y.sub(y1);
      const wide = smoothstep(hw.add(0.27), hw.add(0.25), x.abs()).mul(hood);
      const ledge = wide.mul(smoothstep(0.2, 0.21, over)).mul(smoothstep(0.34, 0.33, over));
      const under = wide.mul(smoothstep(0.02, 0.2, over)).mul(smoothstep(0.21, 0.2, over));
      const sill = smoothstep(hw.add(0.14), hw.add(0.1), x.abs())
        .mul(smoothstep(y0.sub(0.12), y0.sub(0.1), y))
        .mul(smoothstep(y0.add(0.01), y0, y))
        .mul(on)
        .mul(door.select(0, 1));
      const drip = smoothstep(0.16, 0.02, x.abs().sub(hw).abs())
        .mul(smoothstep(y0.sub(1.3), y0.sub(0.1), y))
        .mul(smoothstep(y0, y0.sub(0.05), y))
        .mul(on)
        .mul(door.select(0, 1));
      c.mulAssign(drip.mul(0.2).oneMinus());
      c.assign(
        mix(c, mix(paint, vec3(0.56, 0.535, 0.47), 0.75).mul(grime.mul(0.1).add(1)), frameAround),
      );
      c.mulAssign(under.mul(0.35).oneMinus());
      c.assign(mix(c, vec3(0.55, 0.525, 0.46), ledge));
      const green = mix(vec3(0.075, 0.12, 0.085), vec3(0.15, 0.085, 0.05), pick(43).step(0.5));
      c.assign(mix(c, green.mul(mix(float(1), slat, near)), shutter));
      c.assign(mix(c, vec3(0.42, 0.41, 0.38), sill));
      // what is in the opening
      const gx = x.add(du).toVar();
      const gy = y.add(dv).toVar();
      const glass = inside(gx, gy, 0).toVar();
      const wood = mix(
        mix(
          vec3(0.5, 0.49, 0.46),
          vec3(0.2, 0.13, 0.085),
          seed.mul(7).fract().greaterThan(0.6).select(1, 0),
        ),
        vec3(0.17, 0.2, 0.17),
        rnd2.greaterThan(0.93).select(1, 0),
      );
      const bar = float(1)
        .sub(
          smoothstep(0.075, 0.055, hw.sub(gx.abs()))
            .oneMinus()
            .mul(smoothstep(0.075, 0.055, gy.sub(y0)).oneMinus())
            .mul(smoothstep(0.075, 0.055, y1.sub(gy)).oneMinus()),
        )
        .max(smoothstep(0.04, 0.028, gx.abs()))
        .max(smoothstep(0.035, 0.024, gy.sub(y0.add(y1.sub(y0).mul(0.68))).abs()))
        // Small panes in iron frames where people work.
        .max(
          smoothstep(0.02, 0.012, gx.div(0.37).add(0.5).fract().sub(0.5).abs().mul(0.37))
            .max(smoothstep(0.02, 0.012, gy.div(0.4).add(0.5).fract().sub(0.5).abs().mul(0.4)))
            .mul(big.select(near, 0)),
        )
        .mul(near.mul(0.6).add(0.4));
      const curtain = smoothstep(0.35, 0.5, gx.abs().div(hw).add(rnd2.mul(0.5)).sub(0.25)).mul(
        rnd.greaterThan(0.45).select(0.55, 0),
      );
      const blind = rnd2
        .lessThan(0.2)
        .and(shop.not())
        .select(smoothstep(0.02, 0, y1.sub(gy).sub(rnd.mul(1.4))), 0);
      const pane = mix(vec3(0.028, 0.032, 0.035), vec3(0.3, 0.29, 0.26), curtain).toVar();
      pane.assign(
        mix(pane, vec3(0.33, 0.31, 0.27).mul(gy.mul(22).sin().mul(0.12).add(0.9)), blind),
      );
      const leaf = mix(
        vec3(0.19, 0.13, 0.09),
        vec3(0.16, 0.2, 0.19),
        seed.mul(29).fract().greaterThan(0.5).select(1, 0),
      )
        .mul(smoothstep(0.0, 0.03, gx.mul(3.4).fract().sub(0.5).abs()).mul(0.4).add(0.6))
        .mul(fine.mul(0.2).add(1));
      const open = mix(pane, wood, bar).toVar();
      const shine = float(0.1).toVar();
      If(door, () => {
        open.assign(leaf);
        shine.assign(0.7);
      });
      shine.assign(mix(shine, float(0.75), bar.max(curtain.mul(0.3))));
      // the pane's own shade from the wall it is set in
      const shade = smoothstep(0, 0.35, y1.sub(gy)).mul(0.5).add(0.5);
      const reveal = paint.mul(0.55);
      const seen = mix(reveal, open.mul(shade), glass);
      c.assign(mix(c, seen, hole));
      rough.assign(mix(rough, mix(float(0.9), shine, glass), hole));
    });

    if (holes) {
      const row = tag.div(32).floor();
      const h0 = textureLoad(holes, ivec2(int(0), int(row)));
      const inside = frontFacing.not();
      If(inside.and(kind.notEqual(ROOM)), () => {
        c.assign(
          kind
            .equal(TILES)
            .select(vec3(0.12, 0.085, 0.06), vec3(0.42, 0.4, 0.36))
            .mul(grime.mul(0.2).add(0.8)),
        );
        rough.assign(0.95);
      });
      If(h0.x.greaterThan(0.5), () => {
        const rag = fbm(p.xy.add(p.zx).mul(1.3))
          .mul(0.24)
          .add(noise(p.xy.mul(3.1).add(p.zz)).mul(0.1))
          .toVar();
        const near1 = float(9).toVar();
        Loop({ start: int(1), end: int(HOLES + 1), type: 'int' }, ({ i }) => {
          const q = textureLoad(holes, ivec2(i as unknown as THREE.Node<'int'>, int(row)));
          const k = p.sub(q.xyz).length().div(q.w.max(0.01));
          near1.assign(near1.min(q.w.greaterThan(0).select(k, 9)));
        });
        const d = near1.add(rag).toVar();
        // Inner walls and floors break back less than the outer skin.
        Discard(d.lessThan(kind.equal(ROOM).select(0.72, 1)));
        const lip = smoothstep(1.55, 1.25, d.add(fine.mul(0.2)));
        If(kind.equal(TILES).or(kind.equal(ROOM)), () => {
          c.assign(mix(c, vec3(0.1, 0.075, 0.055), smoothstep(1.35, 1.05, d)));
        }).Else(() => {
          c.assign(mix(c, brick, lip));
          c.assign(mix(c, brick.mul(1.12).add(0.04), smoothstep(1.12, 1.0, d)));
        });
        const soot = smoothstep(2.9, 1.0, d).mul(h0.y);
        c.mulAssign(soot.mul(0.68).oneMinus());
        rough.assign(mix(rough, float(0.96), smoothstep(2.2, 1.2, d)));
      });
    }
    // Contact shade under the eaves and at the foot.
    return vec4(c, rough);
  })().toVar();
  m.colorNode = out.rgb;
  m.roughnessNode = out.a;
}

export interface Houses {
  group: THREE.Group;
  /** Blows a hole at a point of a house. */
  hit(h: House, x: number, y: number, z: number, r: number, soot: number): void;
  breakable(h: House): boolean;
  /** How far a house has come down, 0 standing to 1 gone; only where houses can fall. */
  fall(h: House, k: number): void;
}

/** Lets a house go down: it sinks and leans as its walls give, and is gone at the end. */
function falling(m: THREE.MeshStandardNodeMaterial, rows: THREE.DataTexture) {
  m.positionNode = Fn(() => {
    const row = attribute<'vec4'>('info', 'vec4').w.add(0.5).floor().div(32).floor();
    const k = textureLoad(rows, ivec2(int(0), int(row))).z;
    const at = textureLoad(rows, ivec2(int(HOLES + 1), int(row)));
    const p = positionLocal.toVar();
    const up = p.y.sub(at.x).max(0);
    const lean = up.mul(k.mul(k.oneMinus())).mul(0.5);
    const crumble = noise(p.xz.mul(0.31).add(p.yy.mul(0.17)))
      .mul(k)
      .mul(1.6);
    return vec3(
      p.x.add(lean.mul(at.z)).add(crumble),
      p.y.sub(k.mul(at.y)).add(crumble),
      p.z.add(lean.mul(at.w)).sub(crumble),
    );
  })();
}

/** `falls`: any house of the fine grids can come down, not only have holes shot in it. */
export function houses(town: Town, falls = false): Houses {
  const group = new THREE.Group();
  const look = looks(town);
  // Whoever points at a house, or puts a flag on it, goes by the size it is drawn at.
  town.houses.forEach((h, i) => {
    h.h = look[i].h;
    h.roof = look[i].roof;
    h.floors = look[i].floors;
    h.floorH = look[i].floorH;
  });
  const whole = new THREE.MeshStandardNodeMaterial();
  surface(whole, null);
  const near = town.houses.filter(
    (h) => Math.hypot(h.x - BX, h.z - BZ) < BREAK && h.style !== SHED,
  );
  const holed = near.length;
  if (falls) {
    // The first row after those is for houses that never fall.
    const first = new Set(near);
    near.push(
      ...town.houses.filter(
        (h) => !first.has(h) && Math.abs(h.x) < NEAR - 5 && Math.abs(h.z) < NEAR - 5,
      ),
    );
  }
  const row = new Map(near.map((h, i) => [h.id, i]));
  const wide = HOLES + (falls ? 2 : 1);
  const rows = near.length + (falls ? 1 : 0);
  const data = new Float32Array(wide * rows * 4);
  if (falls)
    near.forEach((h, i) => {
      const a = h.seed * 40;
      data.set(
        [h.base, topOf(look[h.id]) + 1, Math.cos(a), Math.sin(a)],
        (i * wide + HOLES + 1) * 4,
      );
    });
  const tex = new THREE.DataTexture(data, wide, rows, THREE.RGBAFormat, THREE.FloatType);
  tex.needsUpdate = true;
  const broken = new THREE.MeshStandardNodeMaterial({
    side: THREE.DoubleSide,
    shadowSide: THREE.DoubleSide,
  });
  surface(broken, tex);
  if (falls) for (const m of [whole, broken]) falling(m, tex);
  for (const m of [whole, broken]) snowed(m);

  const tiles = new Map<string, { s: Shell; open: boolean; from: [number, number][] }>();
  for (const h of town.houses) {
    const r = row.get(h.id);
    const open = r !== undefined && r < holed;
    const size = open ? 130 : 512;
    const key = `${open ? 'b' : 'w'}${Math.floor(h.x / size)},${Math.floor(h.z / size)}`;
    let t = tiles.get(key);
    if (!t) tiles.set(key, (t = { s: new Shell(h), open, from: [] }));
    t.s.row = r ?? (falls ? near.length : 0);
    if (r !== undefined) t.from.push([r, t.s.idx.length]);
    build(t.s, h, look[h.id], open);
  }
  /** By row: takes a house out of the mesh of the whole ones, and puts it into that of the broken
   * ones. */
  const parts: { whole(): void; broken(): void }[] = [];
  const state = new Uint8Array(near.length);
  for (const { s, open, from } of tiles.values()) {
    const g = s.geometry();
    // Not the shell itself: its lists are ten times the size of what is made from them, and what is
    // named in the functions below stays in memory for the whole battle.
    const all = new Uint32Array(s.idx);
    const wall = g.getAttribute('wall').array;
    g.setIndex(new THREE.BufferAttribute(all.slice(), 1));
    const mesh = new THREE.Mesh(g, whole);
    mesh.castShadow = mesh.receiveShadow = true;
    group.add(mesh);
    // Nobody sees the rooms of a house without holes, nor pays for them: they are drawn, and the
    // walls with the shader that cuts holes, from the first shell on.
    const index = g.index!;
    const inner = (i: number) => wall[all[i] * 4 + 3] === ROOM;
    if (open) for (let i = 0; i < all.length; i += 3) if (inner(i)) index.array.fill(0, i, i + 3);
    let rest: { mesh: THREE.Mesh; index: THREE.BufferAttribute; n: number } | null = null;
    if (open) {
      const b = new THREE.BufferGeometry();
      for (const [name, a] of Object.entries(g.attributes)) b.setAttribute(name, a);
      const index = new THREE.BufferAttribute(new Uint32Array(all.length), 1);
      b.setIndex(index);
      b.boundingSphere = g.boundingSphere;
      b.setDrawRange(0, 3);
      const m = new THREE.Mesh(b, broken);
      m.castShadow = m.receiveShadow = true;
      m.visible = false;
      group.add(m);
      rest = { mesh: m, index, n: 0 };
    }
    from.forEach(([r, i0], k) => {
      const i1 = from[k + 1]?.[1] ?? all.length;
      parts[r] = {
        whole() {
          index.array.fill(0, i0, i1);
          index.addUpdateRange(i0, i1 - i0);
          index.needsUpdate = true;
        },
        broken() {
          if (!rest) return;
          rest.index.array.set(all.subarray(i0, i1), rest.n);
          rest.index.addUpdateRange(rest.n, i1 - i0);
          rest.index.needsUpdate = true;
          rest.n += i1 - i0;
          rest.mesh.geometry.setDrawRange(0, rest.n);
          rest.mesh.visible = true;
        },
      };
    });
  }
  const next = new Uint8Array(near.length);
  return {
    group,
    breakable: (h) => (row.get(h.id) ?? holed) < holed,
    hit(h, x, y, z, r, soot) {
      const k = row.get(h.id);
      if (k === undefined || k >= holed) return;
      if (!state[k]) {
        // From now on with its rooms, and with holes.
        state[k] = 1;
        parts[k].whole();
        parts[k].broken();
      }
      const at = k * wide * 4;
      data[at] = 1;
      data[at + 1] = Math.max(data[at + 1], soot);
      const slot = at + (1 + (next[k]++ % HOLES)) * 4;
      data[slot] = x;
      data[slot + 1] = y;
      data[slot + 2] = z;
      data[slot + 3] = r;
      tex.needsUpdate = true;
    },
    fall(h, k) {
      const at = row.get(h.id);
      if (at === undefined || !falls) return;
      data[at * wide * 4 + 2] = k;
      if (k >= 1 && !state[at]) {
        // Under the ground now, whatever is left of it.
        state[at] = 1;
        parts[at].whole();
      }
      tex.needsUpdate = true;
    },
  };
}
