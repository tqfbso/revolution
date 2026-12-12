import { KIND_INFANTRY } from '../sim/units';
import { plaza } from './plaza';
import { stagingArea } from './apron';
import * as THREE from 'three/webgpu';
import { chapters, groups, price } from '../sim/campaign';
import type { GameMap } from '../sim/map';
import { TICK_RATE } from '../sim/world';
import type { Snapshot } from '../worker/protocol';
import type { StructureView } from './structures';
import type { Terrain } from './terrain';
import type { RtsCamera } from './camera';
import { atmosphere } from './atmosphere';
import { atlas } from './atlas';
import type { UnitView } from './units';

export function controlPanel(
  i: number,
  map: GameMap,
  structures: StructureView,
  terrain: Terrain,
  rts: RtsCamera,
  scene: THREE.Scene,
  sun: THREE.DirectionalLight,
  dir: THREE.Vector3,
  sendTo: (x: number, z: number, q: boolean) => void,
  units: UnitView,
  request: (g: number) => void,
  pause: (p: boolean) => void,
  paused: () => boolean,
) {
  document.body.classList.add('campaign');
  stagingArea(terrain, scene);
  const ch = chapters[i],
    plan = atlas(map, units, rts, pause, paused, sendTo);
  if (i === 0) plaza(terrain, scene, ch.route);
  const entry = document.createElement('dialog');
  entry.id = 'take-command';
  entry.innerHTML = `<small>OPERATION 0${i + 1} &nbsp; / &nbsp; ${ch.name} &nbsp; / &nbsp; PAUSED</small><h2>${map.townName[ch.route[0]]}</h2><p>You command red. Outnumber blue inside the ring for ${ch.goal} seconds. Win two fronts.</p><section>${groups
    .slice(0, 2)
    .map((g) => `<button>Call ${g.name} · ${g.cost}<span>${g.detail}</span></button>`)
    .join('')}<button>Take command<span>Save all 80 reserves</span></button></section>`;
  document.body.append(entry);
  entry.addEventListener('cancel', (e) => e.preventDefault());
  window.addEventListener(
    'keydown',
    (e) => {
      if (entry.open) e.stopImmediatePropagation();
    },
    true,
  );
  entry.querySelectorAll('button').forEach(
    (btn, k) =>
      (btn.onclick = () => {
        if (k < 2) request(k);
        entry.close();
        pause(false);
      }),
  );
  const panel = document.createElement('section');
  panel.id = 'control-race';
  panel.innerHTML = `<header><strong>0</strong><b>First to ${ch.goal}</b><strong>0</strong></header><div><i></i><i></i></div>
 <button id="locate"></button><small></small><aside></aside>
 <article>${groups.map((group, n) => `<button data-pack="${n}" title="${group.detail}">${group.name}<em>${group.cost}</em></button>`).join('')}</article>
 <nav><button id="plan">Tab · Plan</button><button id="base">HQ</button><button id="cinema">F2 · Cinema</button></nav><button id="boots">Follow squad · F3</button>`;
  document.querySelector('#left')!.append(panel);
  const flash = document.createElement('section');
  flash.id = 'round-flash';
  document.body.append(flash);
  const label = panel.querySelector('small')!,
    numbers = panel.querySelectorAll('strong'),
    meters = panel.querySelectorAll('i');
  const locate = panel.querySelector<HTMLButtonElement>('#locate')!;
  const reserve = panel.querySelector('aside')!;
  const packs = panel.querySelectorAll<HTMLButtonElement>('[data-pack]');
  packs.forEach((btn, k) => (btn.onclick = () => request(k)));
  let target = ch.route[0],
    round = -1,
    last = -1;
  function jump() {
    const { x, z } = structures.townPos(target);
    rts.glideTo(x, z, 165);
  }
  locate.onclick = jump;
  locate.title = 'Click to focus · Right click to send your selection';
  locate.oncontextmenu = (e) => {
    e.preventDefault();
    const { x, z } = structures.townPos(target);
    sendTo(x, z, e.shiftKey);
  };
  panel.querySelector<HTMLButtonElement>('#base')!.onclick = () =>
    rts.glideTo(map.startX[0] * 4 + 19, map.startY[0] * 4 + 17, 110);
  panel.querySelector<HTMLButtonElement>('#plan')!.onclick = plan.toggle;
  let riding = -1,
    generation = -1;
  function available(id: number) {
    return (
      id >= 0 &&
      units.isAlive(id) &&
      units.teamOf(id) === 0 &&
      units.kindOf(id) === KIND_INFANTRY &&
      units.insideOf(id) < 0
    );
  }
  function follow() {
    if (rts.following) {
      cinema();
      return;
    }
    const p = structures.townPos(target);
    let best = Infinity;
    riding = -1;
    for (let k = 0; k < units.count; k++)
      if (available(k)) {
        const d =
          Math.hypot(units.renderPos[k * 3] - p.x, units.renderPos[k * 3 + 2] - p.z) -
          (units.selected[k] ? 2000 : 0);
        if (d < best) {
          riding = k;
          best = d;
        }
      }
    if (riding < 0) {
      label.textContent = 'No infantry in the open';
      return;
    }
    generation = units.gen[riding];
    const x = units.renderPos[riding * 3],
      z = units.renderPos[riding * 3 + 2];
    rts.look(x, z, 2.8, Math.atan2(x - p.x, z - p.z) + 0.45);
    rts.cinema = rts.following = true;
    document.body.classList.add('cinema');
    exit.textContent = 'Q / E to orbit   ·   F3 to return';
  }
  panel.querySelector<HTMLButtonElement>('#boots')!.onclick = follow;
  function cinema() {
    rts.following = false;
    riding = -1;
    exit.textContent = 'F2  /  Return to command';

    rts.cinema = !rts.cinema;
    document.body.classList.toggle('cinema', rts.cinema);
    if (rts.cinema) {
      const p = units.centreOf(units.selectedIds()) ?? structures.townPos(target);
      rts.glideTo(p.x, p.z, 114);
    } else jump();
  }
  panel.querySelector<HTMLButtonElement>('#cinema')!.onclick = cinema;
  const exit = document.createElement('button');
  exit.id = 'exit-cinema';
  exit.textContent = 'F2  /  Return to command';
  exit.onclick = cinema;
  document.body.append(exit);
  window.addEventListener('keydown', (e) => {
    if (e.code === 'F3' && !e.repeat && !plan.isOpen()) {
      e.preventDefault();
      follow();
    }
    if (e.code === 'F2' && !e.repeat) {
      e.preventDefault();
      cinema();
    }
  });
  const fx = atmosphere(scene, terrain, rts, i === 2, structures);
  const ring = new THREE.Mesh(
    new THREE.RingGeometry(0.99, 1, 128),
    new THREE.MeshBasicMaterial({
      transparent: true,
      opacity: 0.8,
      depthWrite: false,
      side: THREE.DoubleSide,
    }),
  );
  ring.rotation.x = -Math.PI / 2;
  scene.add(ring);
  const base = sun.intensity,
    noon = sun.color.clone(),
    dawn = new THREE.Color(0xffad79);
  const sky = scene.background as THREE.Color,
    day = sky.clone(),
    haze = new THREE.Color(0xffbd90);
  let flashTimer = 0;
  function record(s: Snapshot) {
    if (!s.race) return;
    plan.record(s);
    const a = s.race,
      time = s.tick / TICK_RATE,
      sec = Math.floor(time);
    if (a.winner >= 0 && rts.cinema) cinema();
    if (i === 0) {
      const t = Math.min(1, time / 260);
      sun.color.copy(dawn).lerp(noon, t);
      sun.intensity = base * (0.96 + 0.04 * t);
      dir.set(-0.78 + 0.23 * t, 0.44 + 0.18 * t, 0.42).normalize();
      sky.copy(haze).lerp(day, t);
      scene.fog?.color.copy(sky);
    }
    if (round !== a.round) {
      target = a.target;
      if (round !== -1 && !rts.following) jump();
      round = a.round;
      const p = structures.townPos(target);
      ring.position.set(p.x, terrain.heightAt(p.x, p.z) + 0.3, p.z);
      ring.scale.setScalar(map.townR[target] / 1024);
      flash.innerHTML = `<small>${round === 0 ? ch.name : a.victories.at(-1) === 0 ? 'District secured' : 'District lost'} &nbsp; / &nbsp; FRONT 0${round + 1}</small><strong>${map.townName[target]}</strong>Outnumber blue for ${ch.goal} seconds · Win two fronts`;
      flash.hidden = round === 0;
      if (round === 0) entry.showModal();
      clearTimeout(flashTimer);
      flashTimer = window.setTimeout(() => (flash.hidden = true), 5200);
    }
    if (i === 2) sun.intensity = base * (a.outage ? 0.35 : 1);
    if (i === 1) {
      const phase = time % 23;
      sun.intensity =
        base * (1 + Math.exp(-phase * 8) * 4 + Math.exp(-Math.abs(phase - 0.27) * 15) * 3);
    }
    if (last === sec) return;
    last = sec;
    const [r, b] = a.presence;
    const red = a.victories.filter((v) => v === 0).length;
    panel.querySelector('b')!.textContent = `${red} ◆ ${ch.goal} SEC ◆ ${a.victories.length - red}`;
    ring.material.color.set(r === b ? 0xffc069 : r > b ? 0xff6347 : 0x62baff);
    locate.textContent = `◎  ${map.townName[target]}  /  ${r} vs ${b}`;
    label.textContent = `${!a.contact ? 'Closing in' : r === b ? 'Contested' : r > b ? 'Red scoring' : 'Blue scoring'}  ·  Blue wave in ${a.wave}s`;
    reserve.textContent = `${a.outage ? 'BLACKOUT' : 'RESERVES'}  ${Math.floor(a.reserve)}  /  +${a.income} per sec ${a.delay ? '· ' + a.delay + 's' : ''}`;
    packs.forEach((btn, k) => {
      const cost = price(i, k, a.last);
      btn.querySelector('em')!.textContent = String(cost);
      btn.disabled = a.reserve < cost || a.delay > 0 || a.winner !== -1;
    });
    a.score.forEach((n, k) => {
      numbers[k].textContent = String(n);
      meters[k].style.width = (100 * n) / ch.goal + '%';
    });
  }
  return {
    record,
    followFrame: () => {
      if (!rts.following) return;
      if (!available(riding) || generation !== units.gen[riding]) {
        cinema();
        return;
      }
      rts.moveTo(units.renderPos[riding * 3], units.renderPos[riding * 3 + 2]);
    },
    target: () => target,
    planning: plan.isOpen,
    draw: (time: number) => {
      ring.visible = !rts.cinema;
      fx(time, target);
    },
  };
}
