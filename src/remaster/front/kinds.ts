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
