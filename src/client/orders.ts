// Giving orders. With one squad, 1, 2 and 3 pick fireteam A, fireteam B or the whole squad;
// with a platoon, 1, 2 and 3 pick a squad (again: its fireteam A, then B, then the squad
// again) and 4 the whole platoon. Right click on
// the ground, a floor or a roof moves them there (double right click: move fast; alt +
// right click: sneak). A key arms an order and the next right click gives its point:
// F suppress, T assault, C clear the room, B breach the wall, R up to the roof, G fall back,
// X throw smoke. H holds at once. Shift + B sets off a demolition charge where you click (a
// test of destruction, not an order). Esc disarms. The camera: WASD or the arrow keys pan,
// Q and E turn, the wheel zooms, Z picks the floor in view (cutaway.ts).
import * as THREE from 'three/webgpu';
import { STOREY } from '../sim/block';
import {
  CMD_ASSAULT,
  CMD_BLAST,
  CMD_BREACH,
  CMD_CLEAR,
  CMD_FALLBACK,
  CMD_HOLD,
  CMD_MOVE,
  CMD_ROOF,
  CMD_SMOKE,
  CMD_SUPPRESS,
  PACE_RUN,
  PACE_SNEAK,
  PACE_WALK,
  type Command,
} from '../sim/world';

export const DEMOLITION_POWER = 20;

const MODES: Record<string, { cmd: number; name: string; colour: number }> = {
  f: { cmd: CMD_SUPPRESS, name: 'Suppress', colour: 0xe0b060 },
  t: { cmd: CMD_ASSAULT, name: 'Assault', colour: 0xd08a5a },
  c: { cmd: CMD_CLEAR, name: 'Clear room', colour: 0xd08a5a },
  b: { cmd: CMD_BREACH, name: 'Breach', colour: 0xc8a070 },
  r: { cmd: CMD_ROOF, name: 'To the roof', colour: 0xe8e2c8 },
  g: { cmd: CMD_FALLBACK, name: 'Fall back', colour: 0xa8b4c0 },
  x: { cmd: CMD_SMOKE, name: 'Smoke', colour: 0xc9c7c0 },
};
const DEMOLITION = { cmd: CMD_BLAST, name: 'Demolition charge', colour: 0xc8a070 };
const TEAMS = ['Fireteam A', 'Fireteam B', 'Squad'];
/** the selection code for the whole platoon */
export const PLATOON = 99;

export interface Orders {
  marker: THREE.Object3D;
  /** which of the player's men are selected: squad * 3 + (0 fireteam A, 1 fireteam B,
   * 2 the squad), PLATOON for all of them, -1 men picked with the mouse */
  team(): number;
  setTeam(t: number): void;
  /** ids of the selected men */
  selected(): number[];
  tick(now: number): void;
}

export function setupOrders(
  dom: HTMLElement,
  camera: THREE.Camera,
  pickables: THREE.Object3D[],
  men: () => number[],
  send: (c: Command) => void,
  /** where a man of yours is (m), null when he is dead or unknown */
  where: (id: number) => THREE.Vector3 | null = () => null,
  /** points the view does not show (a cut building, a see-through wall): clicks pass them */
  hidden: (p: THREE.Vector3) => boolean = () => false,
): Orders {
  const ray = new THREE.Raycaster();
  const ndc = new THREE.Vector2();
  const markerMat = new THREE.MeshBasicNodeMaterial({
    color: 0xe8e2c8,
    transparent: true,
    opacity: 0.85,
    depthTest: false,
  });
  const marker = new THREE.Mesh(
    new THREE.RingGeometry(0.9, 1.15, 32).rotateX(-Math.PI / 2),
    markerMat,
  );
  marker.renderOrder = 10;
  marker.visible = false;
  let shownAt = 0;
  let lastRight = 0;
  let mode: { cmd: number; name: string; colour: number } | null = null;
  let team = 2;
  let squad = 0;
  let platoon = true;
  const squads = () => Math.max(1, Math.ceil(men().length / 10));
  // Men picked with the mouse (a click, a double click for his fireteam, or a box); null
  // means the fireteam or squad chosen with 1, 2, 3 or a card.
  let picked: number[] | null = null;
  const ofTeam = (t: number, sq = squad) => {
    const all = men().slice(sq * 10, sq * 10 + 10);
    return t === 0 ? all.slice(0, 5) : t === 1 ? all.slice(5) : all;
  };
  const selected = () =>
    picked ? picked.filter((i) => men().includes(i)) : platoon ? men() : ofTeam(team);
  const label = () =>
    picked
      ? picked.length === 1
        ? '1 man'
        : `${picked.length} men`
      : platoon
        ? squads() > 1
          ? 'Platoon'
          : 'Squad'
        : squads() > 1
          ? `${['1st', '2nd', '3rd'][squad] ?? `${squad + 1}th`} squad${team < 2 ? `, ${TEAMS[team].toLowerCase()}` : ''}`
          : TEAMS[team];
  const keysHint = () =>
    squads() > 1 ? '1 2 3 squads, again for fireteams, 4 platoon' : '1 A, 2 B, 3 squad';
  const hint = document.createElement('div');
  hint.id = 'hint';
  document.body.appendChild(hint);
  const show = () => {
    hint.innerHTML = mode
      ? `<b>${label()}: ${mode.name}</b>. Right click the point. Esc to cancel.`
      : `<b>${label()}</b> (${keysHint()}; left click or drag a box picks men) · right click move (double: fast, alt: sneak) · ` +
        'H hold · F suppress · T assault · C clear room · B breach · R roof · G fall back · X smoke · WASD pans, Q E turn · Z floors';
    hint.classList.toggle('armed', mode !== null);
  };
  show();

  window.addEventListener('keydown', (e) => {
    if (e.target instanceof HTMLInputElement) return;
    const k = e.key.toLowerCase();
    const n = Number(k);
    if (squads() > 1 && (k === '4' || k === '`')) {
      platoon = true;
      picked = null;
    } else if (squads() > 1 && n >= 1 && n <= squads()) {
      if (!platoon && picked === null && squad === n - 1)
        team = team === 2 ? 0 : team === 0 ? 1 : 2;
      else team = 2;
      squad = n - 1;
      platoon = false;
      picked = null;
    } else if (squads() === 1 && (k === '1' || k === '2' || k === '3')) {
      team = n - 1;
      picked = null;
    } else if (k === 'escape') mode = null;
    else if (k === 'h') {
      send({ type: CMD_HOLD, men: selected(), x: 0, z: 0, level: 0, pace: 0 });
      mode = null;
    } else if (k === 'b' && e.shiftKey) mode = mode === DEMOLITION ? null : DEMOLITION;
    else if (MODES[k]) mode = mode === MODES[k] ? null : MODES[k];
    else return;
    show();
  });

  dom.addEventListener('contextmenu', (e) => e.preventDefault());
  dom.addEventListener('pointerdown', (e) => {
    if (e.button !== 2) return;
    const r = dom.getBoundingClientRect();
    ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(ndc, camera);
    const hit = ray.intersectObjects(pickables, true).find((h) => !hidden(h.point));
    if (!hit) return;
    // Step back off a wall toward the camera, then read the level from the height.
    const p = hit.point.clone();
    if (hit.face && Math.abs(hit.face.normal.y) < 0.5) {
      const n = hit.face.normal.clone().transformDirection(hit.object.matrixWorld);
      p.addScaledVector(n, 0.7);
    }
    const level = Math.max(0, Math.min(5, Math.floor((p.y * 1000 + 600) / STOREY)));
    const now = performance.now();
    const at = { x: Math.round(p.x * 1000), z: Math.round(p.z * 1000), level };
    let colour = 0xe8e2c8;
    if (mode === DEMOLITION) {
      send({ type: CMD_BLAST, men: [], ...at, pace: 0, power: DEMOLITION_POWER });
    } else if (mode) {
      // Suppression goes at the exact spot clicked: a window, a doorway, a roof line.
      const exact =
        mode.cmd === CMD_SUPPRESS
          ? {
              x: Math.round(hit.point.x * 1000),
              z: Math.round(hit.point.z * 1000),
              y: Math.round(hit.point.y * 1000),
            }
          : {};
      send({ type: mode.cmd, men: selected(), ...at, ...exact, pace: PACE_RUN });
      colour = mode.colour;
    } else {
      const pace = e.altKey ? PACE_SNEAK : now - lastRight < 350 ? PACE_RUN : PACE_WALK;
      lastRight = now;
      send({ type: CMD_MOVE, men: selected(), ...at, pace });
    }
    mode = null;
    show();
    markerMat.color.setHex(colour);
    marker.position.set(p.x, (level * STOREY) / 1000 + 0.15, p.z);
    marker.visible = true;
    shownAt = now;
  });

  // Left click picks the man under the cursor (double click: his fireteam), left drag a
  // box around men picks them all; shift adds to the pick.
  const box = document.createElement('div');
  box.id = 'pickbox';
  document.body.appendChild(box);
  let downAt: { x: number; y: number } | null = null;
  let lastPick = { id: -1, at: 0 };
  const screenOf = (id: number) => {
    const p = where(id);
    if (!p) return null;
    const v = p
      .clone()
      .setY(p.y + 0.9)
      .project(camera);
    if (v.z > 1) return null;
    const r = dom.getBoundingClientRect();
    return { x: r.left + ((v.x + 1) / 2) * r.width, y: r.top + ((1 - v.y) / 2) * r.height };
  };
  const pick = (ids: number[], add: boolean) => {
    const base = add ? selected() : [];
    picked = [...new Set([...base, ...ids])];
    if (picked.length === 0) picked = null;
    show();
  };
  dom.addEventListener('pointerdown', (e) => {
    if (e.button === 0) downAt = { x: e.clientX, y: e.clientY };
  });
  window.addEventListener('pointermove', (e) => {
    if (!downAt) return;
    const w = Math.abs(e.clientX - downAt.x);
    const h = Math.abs(e.clientY - downAt.y);
    if (w + h < 6) return;
    box.style.display = 'block';
    box.style.left = `${Math.min(e.clientX, downAt.x)}px`;
    box.style.top = `${Math.min(e.clientY, downAt.y)}px`;
    box.style.width = `${w}px`;
    box.style.height = `${h}px`;
  });
  window.addEventListener('pointerup', (e) => {
    if (e.button !== 0 || !downAt) return;
    const a = downAt;
    downAt = null;
    box.style.display = 'none';
    const x0 = Math.min(a.x, e.clientX);
    const x1 = Math.max(a.x, e.clientX);
    const y0 = Math.min(a.y, e.clientY);
    const y1 = Math.max(a.y, e.clientY);
    if (x1 - x0 + (y1 - y0) >= 6) {
      const inside = men().filter((id) => {
        const s = screenOf(id);
        return s !== null && s.x >= x0 && s.x <= x1 && s.y >= y0 && s.y <= y1;
      });
      if (inside.length > 0) pick(inside, e.shiftKey);
      return;
    }
    // A click: the nearest of your men within reach of the cursor.
    let best = -1;
    let bestD = 30;
    for (const id of men()) {
      const s = screenOf(id);
      if (!s) continue;
      const d = Math.hypot(s.x - e.clientX, s.y - e.clientY);
      if (d < bestD) [best, bestD] = [id, d];
    }
    if (best < 0) return;
    const now = performance.now();
    if (lastPick.id === best && now - lastPick.at < 400) {
      const at = men().indexOf(best);
      const t = at % 10 < 5 ? 0 : 1;
      if (e.shiftKey) pick(ofTeam(t, Math.trunc(at / 10)), true);
      else {
        team = t;
        squad = Math.trunc(at / 10);
        platoon = false;
        picked = null;
        show();
      }
    } else pick([best], e.shiftKey);
    lastPick = { id: best, at: now };
  });

  return {
    marker,
    team: () => (picked ? -1 : platoon ? PLATOON : squad * 3 + team),
    setTeam(code) {
      if (code === PLATOON) platoon = true;
      else {
        const sq = Math.trunc(code / 3);
        const t = code % 3;
        team = picked === null && !platoon && squad === sq && team === t ? 2 : t;
        squad = sq;
        platoon = false;
      }
      picked = null;
      show();
    },
    selected,
    tick(now) {
      if (marker.visible && now - shownAt > 1500) marker.visible = false;
    },
  };
}
