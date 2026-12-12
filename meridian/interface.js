/* global document, window, performance, innerWidth, innerHeight, location */
import * as T from 'three';
import { clamp, bases, inside, distance } from './district.js';
const ui = document.querySelector('#hud');
const paths = {
  guard: 'M12 2l9 4v5q0 7-9 11-9-4-9-11V6z M8 10l4-2 4 2m-8 4 4-2 4 2',
  rescue: 'M9 3h6v6h6v6h-6v6H9v-6H3V9h6z',
  squad: 'M2 15l10-6 10 6M2 21l10-6 10 6M2 9l10-6 10 6',
  plus: 'M12 4v16M4 12h16',
  eye: 'M2 12q10-15 20 0-10 15-20 0 M15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0',
  home: 'M3 11l9-8 9 8v10H3z M9 21v-8h6v8',
  group: 'M12 9a3 3 0 1 0 0-6 3 3 0 1 0 0 6M6 20v-4q6-8 12 0v4M2 18v-5l4-2M22 18v-5l-4-2',
  coin: 'M3 7l9-5 9 5v10l-9 5-9-5z M7 9l5 3 5-3 M12 12v6',
  sound: 'M3 9h4l5-5v16l-5-5H3z M16 9q3 3 0 6M19 6q6 6 0 12',
  play: 'M6 3v18l15-9z',
  pause: 'M8 4v16M16 4v16',
  map: 'M2 5l7-3 6 3 7-3v17l-7 3-6-3-7 3z M9 2v17 M15 5v17',
};
const icon = (n) => '<svg viewBox="0 0 24 24"><path d="' + paths[n] + '"/></svg>';
const $ = (s) => ui.querySelector(s),
  clock = (t) => Math.floor(t / 60) + ':' + String(Math.floor(t % 60)).padStart(2, '0');
const sideColor = ['#ff644f', '#54b4ff', '#ffe2a5'];
function soundscape() {
  let audio, buffer;
  return (pitch = 180, volume = 0.1, length = 0.13) => {
    const A = window.AudioContext || window.webkitAudioContext;
    if (!A) return;
    if (!audio) {
      audio = new A();
      buffer = audio.createBuffer(1, audio.sampleRate * 2, audio.sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    }
    if (audio.state === 'suspended') audio.resume();
    const src = audio.createBufferSource(),
      filter = audio.createBiquadFilter(),
      gain = audio.createGain();
    src.buffer = buffer;
    filter.type = 'lowpass';
    filter.frequency.value = pitch;
    filter.Q.value = 2;
    gain.gain.setValueAtTime(volume, audio.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, audio.currentTime + length);
    src.connect(filter).connect(gain).connect(audio.destination);
    src.start();
    src.stop(audio.currentTime + length);
  };
}
export function command(game, view, camera, scene, canvas) {
  ui.innerHTML = `
 <header><div class="logo"><i></i><b>REVOLUTION <em>II</em></b><small>MERIDIAN &nbsp; / &nbsp; CLOCK SQUARE</small></div>
 <section id="score"><b id="red">0</b><div><small>CONTROL &nbsp; / &nbsp; 120</small><div id="rail"><i></i><i></i></div><span id="timer">3:00</span></div><b id="blue">0</b></section>
 <nav><button id="mute" title="Sound" aria-label="Toggle sound">${icon('sound')}</button><button id="help" title="Briefing">?</button><button id="pace">1×</button><button id="play">▶</button></nav></header>
 <div id="readout"><span>${icon('group')}<b id="saved"></b> SAFE</span><span>${icon('coin')}<b id="cash"></b> SUPPLY</span></div>
 <div id="points"></div><div id="tokens"></div><div id="doors"></div>
 <div id="note"></div><button id="aid"></button>
 <footer>
 <div id="hint"></div>
 <div id="controls">
 <div id="squads"></div>
 <button id="reserve">${icon('plus')}<span>Reserve <small>55 SUPPLY</small></span></button>
 <div id="camera"><button id="follow" title="Follow squad · F">${icon('eye')} Follow</button><button id="base" title="Withdraw to recover · R">${icon('home')} Recover</button><button id="overview" title="Reset camera · M">${icon('map')} Map</button></div>
 </div></footer>
 <button id="back">← &nbsp; Command view &nbsp; · &nbsp; F</button>
 <div id="sheet" hidden><article></article></div>`;
  const keys = new Set(),
    plane = new T.Plane(new T.Vector3(0, 1, 0), 0),
    ray = new T.Raycaster();
  const v = new T.Vector3(),
    clip = new T.Vector3();
  const node = (id, txt, action) => {
    const el = document.createElement('button');
    el.innerHTML = txt;
    el.onclick = action;
    $(id).append(el);
    return el;
  };
  const ring = (radius, c, opacity) => {
    const m = new T.Mesh(
      new T.RingGeometry(radius - 0.088, radius, 96),
      new T.MeshBasicMaterial({
        color: c,
        transparent: true,
        opacity,
        side: T.DoubleSide,
        depthWrite: false,
      }),
    );
    m.rotation.x = -Math.PI * 0.5;
    scene.add(m);
    return m;
  };
  const selection = ring(2, 0xffbc6a, 1);
  const track = new T.BufferGeometry();
  track.setAttribute('position', new T.BufferAttribute(new Float32Array(1024 * 3), 3));
  track.setAttribute('lineDistance', new T.BufferAttribute(new Float32Array(1024), 1));
  const guide = new T.Line(
    track,
    new T.LineDashedMaterial({ color: 0xffdb8b, dashSize: 0.59, gapSize: 0.42 }),
  );
  guide.frustumCulled = false;
  scene.add(guide);
  const tone = soundscape();
  let selected = 0,
    follow = false,
    started = false,
    paused = true,
    rate = 1,
    mute = false,
    notice = '',
    until = 0,
    focus = -1;
  const get = () => game.squads[selected];
  const say = (text) => {
    notice = text;
    until = performance.now() + 2600;
  };
  function run() {
    paused = false;
    started = true;
    if (!mute) tone(470, 0.18);
  }
  function map() {
    follow = false;
    Object.assign(view, { x: 0, z: 0, angle: 0.145, r: widthRadius() });
  }
  function widthRadius() {
    return clamp(99 / camera.aspect, 55, 104);
  }
  map();
  function select(s) {
    if (!s || s.hp <= 0) return;
    selected = s.id;
    focus = -1;
    if (!mute) tone(1050, 0.052);
  }
  function order(p, h = -1) {
    const s = get();
    if (!s || s.hp <= 0) return say('Call a reserve to return to action');
    if (h >= 0 && game.houses[h].fallen) return say('Blocked by rubble');
    game.order(s, p, h);
    focus = h;
    if (!started) run();
    say(s.name + ' → ' + (h >= 0 ? game.houses[h].name : p.name || 'Move'));
    if (!mute) tone(630, 0.13);
  }
  function toggle() {
    if (!follow && get()?.hp > 0) {
      follow = true;
      if (!started) run();
    } else map();
  }
  $('#play').onclick = () => {
    if (paused) run();
    else paused = true;
  };
  $('#mute').onclick = () => {
    mute = !mute;
    $('#mute').classList.toggle('off', mute);
    if (!mute) tone();
  };
  $('#pace').onclick = () => {
    rate = rate === 1 ? 0.5 : rate === 0.5 ? 2 : 1;
    $('#pace').textContent = rate + '×';
  };
  $('#reserve').onclick = () => {
    const s = game.deploy();
    if (s) {
      select(s);
      if (!started) run();
    } else say('Need 55 supply and a free squad slot');
  };
  $('#overview').onclick = map;
  $('#base').onclick = () => order({ ...bases[0], name: 'South Gate' });
  $('#back').onclick = $('#follow').onclick = toggle;
  let aidTarget;
  $('#aid').onclick = () => {
    if (game.stabilise(aidTarget)) {
      if (!mute) tone(325, 0.22);
    } else say('Need 25 supply');
  };
  const labels = game.sites.map((p, i) => {
    const el = node('#points', '<b>' + 'ABC'[i] + '</b><span>' + p.name + '<i></i></span>', () =>
      order(p),
    );
    const disk = ring(7.6, 0xffffee, 0.32);
    disk.position.set(p.x, 0.207, p.z);
    return { el, disk };
  });
  const doors = game.houses.map((h) =>
    node('#doors', icon('home') + '<span></span>', () => order(h.door, h.id)),
  );
  const badges = [],
    cards = [];
  function add(s) {
    const el = node('#tokens', '<b>' + (s.side ? '◆' : s.rank + 1) + '</b><i></i>', () =>
      s.side ? order({ x: s.x, z: s.z, name: 'Advance' }) : select(s),
    );
    badges.push(el);
    if (!s.side) {
      const card = node(
        '#squads',
        '<small>' +
          (s.rank + 1) +
          '</small>' +
          icon(['squad', 'guard', 'rescue'][s.rank] || 'guard') +
          '<span>' +
          s.name +
          '<small></small></span><i></i>',
        () => select(s),
      );
      card.ondblclick = () => {
        select(s);
        view.x = s.x;
        view.z = s.z;
        view.r = 20;
      };
      cards[s.id] = card;
    }
  }
  const sheet = $('#sheet');
  window.addEventListener('resize', () => {
    if (!started) map();
  });
  let resume = false;
  function panel(end = false) {
    resume = !paused;
    paused = true;
    sheet.hidden = false;
    $('article').innerHTML = end
      ? `<small>MERIDIAN &nbsp; / &nbsp; AFTER ACTION</small><h1>${['District secured', 'District lost', 'Stalemate'][game.winner]}</h1><p>Red ${Math.floor(game.score[0])} &nbsp; · &nbsp; Blue ${Math.floor(game.score[1])} &nbsp; · &nbsp; ${clock(game.time)}</p><p>${game.saved} evacuated · ${game.lost} lost · ${20 - game.saved - game.lost} stranded<br>${game.rubble.length} buildings collapsed</p><button id="again">Play again</button>`
      : `<small>MERIDIAN &nbsp; / &nbsp; FIELD NOTES</small><h1>Hold the square</h1><p>Command Red. Each uncontested site you control earns a point per second. Reach 120 or lead at three minutes. Capture by keeping more strength inside the ring.</p><p>Choose a squad, then click a street, site or house icon. Buildings offer shelter until they collapse. Spend 25 supply to restore 48 integrity to the most damaged building. Low morale triggers withdrawal. Recover at South Gate and redirect the squad when ready.</p><p>Stay near civilians to speed evacuation. Rescue is fastest. Each survivor adds 2 supply. Call reserves for 55.</p><p>Drag to pan · Scroll to zoom · Q / E orbit · F follow · M map · Space pause · 1–5 select · R recover</p><button id="resume">Return</button> <button id="again">Restart</button>`;
    $('#again').onclick = () => location.reload();
    if (!end)
      $('#resume').onclick = () => {
        sheet.hidden = true;
        paused = !resume;
      };
  }
  $('#help').onclick = () => panel();
  function ground(x, y) {
    ray.setFromCamera({ x: (x / innerWidth) * 2 - 1, y: 1 - (y / innerHeight) * 2 }, camera);
    const hit = ray.ray.intersectPlane(plane, v);
    return hit ? { x: v.x, z: v.z } : null;
  }
  let drag = null;
  canvas.oncontextmenu = (e) => e.preventDefault();
  canvas.onpointerdown = (e) => {
    canvas.setPointerCapture(e.pointerId);
    drag = {
      x: e.clientX,
      y: e.clientY,
      last: e.clientX,
      origin: ground(e.clientX, e.clientY),
      moved: false,
    };
  };
  canvas.onpointermove = (e) => {
    if (!drag) return;
    const x = e.clientX,
      y = e.clientY;
    if (Math.hypot(x - drag.x, y - drag.y) > 5) drag.moved = true;
    if (!drag.moved) return;
    if (follow || e.buttons === 2) view.angle -= (x - drag.last) * 0.007;
    else {
      const p = ground(x, y);
      if (p && drag.origin) {
        view.x = clamp(view.x + drag.origin.x - p.x, -42, 42);
        view.z = clamp(view.z + drag.origin.z - p.z, -35, 35);
      }
    }
    drag.origin = ground(x, y);
    drag.last = x;
  };
  canvas.onpointercancel = () => (drag = null);
  canvas.onpointerup = (e) => {
    const p = ground(e.clientX, e.clientY),
      click = drag && !drag.moved;
    drag = null;
    if (!click || !p || follow) return;
    const ally = game.squads.find((s) => s.hp > 0 && !s.side && distance(s, p) < 1.85);
    const h = game.houses.find((h) => inside(p, h));
    if (ally && e.button !== 2) select(ally);
    else if (h) order(h.door, h.id);
    else order(game.sites.find((s) => distance(s, p) < 3.2) || p);
  };
  canvas.onwheel = (e) => {
    e.preventDefault();
    const p = ground(e.clientX, e.clientY);
    const ratio = Math.exp(clamp(e.deltaY, -125, 125) * 0.0018);
    if (follow) {
      view.close = clamp(view.close * ratio, 2.5, 15);
      return;
    }
    if (p && ratio < 1) {
      view.x += (p.x - view.x) * (1 - ratio);
      view.z += (p.z - view.z) * (1 - ratio);
    }
    view.r = clamp(view.r * ratio, 3, 110);
  };
  window.addEventListener('keydown', (e) => {
    if (!sheet.hidden) {
      if (e.code === 'Escape') $('#resume')?.click();
      return;
    }
    keys.add(e.code);
    if (e.repeat) return;
    if (e.code === 'Space') {
      e.preventDefault();
      $('#play').click();
    }
    if (e.code === 'KeyF') toggle();
    if (e.code === 'KeyM' || e.code === 'Escape') map();
    if (e.code === 'KeyR') $('#base').click();
    if (+e.key > 0) select(game.squads.find((s) => !s.side && s.rank === +e.key - 1 && s.hp > 0));
  });
  window.addEventListener('keyup', (e) => keys.delete(e.code));
  window.addEventListener('blur', () => keys.clear());
  function locate(el, p, y, offset = 0) {
    clip.set(p.x, y, p.z).project(camera);
    el.hidden = clip.z > 1 || clip.z < 0 || Math.abs(clip.x) > 0.99 || Math.abs(clip.y) > 0.98;
    el.style.left = (clip.x * 0.5 + 0.5) * 100 + '%';
    el.style.top = (0.5 - clip.y * 0.5) * innerHeight + offset + 'px';
  }
  function handle(e) {
    if (e.text) say(e.text);
    if (mute) return;
    if (e.type === 'fall') tone(117, 1.45, 1.6);
    if (e.type === 'clash') tone(260 + Math.random() * 260, 0.16, 0.29);
    if (e.type === 'impact') tone(151, 0.89, 1);
    if (e.type === 'capture') tone(820, 0.1, 0.3);
  }
  function before(dt) {
    if (game.winner >= 0 && sheet.hidden) panel(true);
    if (!get()?.hp) {
      const a = game.squads.find((s) => !s.side && s.hp);
      if (a) select(a);
      else if (follow) map();
    }
    view.angle += dt * 1.35 * (keys.has('KeyE') - keys.has('KeyQ'));
    if (follow) {
      view.x = get().x;
      view.z = get().z + (get().inside >= 0 ? Math.sign(get().z) * 4.4 : 0);
      view.r = view.close;
    } else {
      const dz = keys.has('KeyS') - keys.has('KeyW'),
        dx = keys.has('KeyD') - keys.has('KeyA');
      view.x = clamp(
        view.x + (Math.cos(view.angle) * dx + Math.sin(view.angle) * dz) * view.r * dt * 0.64,
        -44,
        44,
      );
      view.z = clamp(
        view.z + (Math.cos(view.angle) * dz - Math.sin(view.angle) * dx) * view.r * dt * 0.64,
        -36,
        36,
      );
    }
    view.cut = focus;
    return paused ? 0 : dt * rate;
  }
  let previous = '';
  function render() {
    ui.classList.toggle('following', follow);
    const s = get();
    aidTarget = game.houses
      .filter((h) => !h.fallen && h.integrity <= 75)
      .sort((a, b) => a.integrity - b.integrity)[0];
    $('#aid').hidden = !aidTarget;
    if (aidTarget)
      $('#aid').textContent =
        'Stabilise ' + ['Hotel', 'Bank', 'Café', 'Market'][aidTarget.id] + ' · 25';
    const action = paused ? (started ? 'Resume' : 'Start') : 'Pause';
    if (previous !== action) {
      $('#play').innerHTML = icon(paused ? 'play' : 'pause') + action;
      previous = action;
    }
    $('#timer').textContent = clock(Math.ceil(180 - game.time));
    $('#cash').textContent = Math.floor(game.cash[0]);
    $('#saved').textContent = game.saved + '/20';
    $('#reserve').classList.toggle('ready', game.cash[0] >= 55);
    for (const i of [0, 1]) {
      $(i ? '#blue' : '#red').textContent = Math.floor(game.score[i]);
      $('#rail').children[i].style.width = game.score[i] / 2.4 + '%';
    }
    for (const [i, p] of game.sites.entries()) {
      const { el, disk } = labels[i],
        color = sideColor[p.owner < 0 ? 2 : p.owner];
      el.style.setProperty('--team', color);
      disk.material.color.set(color);
      disk.visible = !follow;
      el.querySelector('i').style.width = Math.abs(p.value) * 100 + '%';
      el.classList.toggle('fight', p.contested);
      locate(el, p, 5, -19);
    }
    for (const [i, h] of game.houses.entries()) {
      const el = doors[i];
      locate(el, { x: h.x + (i % 2 ? 6 : -6), z: h.door.z * 1.27 }, 3.9);
      el.hidden ||= h.fallen;
      el.querySelector('span').textContent = h.integrity + '%';
      el.classList.toggle('risk', h.integrity <= 48);
      el.title = h.name + ' · Enter building';
    }
    for (const u of game.squads) {
      if (!badges[u.id]) add(u);
      const el = badges[u.id],
        card = cards[u.id];
      el.hidden = !u.hp;
      if (card) {
        card.hidden = !u.hp;
        card.classList.toggle('chosen', s === u);
        card.querySelector('span small').textContent = u.retreat
          ? 'Regrouping'
          : u.inside >= 0
            ? 'Sheltered'
            : u.fighting
              ? 'Contact'
              : u.path.length
                ? 'Moving'
                : 'Holding';
        card.querySelector('i').style.width = u.hp + '%';
      }
      if (!u.hp) continue;
      el.style.setProperty('--team', sideColor[u.side]);
      el.classList.toggle('chosen', s === u);
      el.querySelector('i').style.width = u.hp + '%';
      locate(el, u, 2.25, -8);
    }
    selection.visible = !!s.hp && !follow;
    selection.position.set(s.x, 0.21, s.z);
    guide.visible = selection.visible && !!s.path.length;
    if (guide.visible) {
      const route = [s, ...s.path];
      let length = 0;
      route.forEach((p, i) => {
        if (i) length += distance(p, route[i - 1]);
        track.attributes.position.setXYZ(i, p.x, 0.25, p.z);
        track.attributes.lineDistance.setX(i, length);
      });
      track.setDrawRange(0, route.length);
      track.attributes.position.needsUpdate = track.attributes.lineDistance.needsUpdate = true;
    }
    $('#hint').textContent = !started
      ? 'You command Red   ·   Choose a squad, then click a site or street to begin'
      : paused
        ? 'Paused   ·   Orders queued   /   Space to resume'
        : 'Hold sites to reach 120   ·   Scroll to zoom   /   Q E to orbit';
    $('#note').textContent = performance.now() < until ? notice : '';
  }
  return { before, render, handle };
}
