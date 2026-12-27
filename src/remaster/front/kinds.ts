// What the buildings are called in the models The Velna has for them, and which of them the
// armies of this game have.
export type BuildingKind =
  | 'command'
  | 'depot'
  | 'barracks'
  | 'motors'
  | 'armour'
  | 'forward'
  | 'mortars'
  | 'drones'
  | 'bunker'
  | 'gunpit'
  | 'jammer'
  | 'sandbags'
  | 'wire'
  | 'mines';
export type Army = 'regular' | 'rebel';
/** of each side, by its number */
export type Armies = Army[];

export const BUILDS: Record<Army, readonly BuildingKind[]> = {
  regular: ['depot', 'barracks', 'armour', 'motors', 'drones', 'jammer', 'gunpit', 'bunker'],
  rebel: ['depot', 'barracks', 'motors', 'forward', 'drones', 'bunker'],
};
/** laid in lengths, side by side */
export const LAID: readonly BuildingKind[] = ['sandbags', 'wire', 'mines'];
export const laid = (kind: BuildingKind) => LAID.includes(kind);

/** A drone in the air that only looks, as `drones.ts` draws it. */
export interface Drone {
  side: number;
  x0: number;
  z0: number;
  x1: number;
  z1: number;
  from: number;
  /** ticks it takes to get there */
  go: number;
}
/** A drone that strikes: where it is now, in thousandths of a metre. */
export interface Dart {
  id: number;
  side: number;
  m: { yaw: number };
  x: number;
  z: number;
  /** how high above the ground */
  y: number;
}
