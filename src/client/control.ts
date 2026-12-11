import { stagingArea } from './apron';
import * as THREE from 'three/webgpu';
import { chapters, priority } from '../sim/campaign';
import type { GameMap } from '../sim/map';
import { TICK_RATE } from '../sim/world';
import type { Snapshot } from '../worker/protocol';
import type { StructureView } from './structures';
import type { Terrain } from './terrain';
import type { RtsCamera } from './camera';

export function controlPanel(
  i: number,
  map: GameMap,
  structures: StructureView,
  terrain: Terrain,
  rts: RtsCamera,
  scene: THREE.Scene,
  sun: THREE.DirectionalLight,
  dir: THREE.Vector3,
  sendTo: (x: number, z: number, queue: boolean) => void,
) {
  stagingArea(terrain, scene);
  const ch = chapters[i];
  const panel = document.createElement('section');
  panel.id = 'control-race';
  panel.innerHTML = `<header><strong></strong><b>${ch.name} / ${ch.goal}</b><strong></strong></header><div><i></i><i></i></div><footer></footer><small></small>`;
  document.querySelector('#left')?.append(panel);
  const footer = panel.querySelector('footer')!;
  const label = panel.querySelector('small')!;
  const numbers = panel.querySelectorAll('strong');
  const meters = panel.querySelectorAll('i');
  const geo = new THREE.OctahedronGeometry(3);
  const halo = new THREE.RingGeometry(10, 10.65, 48);
  const markers = Array.from({ length: map.townCount }, (_, t) => {
    const { x, z } = structures.townPos(t);
    const button = document.createElement('button');
    button.textContent = String(t + 1);
    button.onclick = () => rts.glideTo(x, z, 165);
    button.oncontextmenu = (e) => {
      e.preventDefault();
      sendTo(x, z, e.shiftKey);
    };
    footer.append(button);
    const mat = new THREE.MeshBasicMaterial({
      transparent: true,
      opacity: 0.86,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const gem = new THREE.Mesh(geo, mat);
    const ring = new THREE.Mesh(halo, mat);
    const y = terrain.heightAt(x, z);
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(x, y + 0.35, z);
    gem.position.set(x, y + 22, z);
    scene.add(gem, ring);
    return { button, gem, ring, y, mat };
  });
  const base = sun.intensity;
  const noon = sun.color.clone();
  const dawn = new THREE.Color(0xff9859);
  const sky = scene.background as THREE.Color;
  const day = sky.clone();
  const haze = new THREE.Color(0xffbb91);
  let last = -1;
  return (s: Snapshot) => {
    if (!s.race) return;
    const time = s.tick / TICK_RATE;
    const sec = Math.floor(time);
    const target = priority(i, sec, markers.length);
    if (i === 0) {
      const t = Math.min(1, time / 260);
      sun.color.copy(dawn).lerp(noon, t);
      sun.intensity = base * (0.8 + 0.2 * t);
      dir.set(-0.78 + 0.23 * t, 0.35 + 0.27 * t, 0.42).normalize();
      sky.copy(haze).lerp(day, t);
      scene.fog?.color.copy(sky);
    }
    markers.forEach(({ gem, ring, y }, t) => {
      gem.position.y = y + 22 + Math.sin(time * 2 + t) * 1.4;
      gem.rotation.y = time;
      gem.scale.setScalar(t === target ? 1.75 : 1);
      ring.scale.setScalar(t === target ? 1.3 + 0.3 * Math.sin(time * 3) : 1);
    });
    if (last === sec) return;
    last = sec;
    const rates = [0, 0];
    markers.forEach(({ button, mat }, t) => {
      const team = s.townOwner[t];
      if (team < 2) rates[team] += 1 + (target === t ? ch.bonus : 0);
      button.style.color = ['#ff6850', '#65b7ff'][team] ?? '#cad4d8';
      button.classList.toggle('priority', target === t);
      mat.color.set(target === t ? '#ffbb39' : button.style.color);
      button.title =
        map.townName[t] +
        ' · ' +
        (['Red', 'Blue'][team] ?? 'Neutral') +
        ' · Click to locate · Right click to send selection';
    });
    s.race.score.forEach((n, k) => {
      numbers[k].textContent = String(n);
      meters[k].style.width = Math.min(100, (100 * n) / ch.goal) + '%';
    });
    label.textContent =
      target < 0
        ? `Red +${rates[0]}/s   ·   Blue +${rates[1]}/s   ·   Right click to deploy`
        : `×${1 + ch.bonus}  ${map.townName[target]}  ·  ${ch.period - (sec % ch.period)}s`;
  };
}
