// Giving orders. 1, 2 and 3 pick fireteam A, fireteam B or the whole squad. Right click on
// the ground, a floor or a roof moves them there (double right click: move fast; alt +
// right click: sneak). A key arms an order and the next right click gives its point:
// F suppress, A assault, C clear the room, B breach the wall, R up to the roof, G fall back,
// S throw smoke. H holds at once. Shift + B sets off a demolition charge where you click (a
// test of destruction, not an order). Esc disarms. Left drag pans, shift or cmd + left drag
// turns the camera, the wheel zooms.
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
  a: { cmd: CMD_ASSAULT, name: 'Assault', colour: 0xd08a5a },
  c: { cmd: CMD_CLEAR, name: 'Clear room', colour: 0xd08a5a },
  b: { cmd: CMD_BREACH, name: 'Breach', colour: 0xc8a070 },
  r: { cmd: CMD_ROOF, name: 'To the roof', colour: 0xe8e2c8 },
  g: { cmd: CMD_FALLBACK, name: 'Fall back', colour: 0xa8b4c0 },
  s: { cmd: CMD_SMOKE, name: 'Smoke', colour: 0xc9c7c0 },
};
const DEMOLITION = { cmd: CMD_BLAST, name: 'Demolition charge', colour: 0xc8a070 };
const TEAMS = ['Fireteam A', 'Fireteam B', 'Squad'];

export interface Orders {
  marker: THREE.Object3D;
  /** which of the player's men are selected: 0 fireteam A, 1 fireteam B, 2 the squad */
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
  const hint = document.createElement('div');
  hint.id = 'hint';
  document.body.appendChild(hint);
  const show = () => {
    hint.innerHTML = mode
      ? `<b>${TEAMS[team]}: ${mode.name}</b>. Right click the point. Esc to cancel.`
      : `<b>${TEAMS[team]}</b> (1 A, 2 B, 3 squad) · right click move (double: fast, alt: sneak) · ` +
        'H hold · F suppress · A assault · C clear room · B breach · R roof · G fall back · S smoke';
    hint.classList.toggle('armed', mode !== null);
  };
  show();
  const selected = () => {
    const all = men();
    return team === 0 ? all.slice(0, 5) : team === 1 ? all.slice(5) : all;
  };

  window.addEventListener('keydown', (e) => {
    if (e.target instanceof HTMLInputElement) return;
    const k = e.key.toLowerCase();
    if (k === '1' || k === '2' || k === '3') team = Number(k) - 1;
    else if (k === 'escape') mode = null;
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
    const hit = ray.intersectObjects(pickables, true)[0];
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

  return {
    marker,
    team: () => team,
    setTeam(t) {
      team = team === t ? 2 : t;
      show();
    },
    selected,
    tick(now) {
      if (marker.visible && now - shownAt > 1500) marker.visible = false;
    },
  };
}
