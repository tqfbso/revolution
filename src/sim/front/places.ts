// The ground both armies want, and where each of them starts. Lengths in mm, x east, z south, from
// the north end of the river under the main bridge.
const M = 1000;

export interface Place {
  key: string;
  x: number;
  z: number;
  /** how far from the middle still counts */
  r: number;
  /** what it yields a minute */
  supplies: number;
  fuel: number;
}
const place = (key: string, x: number, z: number, supplies: number, fuel: number): Place => ({
  key,
  x: x * M,
  z: z * M,
  r: 42 * M,
  supplies,
  fuel,
});
export const PLACES: Place[] = [
  place('south', -62, 150, 120, 0),
  place('west', -320, -20, 120, 0),
  place('works', 92, 520, 60, 60),
  place('estate', -470, 300, 120, 0),
  place('old', -268, -246, 120, 0),
  place('square', 20, -215, 160, 0),
  place('cross', 96, -92, 120, 0),
  place('junction', 165, -222, 80, 40),
  place('station', -28, -500, 60, 60),
];

/** Where each side's command post stands, and the way it faces. */
export const BASES = [
  { x: -196 * M, z: 236 * M, yaw: 24000 },
  { x: 92 * M, z: -462 * M, yaw: 60000 },
];
