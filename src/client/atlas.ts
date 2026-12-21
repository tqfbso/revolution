import { CELL_COUNT, MAP_CELLS, MAP_SIZE, type GameMap } from '../sim/map';
import type { Snapshot } from '../worker/protocol';
import type { UnitView } from './units';
import { TICK_RATE } from '../sim/world';
import { KIND_TRUCK } from '../sim/units';
import type { RtsCamera } from './camera';

type Point = { x: number; z: number };
type Frame = { second: number; units: number[]; owners: Uint8Array; target: number };
/** The plan is drawn a pixel to the unit; marks grow with the map so that they read the same. */
const S = MAP_SIZE / 1024;
const colours = ['#ff6951', '#4aaaff'];
// Store only what was on the commander's map. No simulation rollback or hidden opponents.
export function atlas(
  map: GameMap,
  units: UnitView,
  rts: RtsCamera,
  pause: (flag: boolean) => void,
  paused: () => boolean,
  send: (x: number, z: number, q: boolean) => void,
) {
  const root = document.createElement('dialog');
  root.id = 'atlas';
  root.innerHTML = `<aside><small>COMMAND VIEW &nbsp; / &nbsp; PAUSED</small><h2>Battle plan</h2><p>Click a red group to select nearby units. Draw a route across the map, then commit to issue orders.</p><output></output><button id="commit">Commit route →</button><button id="undo">Clear route</button><hr><b>Field history</b><p>Review the last 90 seconds. Slide right to return to planning.</p><input aria-label="Field history" type="range" min="0" max="0"><time></time><button id="leave">Return to field &nbsp; Esc</button></aside><canvas width="${MAP_SIZE}" height="${MAP_SIZE}"></canvas>`;
  document.body.append(root);
  const canvas = root.querySelector('canvas')!,
    c = canvas.getContext('2d')!;
  const slider = root.querySelector('input')!;
  const frames: Frame[] = [];
  const base = document.createElement('canvas');
  base.width = base.height = MAP_SIZE;
  const g = base.getContext('2d')!;
  for (let k = 0; k < CELL_COUNT; k++) {
    g.fillStyle =
      ['#142431', '#21433e', '#07131e', '#35454c', '#14415b', '#324553', '#7a898c', '#5b504b'][
        map.type[k]
      ] ?? '#354554';
    g.fillRect((k % MAP_CELLS) * 4, Math.floor(k / MAP_CELLS) * 4, 4, 4);
  }
  for (let n = 0; n < map.structCount; n++) {
    const x = map.sX[n] * 4,
      z = map.sY[n] * 4;
    g.fillStyle = '#09121c';
    g.fillRect(x + 2, z + 3, map.sW[n] * 4, map.sH[n] * 4);
    g.fillStyle = '#425869';
    g.fillRect(x, z, map.sW[n] * 4 - 1, map.sH[n] * 4 - 1);
  }
  for (let k = 0; k < MAP_SIZE; k += MAP_SIZE / 8) {
    g.fillStyle = '#c9edff25';
    g.fillRect(k, 0, S, MAP_SIZE);
    g.fillRect(0, k, MAP_SIZE, S);
  }
  let resume = false;
  let line: Point[] = [];
  let drawing = false;
  const commit = root.querySelector<HTMLButtonElement>('#commit')!;
  function draw() {
    const f = frames[+slider.value];
    if (!f) return;
    const live = f === frames.at(-1);
    c.drawImage(base, 0, 0);
    function dot(x: number, y: number, r: number, ink: string) {
      c.beginPath();
      c.arc(x, y, r, 0, Math.PI * 2);
      c.fillStyle = ink;
      c.fill();
    }
    for (let i = 0; i < map.townCount; i++) {
      const x = map.townX[i] / 1024,
        y = map.townY[i] / 1024;
      const ink = i === f.target ? '#ffbf53' : (colours[f.owners[i]] ?? '#afc7d5');
      dot(x, y, map.townR[i] / 1024, ink + '25');
      c.strokeStyle = ink;
      c.lineWidth = 2 * S;
      c.stroke();
      c.textAlign = 'center';
      c.font = `bold ${16 * S}px Inter`;
      c.lineWidth = 5 * S;
      c.strokeStyle = '#081421';
      c.strokeText(map.townName[i], x, y - 24 * S);
      c.fillStyle = ink;
      c.fillText(map.townName[i], x, y - 24 * S);
    }
    for (let j = 0; j < f.units.length; j += 4) {
      const [id, x, z, team] = f.units.slice(j, j + 4);
      dot(
        x,
        z,
        (live && units.selected[id] ? 8 : 6) * S,
        live && units.selected[id] ? 'white' : '#07101a',
      );
      dot(x, z, 4 * S, colours[team]);
    }
    if (live && line.length) {
      c.beginPath();
      for (const p of line) c.lineTo(p.x, p.z);
      c.lineWidth = 4 * S;
      c.strokeStyle = '#ffcf74';
      c.stroke();
      for (const p of line) dot(p.x, p.z, 6 * S, '#ffcf74');
    }
    root.querySelector('output')!.textContent = live
      ? units.selectedCount + ' selected · ' + line.length + ' stops'
      : 'History · read only';
    root.querySelector('time')!.textContent = live
      ? 'LIVE'
      : frames.at(-1)!.second - f.second + ' seconds ago';
    commit.disabled = !live || !line.length || !units.selectedCount;
  }
  function toggle() {
    if (root.open) {
      root.close();
      return;
    }
    if (!frames.length || document.body.classList.contains('ending')) return;
    resume = !paused();
    pause(true);
    root.showModal();
    line = [];
    slider.max = String(frames.length - 1);
    slider.value = slider.max;
    draw();
  }
  root.onclose = () => {
    drawing = false;
    if (resume) pause(false);
  };
  root.querySelector('#leave')!.addEventListener('click', () => root.close());
  root.querySelector('#undo')!.addEventListener('click', () => {
    line = [];
    draw();
  });
  commit.onclick = () => {
    line.forEach((p, i) => send(p.x, p.z, i > 0));
    root.close();
  };
  slider.oninput = draw;
  function point(e: PointerEvent) {
    const rect = canvas.getBoundingClientRect();
    const scale = (n: number) => Math.max(0, Math.min(MAP_SIZE - 1, (n * MAP_SIZE) / rect.width));
    return { x: scale(e.clientX - rect.left), z: scale(e.clientY - rect.top) };
  }
  canvas.onpointerdown = (e) => {
    if (+slider.value !== frames.length - 1) return;
    const p = point(e),
      ids: number[] = [];
    const list = frames.at(-1)!.units;
    for (let j = 0; j < list.length; j += 4) {
      const id = list[j];
      if (
        units.isMine(id) &&
        units.kindOf(id) !== KIND_TRUCK &&
        Math.hypot(list[j + 1] - p.x, list[j + 2] - p.z) < 55 * S
      )
        ids.push(id);
    }
    if (ids.length) units.setSelected(ids, e.shiftKey);
    else if (!units.selectedCount) {
      rts.glideTo(p.x, p.z, 160);
      root.close();
      return;
    }
    drawing = true;
    canvas.setPointerCapture(e.pointerId);
    line = ids.length ? [] : [p];
    draw();
  };
  canvas.onpointermove = (e) => {
    if (!drawing || line.length >= 8) return;
    const p = point(e),
      q = line.at(-1);
    if (!q || Math.hypot(q.x - p.x, q.z - p.z) > 48 * S) {
      line.push(p);
      draw();
    }
  };
  canvas.onpointerup = canvas.onpointercancel = () => {
    drawing = false;
  };
  window.addEventListener(
    'keydown',
    (e) => {
      if (e.code === 'Tab' && !e.repeat && !root.open) {
        e.preventDefault();
        toggle();
        return;
      }
      if (root.open) e.stopImmediatePropagation();
    },
    true,
  );
  function record(s: Snapshot) {
    const second = Math.floor(s.tick / TICK_RATE);
    if (root.open || !s.race || second === frames.at(-1)?.second) return;
    const list: number[] = [];
    for (let j = 0; j < s.count; j++) {
      if (units.isMine(j) || units.isTargetable(j))
        list.push(j, s.positions[2 * j], s.positions[2 * j + 1], units.teamOf(j));
    }
    frames.push({ second, units: list, owners: s.townOwner.slice(), target: s.race.target });
    if (frames.length > 91) frames.shift();
  }
  return { record, toggle, isOpen: () => root.open };
}
