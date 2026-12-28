// The battlefield drawn as The Velna's: its morning light, ground, fields, trees and houses, laid
// over a map of this game. The rules know nothing of it. The world is in metres from the middle of
// the map; what the game draws over it (rings, routes, flags) stands in `over`, in its own units.
import * as THREE from 'three/webgpu';
import type { GameMap } from '../sim/map';
import type { Fog } from '../client/fog';
import type { StructureView } from '../client/structures';
import type { Air } from './air';
import { noiseSharpness } from './client/noisetex';
import { effects } from './command/fx';
import { greenery } from './command/greenery';
import { ground } from './command/ground';
import { houses } from './command/houses';
import { light } from './command/light';
import { plots } from './command/plots';
import { sight } from './command/sight';
import { marks } from './marks';
import { steady } from './command/steady';
import { drawStreet, layStreet } from './command/street';
import { cell, ways } from './command/ways';
import { season } from './command/weather';
import { yards } from './command/yards';
import { type Forces, forces } from './forces';
import { homes, type Town } from './homes';
import { HALF, openWorld, toX, UNIT } from './world';

/** The most pixels the scene is drawn with, before it is enlarged to the page; and on the lowest
 * graphics level. */
const PIXELS = 4.6e6;
const FEWEST = 2.2e6;
/** the coarsest it is ever drawn, as a share of that along one side */
const LEAST = 0.55;

export interface Stage {
  /** what the game draws over the land, in its own units */
  over: THREE.Group;
  /** draws the armies, for `UnitView.painter` */
  forces: Forces;
  /** draws the bases, and what the battle does to the town, for `StructureView.homes` */
  homes: Town;
  /** a shell hole, or with `burnt` where something burned, in the game's units */
  scar(x: number, z: number, r: number, burnt: boolean): void;
  /** puts the eye where the game's camera is */
  look(camera: THREE.PerspectiveCamera): void;
  step(structures: StructureView, dt: number): void;
  render(): void;
  /** Draws once whatever can turn up in the battle, so that nothing has to be made ready in the
   * middle of it: the first shell, or the first look at the men from near by, stopped the game. */
  warm(): Promise<void>;
  /** Draws finer or coarser to keep the picture smooth; how fine it is now, 1 at most. */
  pace(now: number, since: number): number;
}

export async function openStage(
  renderer: THREE.WebGPURenderer,
  scene: THREE.Scene,
  map: GameMap,
  fog: Fog,
  sky: { night: boolean; rain: boolean; snow: boolean; fog: boolean },
  air: Air,
  /** the lowest graphics level */
  low: boolean,
  /** the faction of each army, and which of them is the player's */
  factions: readonly number[],
  mine: number,
): Promise<Stage> {
  noiseSharpness(8);
  const samples = 4;
  const town = openWorld(map);
  season.snow = sky.snow;
  season.night = sky.night;
  season.dull = sky.rain || sky.fog;
  season.thick = sky.fog ? 6 : sky.rain ? 2.2 : 1;
  season.floor = town.level;
  sight.map = fog.texture;
  sight.half = HALF;
  const eye = new THREE.PerspectiveCamera(40, 1, 1, 14000);
  const roads = ways(town);
  const lay = layStreet(town, roads);
  const own = plots(town, roads, lay.walls);
  const growing = greenery(town, roads, samples, own);
  const smoke = effects(town.height);
  const green = await growing;
  const land = ground(town, renderer, own);
  const plot = yards(town, own);
  const walls = houses(town, true);
  const street = await drawStreet(town, lay);
  const fx = await smoke;
  air.fx = fx;
  const paved = (x: number, z: number) => roads.road[cell(x, z)] === 1;
  const army = await forces(town, fx, paved, factions, mine);
  army.onMove = (x, z) => plot.crush(x, z, 2.3);
  const cut: typeof green.cut = (x, z, r, on) => {
    green.cut(x, z, r, on);
    plot.cut(x, z, r, on);
  };
  const built = await homes(town, map, walls, fx, land.scars, plot, cut, factions);
  army.onStrike = built.struck;
  scene.add(built.group);
  scene.add(army.group, fx.group);
  scene.add(street, land.group, marks(town), walls.group, plot.group, green.group);
  // None of these is ever moved as an object, so nobody need work out each frame where it is.
  scene.updateMatrixWorld(true);
  for (const o of scene.children) o.matrixWorldAutoUpdate = false;
  const over = new THREE.Group();
  over.scale.setScalar(1 / UNIT);
  over.position.set(toX(0), 0, toX(0));
  scene.add(over);
  const day = light(renderer, scene, eye, {
    shadow: low ? 1024 : 2048,
    samples,
    pixels: low ? FEWEST : PIXELS,
  });
  let share = 1;
  const setShare = (k: number) => {
    day.share((share = k));
    // No coarser to go: shadows a frame older are the next least missed.
    day.shadowsEvery = k > LEAST ? 2 : 3;
  };
  const even = steady(() => share, setShare, { least: LEAST });

  return {
    over,
    forces: army,
    homes: built,
    scar(x, z, r) {
      land.scars.crater(toX(x), toX(z), (r / UNIT) * 0.8);
      plot.crush(toX(x), toX(z), r / UNIT);
    },
    look(camera) {
      eye.position.set(toX(camera.position.x), camera.position.y / UNIT, toX(camera.position.z));
      eye.quaternion.copy(camera.quaternion);
      if (eye.aspect !== camera.aspect || eye.fov !== camera.fov) {
        eye.aspect = camera.aspect;
        eye.fov = camera.fov;
        eye.updateProjectionMatrix();
      }
      eye.near = Math.max(0.5, Math.min(8, camera.position.y / UNIT / 40));
      eye.updateProjectionMatrix();
      eye.updateMatrixWorld();
    },
    step(structures, dt) {
      built.step(structures, dt);
      built.draw(eye);
      army.draw(eye);
      fx.step(dt, eye);
      green.step(eye);
      plot.step(eye);
    },
    render() {
      if (day.behind(performance.now())) return;
      // Only while there is time to spare: a picture that comes late shakes more than a shadow.
      day.fast = army.fast && share === 1;
      day.render();
    },
    async warm() {
      const undo: (() => void)[] = [];
      for (const part of scene.children) {
        if (part === over) continue;
        part.traverse((o) => {
          const { visible, frustumCulled } = o;
          undo.push(() => Object.assign(o, { visible, frustumCulled }));
          Object.assign(o, { visible: true, frustumCulled: false });
          const g = (o as THREE.Mesh).geometry as THREE.InstancedBufferGeometry | undefined;
          if (g?.isInstancedBufferGeometry && !g.instanceCount) {
            g.instanceCount = 1;
            undo.push(() => (g.instanceCount = 0));
          }
          if (o instanceof THREE.InstancedMesh && !o.count) {
            o.count = 1;
            undo.push(() => (o.count = 0));
          }
        });
      }
      await day.compile();
      const every = day.shadowsEvery;
      day.shadowsEvery = 1;
      day.render();
      day.shadowsEvery = every;
      for (const f of undo) f();
    },
    pace(now, since) {
      even.frame(now, since, day.took);
      return share;
    },
  };
}
