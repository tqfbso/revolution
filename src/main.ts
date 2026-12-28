import { gallery } from './client/gallery';
import { chapters, chapterLink } from './sim/campaign';
import { controlPanel } from './client/control';
// The typeface ships with the game (security review, finding 9): no request to Google.
import '@fontsource/inter/latin-300.css';
import '@fontsource/inter/latin-400.css';
import '@fontsource/inter/latin-500.css';
import '@fontsource/inter/latin-600.css';
import '@fontsource/inter/latin-700.css';
import { Precipitation, setWeather, skyOf } from './client/weather';
import { WEATHER_FOG, WEATHER_RAIN, WEATHER_SNOW } from './sim/units';
import { factionOf, myKinds, setArmies } from './client/army';
import { openMenu, toMenu, wantsMenu } from './client/menu';
import { matchFromParams, matchLabel, matchToParams } from './client/setup';
import { isVersus } from './sim/match';
import { runTickers, tickHtml, wireTickers } from './client/ticker';
import { FACTIONS, FACTION_REBEL } from './sim/factions';
import { TOWN_FOLK, VOLUNTEER_TICKS } from './sim/rebels';
import * as THREE from 'three/webgpu';
import { CMD_AIRSTRIKE, CMD_ASSIGN, CMD_PARADROP, CMD_SPAWN, type Command } from './sim/commands';
import { fx } from './sim/fixed';
import { generateMap, MAX_TEAMS } from './sim/map';
import { LARGE, LARGE_MAPS, LARGE_WORKER } from './sim/size';
import { HOLD_SECONDS, holdFlags } from './sim/hold';
import { UPKEEP_FREE, UPKEEP_HEAVY } from './sim/logistics';
import { MAP_SIZE, M_FOCUS, M_NONE, TICK_RATE } from './sim/world';
import { ALERT_NOTE, Alerts } from './client/alerts';
import { SAY_NORMAL, SAY_URGENT } from './client/voice';
import { Cameras } from './client/cameras';
import { Civilians } from './client/civilians';
import { Debrief } from './client/debrief';
import { CIVILIAN_SUPPLIES } from './sim/civilians';
import { RtsCamera } from './client/camera';
import { CommandCard, SUPPLY_M } from './client/card';
import { Governor, ratioFor, type Levers } from './client/governor';
import { PerfTest } from './client/perftest';
import { makePost } from './client/post';
import { Hud } from './client/hud';
import { Input } from './client/input';
import { Terrain } from './client/terrain';
import { makeLook, readQuality, skyScene } from './client/look';
import { DUTIES, SEAT_COLOURS, dutyOf, openCoop } from './client/net';
import { Team } from './client/team';
import { bakeSurfaces } from './client/surfaces';
import { Clutter } from './client/clutter';
import { Decks } from './client/decks';
import { Effects } from './client/effects';
import { Air } from './remaster/air';
import { Recordings } from './remaster/recordings';
import { Fog } from './client/fog';
import { GridOverlay, gridRef } from './client/grid';
import { RouteView } from './client/routes';
import { RingView } from './client/rings';
import { Inspector } from './client/inspect';
import { Minimap } from './client/minimap';
import { FrontLine, W_BASE, W_TOWN } from './client/front';
import { FrontOverlay } from './client/frontmesh';
import { ProductionCentre } from './client/production';
import { COMMANDER_NAMES, MissionBoard } from './client/missions';
import { Scars } from './client/scars';
import { Sound } from './client/sound';
import { StructureView } from './client/structures';
import { SupplyView } from './client/supply';
import { WorksView } from './client/works';
import { REMASTER } from './client/remaster';
import { UnitView, flareHeight } from './client/units';
import { setMe } from './client/me';
import {
  TASK_BROKEN,
  TASK_HUNGRY,
  TASK_PINNED,
  type Snapshot,
  type ToWorker,
} from './worker/protocol';
import {
  KINDS,
  TOWN_INCOME,
  KIND_AD,
  KIND_ARTILLERY,
  KIND_ATGM,
  KIND_DRONE,
  KIND_EW,
  KIND_IFV,
  KIND_INFANTRY,
  KIND_RECON,
  KIND_STRIKE,
  KIND_TANK,
} from './sim/units';

const PAUSE_ICON =
  '<svg aria-hidden="true" width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 1v10M9 1v10"/></svg>';
const PLAY_ICON =
  '<svg aria-hidden="true" width="12" height="12" viewBox="0 0 12 12" fill="currentColor"><path d="M2 1l9 5-9 5z"/></svg>';

/** The haze at the horizon: what distance fades into. */
/** Seconds of the ending (camera on the fallen headquarters) before the end screen, in ms. */
const ENDING_MS = 2800;
const SKY = 0xb4c3cf;
declare const __REMASTER__: boolean;
const NIGHT_SKY = 0x0d131d;

/**
 * WebGPU where available, WebGL2 otherwise (Three.js picks). If WebGPU is advertised but
 * fails to start (flaky drivers), retry on a fresh canvas with WebGL2 forced.
 */
// The remaster lays a finished picture on the page: that needs no depth or smoothing of its own.
const CANVAS = REMASTER ? { alpha: true, depth: false } : { antialias: true };
async function createRenderer(forceWebGL: boolean) {
  let canvas = document.getElementById('game') as HTMLCanvasElement;
  let renderer = new THREE.WebGPURenderer({ canvas, ...CANVAS, forceWebGL });
  try {
    await renderer.init();
  } catch (err) {
    if (forceWebGL) throw err;
    console.warn('WebGPU failed to start, falling back to WebGL2', err);
    const fresh = canvas.cloneNode(false) as HTMLCanvasElement;
    canvas.replaceWith(fresh);
    canvas = fresh;
    renderer = new THREE.WebGPURenderer({ canvas, ...CANVAS, forceWebGL: true });
    await renderer.init();
  }
  const isWebGPU = (renderer.backend as { isWebGPUBackend?: boolean }).isWebGPUBackend === true;
  return { renderer, canvas, backend: isWebGPU ? 'WebGPU' : 'WebGL2' };
}

async function start(): Promise<void> {
  const params = new URLSearchParams(location.search);
  wireTickers();
  if (params.has('gallery')) {
    const { renderer, canvas } = await createRenderer(params.get('renderer') === 'webgl');
    gallery(renderer, canvas);
    return;
  }
  // No battle asked for: the main menu, which leaves by loading the page again with one.
  if (wantsMenu(params)) {
    document.getElementById('loading')?.remove();
    openMenu(params);
    return;
  }
  // Co-op: meet the other players before anything is built. A shared game is the host's,
  // and always the plain skirmish.
  const coop = await openCoop(params);
  if (coop) for (const k of ['control', 'speed']) params.delete(k);
  // What is being played (decision 140): the one description of the game. Everything below
  // that needs to know the map, the armies or the players reads it from here, and the sim
  // is built from the same object.
  const match = coop ? coop.match : matchFromParams(params);
  // A host's battle on the other size of ground than this page was loaded for: load it again
  // with the map in the address (see src/sim/size.ts), and join the same way.
  if (LARGE_MAPS.includes(match.map) !== LARGE) {
    const again = new URLSearchParams(location.search);
    again.set('map', match.map);
    again.set('ground', LARGE ? 'small' : 'large');
    location.search = again.toString();
    return;
  }
  const seat = coop ? coop.seat : 0;
  // Versus (decision 114): red against blue, each seeing only its own side.
  const versus = isVersus(match);
  const myTeam = match.players[seat].army;
  setMe(myTeam);
  if (versus) params.delete('fog');
  const { seed, scenario, night, weather, map: layout } = match;

  const { renderer, canvas, backend } = await createRenderer(params.get('renderer') === 'webgl');
  const quality = readQuality(params);
  // The frame governor (governor.ts): a pixel budget per graphics level, then detail
  // traded for frame rate under load. `?scale=fixed` switches the trading off.
  // The remaster has a finer hand on that (command/steady.ts) and leaves the canvas as it is.
  const fixed = params.get('scale') === 'fixed';
  const governor = new Governor(quality, !fixed && !REMASTER);
  let maxRatio = ratioFor(quality, window.innerWidth, window.innerHeight, window.devicePixelRatio);
  let ratio = maxRatio;
  renderer.setPixelRatio(ratio);
  const shadows = params.get('shadows') !== '0';
  const lodScale = Math.min(Math.max(Number(params.get('lod') ?? 1) || 1, 0.25), 4);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.14;
  renderer.shadowMap.enabled = shadows;
  // Shadow edges a little soft, as under a hazy sun (and softer still by moonlight).
  if (quality !== 'low') renderer.shadowMap.type = THREE.PCFSoftShadowMap;

  // A night battle (decision 113) is a moonlit night, not a black one: the ground and the
  // troops stay readable, and fire is what stands out.
  // Each army's faction (M10, decision 123), for everything on screen that names a unit.
  setArmies(
    match.armies.map((a) => a.faction),
    myTeam,
  );
  if (night) renderer.toneMappingExposure = 1.15;
  // The weather (decision 125): everyone sees less far (in the sim), and the sky, the light
  // and the ground are that weather's.
  const sky = skyOf(weather);
  const scene = new THREE.Scene();
  // By night the weather keeps the night's colours, a little greyer, and its own haze.
  const skyColour = new THREE.Color(night ? NIGHT_SKY : (sky?.sky ?? SKY));
  if (night && sky) skyColour.lerp(new THREE.Color(0x30353c), 0.5);
  if (!REMASTER) scene.background = skyColour;
  if (!REMASTER)
    scene.fog = new THREE.Fog(
      skyColour,
      Math.min((night ? 380 : 260) * (LARGE ? 2.2 : 1), sky?.fogNear ?? 1e9),
      Math.min((night ? 1700 : 2100) * (LARGE ? 2.6 : 1), sky?.fogFar ?? 1e9),
    );
  // Overcast-bright sky light plus a low, warm sun: long readable shadows, muted colours.
  // With reflections on, most of the sky's light comes from the environment map instead.
  if (!REMASTER)
    scene.add(
      night
        ? new THREE.HemisphereLight(0x7f97c6, 0x2a3142, quality === 'low' ? 1.5 : 1.05)
        : sky
          ? new THREE.HemisphereLight(
              sky.hemiSky,
              sky.hemiGround,
              sky.hemi * (quality === 'low' ? 1.5 : 1),
            )
          : // Revolution II: the shade is lit by the sky, cool and clearly readable.
            new THREE.HemisphereLight(0xc2cfe2, 0x6a6052, quality === 'low' ? 1.7 : 1.6),
    );
  // By night the same light is the moon: high, cold and a quarter as strong.
  const sun = night
    ? new THREE.DirectionalLight(0xa9c2ee, quality === 'low' ? 1.7 : 2.0)
    : sky
      ? new THREE.DirectionalLight(sky.sun, sky.sunPower)
      : new THREE.DirectionalLight(0xffdcae, quality === 'low' ? 3.4 : 3.7);
  // Under cloud the moon is fainter too.
  if (night && sky) sun.intensity *= 0.6;
  const sunDir = (
    night ? new THREE.Vector3(0.38, 0.8, -0.46) : new THREE.Vector3(-0.6, 0.5, 0.44)
  ).normalize();
  sun.castShadow = shadows;
  const shadowSize = quality === 'high' ? 4096 : quality === 'low' ? 1024 : 2048;
  sun.shadow.mapSize.set(shadowSize, shadowSize);
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.04;
  if (quality !== 'low') sun.shadow.radius = sky ? sky.shadowRadius : night ? 3 : 2.4;
  if (!REMASTER) scene.add(sun, sun.target);

  // The same generator the sim worker runs: both derive the map from the seed.
  // You command the red army (team 0) and see what it sees. `?fog=0` lifts the fog,
  // `?control=all` lets you select and order every army.
  const look = makeLook(quality, shadows, night);
  setWeather(weather, look.tex.noise, look.rich && !night);
  if (look.rich && params.get('bake') !== '0') {
    // The city's materials: drawn once by the graphics card, half a second at the most.
    const baked = await Promise.race([
      bakeSurfaces(renderer, look.tex.noise, look.surf),
      new Promise<boolean>((done) => setTimeout(() => done(false), 4000)),
    ]);
    if (!baked) console.warn('city materials: plain plaster (bake unavailable)');
  }
  const fog = new Fog(params.get('fog') !== '0');
  if (look.rich && !REMASTER) {
    fog.clouds = look.tex.noise;
    // What shiny things reflect, and the light that comes from the whole sky.
    const pmrem = new THREE.PMREMGenerator(renderer);
    scene.environment = pmrem.fromScene(
      skyScene(sunDir, night, sky ? { sky: sky.sky, shine: sky.shine } : undefined),
      0.02,
    ).texture;
    scene.environmentIntensity = night ? 0.5 : 0.75;
    pmrem.dispose();
  }
  const armies = match.armies.length;
  const map = generateMap(seed, layout);
  fog.setMap(map);
  const terrain = new Terrain(map, fog, look);
  const air = REMASTER ? new Air() : null;
  const effects = air ? (air as unknown as Effects) : new Effects(look, fog.cloud());
  const structures = new StructureView(map, terrain, fog, effects, look);
  const works = new WorksView(map, terrain, fog, effects, look);
  const scars = new Scars(fog, terrain, look);
  const clutter = new Clutter(terrain, fog, look);
  const decks = new Decks(map, fog, shadows);
  structures.clutter = clutter;
  works.clutter = clutter;
  const units = new UnitView(terrain, effects, fog, look, structures, scars);
  const routes = new RouteView(units, (x, z) => terrain.heightAt(x, z));
  const rings = new RingView(units, (x, z) => terrain.heightAt(x, z));
  units.night = effects.night = night;
  // No dust off wet ground or snow.
  if (weather === WEATHER_RAIN || weather === WEATHER_SNOW) effects.dustiness = 0;
  const precipitation = new Precipitation(weather, quality);
  if (!REMASTER) scene.add(precipitation.group);
  units.playerTeam = myTeam;
  units.setWeather(weather);
  // Night: the two flares nearest the camera light the ground under them for real.
  const flareLights: THREE.PointLight[] = [];
  if (night && quality !== 'low') {
    for (let k = 0; k < 2; k++) {
      const l = new THREE.PointLight(0xffe2b0, 0, 120, 1.4);
      flareLights.push(l);
      scene.add(l);
    }
  }
  const cameras = new Cameras(
    terrain,
    fog,
    () => alerts,
    () => units.playerTeam,
  );
  const civilians = new Civilians(
    terrain,
    fog,
    () => alerts,
    () => units.playerTeam,
  );
  const supply = new SupplyView(map, units);
  const sound = new Sound();
  if (REMASTER) sound.recordings = new Recordings();
  sound.setAmbience(
    night,
    weather === WEATHER_RAIN,
    weather === WEATHER_SNOW,
    weather === WEATHER_FOG,
  );
  units.sound = sound;
  const lodNear = units.lodNear * lodScale;
  const lodFar = units.lodFar * lodScale;
  const lodStill = units.lodStill * lodScale;
  const rts = new RtsCamera(canvas, terrain);
  const hud = new Hud();
  hud.stats.backend = `${backend}, ${quality} detail${shadows ? '' : ', no shadows'}`;

  const worker = new Worker(new URL('./worker/sim.worker.ts', import.meta.url), {
    type: 'module',
    // The worker reads how large the ground is from its name (src/sim/size.ts).
    name: LARGE ? LARGE_WORKER : 'sim',
  });
  const post = (msg: ToWorker) => worker.postMessage(msg);
  // Pause (Space): the sim stands still; orders wait and all start when play resumes.
  let paused = false;
  let queued = 0;
  const pausedEl = document.getElementById('paused');
  const pauseBtn = document.getElementById('pause');
  const showPause = () => {
    if (pausedEl) {
      pausedEl.style.display = paused ? 'block' : 'none';
      pausedEl.innerHTML = `PAUSED<small>${queued === 0 ? 'give orders, they start when you resume' : `${queued} order${queued === 1 ? '' : 's'} waiting`} · Space to resume</small>`;
    }
    if (pauseBtn) {
      pauseBtn.innerHTML = paused ? PLAY_ICON : PAUSE_ICON;
      pauseBtn.setAttribute('aria-label', paused ? 'Resume' : 'Pause');
      pauseBtn.classList.toggle('on', paused);
    }
  };
  showPause();
  let speedNow = 1;
  /** The tick of the picture on screen: an order says which one it was given on. */
  let seenTick = 0;
  const guest = () => coop !== null && coop.role === 'guest' && coop.live;
  const setPaused = (p: boolean) => {
    // A guest asks; the host's clock is the only one, and its answer sets the screen.
    if (guest()) {
      coop?.control(p, undefined);
      return;
    }
    paused = p;
    if (!p) queued = 0;
    post({ type: 'pause', paused });
    showPause();
    coop?.state(paused, speedNow);
  };
  const deliver = (command: Command) => {
    // Who gave it is not ours to say: the sim that takes the order in signs it with our
    // seat and our army (decision 140). We say only which picture we were looking at, so
    // that a unit that has since taken a dead one's number is left out.
    command.seen = seenTick;
    if (guest()) coop?.sendCommand(command);
    else post({ type: 'command', command });
  };
  const send = (command: Command) => {
    // An order the player gives a unit himself takes it out of its commander's hands
    // (or the staff would countermand it a second later).
    if ('units' in command && command.type !== CMD_ASSIGN) {
      const taken = command.units.filter((id) => units.cmdr[id] >= 0 && units.isMine(id));
      if (taken.length > 0) deliver({ type: CMD_ASSIGN, units: taken, slot: -1 });
    }
    deliver(command);
    if (paused) {
      queued++;
      showPause();
    }
  };
  const chapter =
    !coop && scenario === 'skirmish' && armies === 2 && params.has('chapter')
      ? chapters.findIndex(
          (_, k) => String(k) === params.get('chapter') && chapters[k].map === layout,
        )
      : -1;
  const updateRace =
    chapter >= 0
      ? controlPanel(
          chapter,
          map,
          structures,
          terrain,
          rts,
          scene,
          sun,
          sunDir,
          (x, z, q) => input.orderTo(x, z, true, q),
          units,
          (group) => post({ type: 'reinforce', group }),
          setPaused,
          () => paused,
        )
      : null;
  if (updateRace) {
    renderer.toneMappingExposure = night ? 1.42 : 1.28;
    if (scene.fog instanceof THREE.Fog) {
      scene.fog.near = 95;
      scene.fog.far = night ? 700 : 880;
    }
  }
  let ended = false;
  let holdNow: Snapshot['hold'] | null = null;
  worker.onmessage = (e: MessageEvent<Snapshot>) => {
    seenTick = e.data.tick;
    structures.applySnapshot(e.data, performance.now() / 1000);
    works.applySnapshot(e.data);
    cameras.applySnapshot(e.data, performance.now() / 1000);
    civilians.applySnapshot(e.data, performance.now() / 1000);
    if (!ended || !updateRace) debrief?.applySnapshot(e.data);
    units.applySnapshot(e.data, performance.now());
    card.applySnapshot(e.data);
    updateRace?.record(e.data);
    const kept = e.data.hold;
    holdNow = kept && kept.seconds > 0 ? kept : null;
    if (kept && kept.winner >= 0 && !ended && debrief) {
      debrief.result =
        kept.winner === myTeam
          ? 'You held most of the country, and the other side asked for terms.'
          : 'The enemy held most of the country for too long.';
    }
    const race = e.data.race;
    if (race && race.winner >= 0 && !ended && debrief) {
      debrief.result =
        race.history
          .map(
            ([red, blue], k) => map.townName[chapters[chapter].route[k]] + ' ' + red + '–' + blue,
          )
          .join('  ·  ') + '.';
      card.onOver?.(race.winner === 0, NaN, NaN);
    }
    routes.applySnapshot(e.data);
    rings.applySnapshot(e.data);
    production.applySnapshot(e.data);
    board.applySnapshot(e.data);
    supply.applySnapshot(e.data);
    alerts?.applySnapshot(e.data, performance.now() / 1000);
    team?.applySnapshot(e.data);
    // The roles are the game's to say (decision 146): they change by an order.
    if (coop?.setDuties(e.data.duties)) {
      production.whose = dutyOf(coop.duties[coop.seat], coop.otherDuties(), KINDS.length);
    }
    if (clockEl && e.data.tick % TICK_RATE === 0) {
      const sec = (e.data.tick / TICK_RATE) | 0;
      clockEl.textContent = `${(sec / 60) | 0}:${String(sec % 60).padStart(2, '0')}`;
    }
    hud.simTick(e.data.simMs);
    hud.stats.alive = e.data.alive;
    if (e.data.hash !== undefined) hud.stats.hash = e.data.hash.toString(16).padStart(8, '0');
    if (e.data.net) coop?.fromWorker(e.data.net);
  };
  const clockEl = document.getElementById('clock');
  const lookAt = (x: number, z: number) => rts.moveTo(x, z);
  let alerts: Alerts | null = null;
  let team: Team | null = null;
  const card = new CommandCard(
    document.getElementById('card') as HTMLElement,
    document.getElementById('resources') as HTMLElement,
    document.getElementById('banner') as HTMLElement,
    map,
    terrain,
    units,
    structures,
    send,
    lookAt,
    works,
  );
  const debriefEl = document.getElementById('debrief');
  const debrief = debriefEl
    ? new Debrief(
        debriefEl,
        units.playerTeam,
        () =>
          coop
            ? coop.duties.map((d, k) => ({
                name: k === coop.seat ? `${coop.names[k]} (you)` : coop.names[k],
                role: DUTIES[d] ?? DUTIES[0],
                army: coop.teams[k] ?? 0,
              }))
            : [{ name: 'You', role: DUTIES[0], army: units.playerTeam }],
        {
          armies,
          label: matchLabel(match),
          toMenu: () => toMenu(params),
        },
      )
    : null;
  if (debrief) {
    // A short ending first (the audit, 4.2): the camera glides to the headquarters that
    // fell and the sting plays; the end screen comes up over it after ENDING seconds.
    card.onOver = (won, x, z) => {
      if (ended) return;
      ended = true;
      if (chapter >= 0 && won) {
        try {
          localStorage.setItem('rev.fronts.' + chapter, '1');
        } catch {
          /* storage blocked */
        }
        if (chapter + 1 < chapters.length) debrief.next = chapterLink(chapter + 1);
      }
      sound.ui(won ? 'win' : 'lose');
      rts.cinema = false;
      document.body.classList.remove('cinema');
      if (Number.isFinite(x)) rts.glideTo(x, z, 110);
      document.body.classList.add('ending');
      setTimeout(() => debrief.show(won), ENDING_MS);
    };
  }
  card.uiSound = (k) => sound.ui(k);
  const production = new ProductionCentre(
    document.getElementById('production') as HTMLElement,
    map,
    units,
    send,
  );
  const productionBtn = document.getElementById('production-toggle');
  productionBtn?.addEventListener('click', () => {
    production.toggle();
    productionBtn.blur();
  });
  window.addEventListener('keydown', (e) => {
    if (e.code === 'KeyP' && !e.ctrlKey && !e.metaKey) production.toggle();
  });
  card.hungry = () => supply.hungry;
  card.paradrop = () =>
    input.ask('Click the map: where should the paratroops drop? (Esc cancels)', (x, z) => {
      send({ type: CMD_PARADROP, team: myTeam, x: Math.round(x * 1024), y: Math.round(z * 1024) });
    });
  card.airStrike = () =>
    input.ask('Click the map: where should the air strike go in? (Esc cancels)', (x, z) => {
      send({ type: CMD_AIRSTRIKE, team: myTeam, x: Math.round(x * 1024), y: Math.round(z * 1024) });
    });
  const input = new Input(
    canvas,
    rts.camera,
    terrain,
    units,
    send,
    lookAt,
    structures,
    card,
    works,
  );
  const inspector = new Inspector(units, structures, map, canvas);
  inspector.pick = (x, y) => input.pointed(x, y);
  input.uiSound = (k) => {
    sound.ui(k);
    const who = units.selected.indexOf(1);
    if (sound.recordings && who >= 0 && units.isMine(who))
      sound.recordings.answer(units.kindOf(who), who, k === 'select' ? 0 : k === 'fire' ? 2 : 1);
  };
  input.say = (text, x, z) => alerts?.report(ALERT_NOTE, x, z, text, performance.now() / 1000);
  // The mission board: sub-commanders, their missions and how they are getting on.
  const promptEl = document.getElementById('prompt');
  input.prompt = (text) => {
    if (!promptEl) return;
    promptEl.style.display = text === null ? 'none' : 'block';
    promptEl.textContent = text ?? '';
  };
  const board = new MissionBoard(
    document.getElementById('missions') as HTMLElement,
    map,
    units,
    send,
    {
      lookAt,
      ask: (text, done) => input.ask(text, done),
      report: (r, mine) => {
        // A partner's commander: only what the whole team should see, and not out loud.
        if (!mine && r.level !== SAY_URGENT) return;
        alerts?.commander(r.text, r.x, r.z, r.level, r.bad, mine, performance.now() / 1000);
      },
    },
  );
  board.shared = coop !== null;
  production.postings = () => board.postings();
  const boardBtn = document.getElementById('missions-toggle');
  board.button = boardBtn;
  boardBtn?.classList.toggle('on', board.open);
  boardBtn?.addEventListener('click', () => {
    board.toggle();
    boardBtn.blur();
  });
  window.addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.code === 'KeyM') board.toggle();
    else if (e.code === 'KeyN') board.newFromSelection();
    else if (e.code === 'KeyT' && !e.repeat) board.quickMove();
    else if (e.code === 'KeyR' && !e.repeat && !e.shiftKey) board.quickMove(M_FOCUS);
  });
  // `?demo=1`: the computer plays our army as well, to watch it at work.
  const demo = match.armies[myTeam].controller !== 'human';
  // Game speed: `?speed=N` for testing, or the 0.75x / 1x choice on screen (remembered).
  let saved: string | null = null;
  try {
    saved = localStorage.getItem('revolution.speed');
  } catch {
    // storage may be blocked; the default is fine
  }
  const speed = Number(params.get('speed') ?? saved ?? 1) || 1;
  speedNow = speed;
  const controlAll = !coop && params.get('control') === 'all';
  post({
    type: 'init',
    chapter: chapter >= 0 ? chapter : undefined,
    match,
    seat,
    speed,
    net: coop ? coop.role : 'solo',
    free: controlAll,
  });
  const speedEl = document.getElementById('game-speed') as HTMLSelectElement | null;
  const setSpeed = (v: number) => {
    speedNow = v;
    post({ type: 'speed', speed: v });
    if (speedEl && (v === 0.75 || v === 1)) speedEl.value = String(v);
    coop?.state(paused, speedNow);
  };
  if (coop) {
    coop.onFrames = (frames) => post({ type: 'frames', frames });
    coop.onCommand = (command, from) => post({ type: 'command', command, from });
    coop.onControl = (p, v) => {
      if (p !== undefined) setPaused(p);
      if (v === 0.75 || v === 1) setSpeed(v);
    };
    coop.onState = (p, v) => {
      paused = p;
      speedNow = v;
      queued = 0;
      showPause();
      if (speedEl && (v === 0.75 || v === 1)) speedEl.value = String(v);
    };
    coop.onAlone = () => post({ type: 'alone' });
    coop.onJoined = () => coop.state(paused, speedNow);
    production.whose = dutyOf(coop.duties[coop.seat], coop.otherDuties(), KINDS.length);
    coop.start();
    coop.state(paused, speedNow);
  }
  if (speedEl) {
    if (speed === 0.75 || speed === 1) speedEl.value = String(speed);
    speedEl.addEventListener('change', () => {
      if (guest()) coop?.control(undefined, Number(speedEl.value));
      else setSpeed(Number(speedEl.value));
      try {
        localStorage.setItem('revolution.speed', speedEl.value);
      } catch {
        // not remembered; still applied
      }
      speedEl.blur();
    });
  }
  pauseBtn?.addEventListener('click', () => {
    setPaused(!paused);
    pauseBtn.blur();
  });
  window.addEventListener('keydown', (e) => {
    if (e.code !== 'Space' || e.repeat) return;
    e.preventDefault();
    setPaused(!paused);
  });
  // The skirmish opens on your headquarters.
  if (scenario === 'skirmish' && map.startX[myTeam] >= 0) {
    if (updateRace) {
      const p = structures.townPos(updateRace.target());
      rts.look(p.x, p.z, 175, 0.54);
    } else rts.look(map.startX[myTeam] * 4 + 14, map.startY[myTeam] * 4 + 10, LARGE ? 145 : 95);
  }
  input.controlAll = controlAll;
  rings.everyone = controlAll;
  structures.revealAll = input.controlAll || demo;
  structures.farDetail = params.get('far') !== '0';
  // Y: see through the buildings in front of the view, or not. Kept for the next game.
  // Off until asked for: a half-faded block can be taken for a damaged one (decision 126).
  try {
    structures.seeThrough = localStorage.getItem('revolution.seeThrough') === '1';
  } catch {
    // not remembered
  }
  window.addEventListener('keydown', (e) => {
    if (e.code !== 'KeyY' || e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
    if ((e.target as HTMLElement | null)?.closest?.('input, textarea, select')) return;
    structures.seeThrough = !structures.seeThrough;
    try {
      localStorage.setItem('revolution.seeThrough', structures.seeThrough ? '1' : '0');
    } catch {
      // not remembered; still applied
    }
  });
  works.revealAll = input.controlAll || demo || params.get('fog') === '0';
  // The map grid on the battlefield (K, or the button): off until asked for, and it
  // stays as you left it the next time you play.
  const grid = new GridOverlay((x, z) => terrain.heightAt(x, z));
  const gridBtn = document.getElementById('grid-toggle');
  const showGrid = (on: boolean) => {
    grid.show(on);
    gridBtn?.classList.toggle('on', on);
    try {
      localStorage.setItem('revolution.grid', on ? '1' : '0');
    } catch {
      // Private browsing: it just is not remembered.
    }
  };
  try {
    if (localStorage.getItem('revolution.grid') === '1') showGrid(true);
  } catch {
    // As above.
  }
  gridBtn?.addEventListener('click', () => {
    showGrid(!grid.shown);
    gridBtn.blur();
  });
  window.addEventListener('keydown', (e) => {
    if (e.code === 'KeyK' && !e.repeat && !e.ctrlKey && !e.metaKey && !e.altKey)
      showGrid(!grid.shown);
  });
  const minimap = new Minimap(
    document.getElementById('minimap') as HTMLCanvasElement,
    terrain.map,
    fog,
    units,
    rts.camera,
    lookAt,
    (x, z, attack) => input.orderTo(x, z, attack),
    structures,
    map,
    works,
    supply,
  );
  if (updateRace) minimap.priority = updateRace.target;
  minimap.pick = (x, z) => input.pickAt(x, z);
  // The front line (decision 138): traced four times a second from what the army knows,
  // on the minimap and, zoomed out, on the ground. ?front=0 turns it off.
  const front = new URLSearchParams(location.search).get('front') === '0' ? null : new FrontLine();
  const frontSources = {
    me: units.playerTeam,
    units: (add: (x: number, z: number, team: number, weight: number) => void) =>
      units.eachKnownGround(add),
    places: (add: (x: number, z: number, team: number, weight: number, radius: number) => void) => {
      for (let t = 0; t < map.townCount; t++) {
        const owner = structures.townOwner[t];
        if (owner >= MAX_TEAMS) continue;
        // A held town claims the ground around it too, so two armies' towns a street or
        // two apart already have a line between them.
        add(map.townX[t] / 1024, map.townY[t] / 1024, owner, W_TOWN, map.townR[t] / 1024 + 90);
      }
      for (let s = 0; s < map.structCount; s++) {
        const team = structures.baseTeam[s];
        if (team < 0 || structures.hp[s] === 0 || structures.hidden(s)) continue;
        add((map.sX[s] + map.sW[s] / 2) * 4, (map.sY[s] + map.sH[s] / 2) * 4, team, W_BASE, 40);
      }
    },
    sees: (x: number, z: number) => fog.sees(x, z),
  };
  const frontOverlay = front
    ? new FrontOverlay(
        front,
        (x, z) => terrain.heightAt(x, z),
        () => units.playerTeam,
      )
    : null;
  minimap.front = front;
  minimap.routes = () => routes.polylines();
  let frontAt = -1e9;
  minimap.commanders = () =>
    board.info
      .filter((c) => c.count > 0)
      .map((c) => ({ name: c.name, cx: c.cx, cz: c.cz, x: c.x, z: c.z, on: c.mission !== M_NONE }));
  // Where a ground point is on screen, for the alerts' edge arrows.
  const probe = new THREE.Vector3();
  alerts = new Alerts(
    map,
    units,
    structures,
    fog,
    minimap,
    sound,
    (x, z) => {
      probe.set(x, terrain.heightAt(x, z), z).project(rts.camera);
      // Behind the camera the projection is mirrored: turn it back so the arrow points right.
      const back = probe.z > 1;
      const nx = back ? -probe.x : probe.x;
      const ny = back ? -probe.y : probe.y;
      return {
        sx: (nx * 0.5 + 0.5) * window.innerWidth,
        sy: (-ny * 0.5 + 0.5) * window.innerHeight,
        on: !back && Math.abs(probe.x) < 0.92 && Math.abs(probe.y) < 0.92,
      };
    },
    lookAt,
  );
  // In the remaster the land and its houses are The Velna's, and the rest is laid over them.
  const stage = __REMASTER__
    ? await (
        await import('./remaster/scene')
      ).openStage(
        renderer,
        scene,
        map,
        fog,
        {
          night,
          rain: weather === WEATHER_RAIN,
          snow: weather === WEATHER_SNOW,
          fog: weather === WEATHER_FOG,
        },
        air!,
        quality === 'low',
        match.armies.map((_, t) => factionOf(t)),
        myTeam,
      )
    : null;
  if (stage) {
    units.painter = stage.forces;
    units.wrecks.painter = stage.forces.wreck;
    structures.homes = stage.homes;
    scars.painter = stage.scar;
  }
  if (!stage) scene.add(terrain.mesh, terrain.water, terrain.trees, clutter.group, decks.group);
  (stage?.over ?? scene).add(
    structures.group,
    works.group,
    scars.mesh,
    units.group,
    cameras.group,
    civilians.group,
    effects.group,
    input.marker,
    card.group,
    grid.group,
    routes.group,
    rings.group,
  );
  if (stage) stage.over.add(precipitation.group);
  if (frontOverlay) (stage?.over ?? scene).add(frontOverlay.mesh);
  // Flags: who holds what, at a glance, and what the fighting has cost the people who
  // live here (decision 102). Each square is a town; the pointer names it.
  const townsEl = document.getElementById('towns');
  const TEAM_NAME = ['red', 'blue', 'gold', 'green'];
  const TEAM_CSS = ['#eb4637', '#468cff', '#f0be3c', '#5fd273'];
  let townsHtml = '';
  setInterval(() => {
    if (!townsEl) return;
    const me = units.playerTeam;
    const rebel = factionOf(me) === FACTION_REBEL;
    let held = 0;
    let squares = '';
    const taking: string[] = [];
    for (let t = 0; t < map.townCount; t++) {
      const owner = structures.townOwner[t];
      const by = structures.townCapturer[t];
      if (owner === me) held++;
      const colour = TEAM_CSS[owner] ?? '#b9c4cf';
      const who = TEAM_NAME[owner] ?? 'nobody';
      // The rebels (I8) live off the people: say how many are still at home in each town.
      const folk = rebel ? (structures.townFolk[t] ?? 0) : -1;
      const people =
        folk < 0
          ? ''
          : folk >= TOWN_FOLK
            ? `. ${folk} people at home: they hide your fighters and report the enemy${owner === me ? ', and send you volunteers' : ''}`
            : `. ${folk} people at home: too few to help you`;
      squares += `<i style="background:${colour}" title="${map.townName[t]}: held by ${who}${people}"></i>`;
      if (TEAM_NAME[by] !== undefined) {
        taking.push(
          `<span style="color:${TEAM_CSS[by]}">${map.townName[t]} ${structures.townProgress[t]}%</span>`,
        );
      }
    }
    let html = '';
    if (map.townCount > 0) {
      html +=
        `<span title="Each flag you hold pays ${TOWN_INCOME} credits a second${rebel ? `. A town of yours with people still at home sends a band of volunteers every ${VOLUNTEER_TICKS / 20} seconds` : ''}">Flags <b>${held}</b> of ${map.townCount}</span>` +
        `<span class="flags">${squares}</span>`;
      if (holdNow) {
        const left = HOLD_SECONDS - holdNow.seconds;
        const clock = `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`;
        html += `<span style="color:${TEAM_CSS[holdNow.team]}" title="Whoever holds ${holdFlags(map.townCount)} flags for ${HOLD_SECONDS / 60} minutes has won. Below that the clock runs back">${holdNow.team === me ? 'Victory' : 'Defeat'} in <b>${clock}</b></span>`;
      }
      if (taking.length > 0) html += tickHtml('taking', taking.join(' · '));
    }
    if (civilians.total > 0) {
      const ours = civilians.killed[me] ?? 0;
      const theirs = civilians.killed.reduce((n, k) => n + k, 0) - ours;
      if (html !== '') html += '<i class="sep"></i>';
      html +=
        `<span title="${civilians.escaped} got out of the town. Killed by the enemy: ${theirs}. Each one killed by your fire costs ${CIVILIAN_SUPPLIES} supplies">${civilians.home + civilians.fleeing} civilians in town, ` +
        `<span id="civ-count"${ours > 0 ? ' class="short"' : ''}>${ours} killed by us</span></span>`;
    }
    townsEl.style.display = html === '' ? 'none' : 'flex';
    if (html !== townsHtml) {
      townsEl.innerHTML = townsHtml = html;
      runTickers(townsEl);
    }
  }, 500);
  // The armies in the field: whose colour is whose, which power it is, and who is out.
  const armiesEl = document.getElementById('armies');
  if (armiesEl) {
    if (scenario !== 'skirmish') armiesEl.style.display = 'none';
    let armiesHtml = '';
    const paint = () => {
      let html = '';
      for (let t = 0; t < armies; t++) {
        const f = factionOf(t);
        const name =
          f > 0 ? FACTIONS[f].name : TEAM_NAME[t][0].toUpperCase() + TEAM_NAME[t].slice(1);
        const mine = versus ? t === myTeam : t === 0;
        const out = card.fallen(t);
        html +=
          `<span class="${mine ? 'me' : ''}${out ? ' out' : ''}" title="${TEAM_NAME[t]} army: ${mine ? 'yours' : versus ? 'the other side' : 'the computer'}${out ? '. Its headquarters has fallen' : ''}">` +
          `<i style="background:${TEAM_CSS[t]}"></i>${name}</span>`;
      }
      if (html !== armiesHtml) armiesEl.innerHTML = armiesHtml = html;
    };
    paint();
    setInterval(paint, 1000);
  }
  // What is selected, by type: with ten kinds of unit a box of rings is not enough.
  // Control groups that exist, as chips: number and size. Click = the number key.
  const groupsEl = document.getElementById('groups');
  let groupsHtml = '';
  groupsEl?.addEventListener('pointerdown', (e) => {
    const chip = (e.target as HTMLElement).closest('button');
    if (!chip) return;
    e.preventDefault();
    if (chip.dataset.n === 'new') input.saveNewGroup();
    else input.recallGroup(Number(chip.dataset.n), e.shiftKey);
  });
  setInterval(() => {
    if (!groupsEl) return;
    let html = '';
    for (const n of [1, 2, 3, 4, 5, 6, 7, 8, 9, 0]) {
      const ids = input.groupIds(n);
      if (ids.length === 0) continue;
      const on = ids.length === units.selectedCount && ids.every((id) => units.selected[id]);
      html += `<button data-n="${n}" class="${on ? 'on' : ''}" title="Group ${n}: press ${n} to select, twice to jump to it. Ctrl or Option/Alt + ${n} saves the selection as this group; with Shift it is added to it"><b>${n}</b>${ids.length}</button>`;
    }
    if (units.selectedCount > 0 && !html.includes('class="on"')) {
      html += `<button data-n="new" title="Save the selected units as the next free group. Keys: Ctrl + number, or Option/Alt + number (on a Mac, Ctrl + number belongs to the system)">+ Group</button>`;
    }
    if (html !== groupsHtml) groupsEl.innerHTML = groupsHtml = html;
  }, 300);
  const selectionEl = document.getElementById('selection');
  let wasFed = true;
  let selectionHtml = '';
  setInterval(() => {
    if (!selectionEl) return;
    const n = new Array<number>(KINDS.length).fill(0);
    let aboard = 0;
    // One scan of all units a refresh, not three.
    const ids = units.selectedIds();
    for (const id of ids) {
      n[units.kindOf(id)]++;
      if (KINDS[units.kindOf(id)].carry > 0) aboard += units.load[id];
    }
    const parts = myKinds()
      .map((k, i) => (n[i] > 0 ? `${n[i]} ${k.name.toLowerCase()}` : ''))
      .filter((p) => p !== '');
    if (aboard > 0) parts.push(`${aboard} squads aboard`);
    const starving = ids.filter((id) => (units.task[id] & TASK_HUNGRY) !== 0).length;
    if (starving > 0) parts.push(`${starving} out of supply: half fire rate`);
    const pinned = ids.filter((id) => (units.task[id] & TASK_PINNED) !== 0).length;
    if (pinned > 0) parts.push(`${pinned} pinned down`);
    const running = ids.filter((id) => (units.task[id] & TASK_BROKEN) !== 0).length;
    if (running > 0) parts.push(`${running} broken, falling back`);
    const under = new Map<number, number>();
    for (const id of ids) {
      if (units.cmdr[id] >= 0) under.set(units.cmdr[id], (under.get(units.cmdr[id]) ?? 0) + 1);
    }
    const led = [...under].map(([slot, count]) => `${count} under ${COMMANDER_NAMES[slot]}`);
    // The first units to run out of rations get an alert; the count stays in the top bar.
    const out = supply.hungry;
    if (out.length > 0 && wasFed) {
      const c = units.centreOf(out);
      if (c) alerts?.report(ALERT_NOTE, c.x, c.z, 'Units out of supply', performance.now() / 1000);
    }
    wasFed = out.length === 0;
    const total = units.selectedCount;
    const html =
      total === 0
        ? ''
        : `<b>${total} selected</b>${tickHtml('selection', parts.join(' · '))}` +
          (led.length > 0 ? `<span class="under">${led.join(' · ')}</span>` : '');
    selectionEl.style.display = html === '' ? 'none' : 'flex';
    if (html !== selectionHtml) {
      selectionEl.innerHTML = selectionHtml = html;
      runTickers(selectionEl);
    }
  }, 250);

  // Reinforcements: a combined-arms battlegroup of 500 per side, attacking toward the centre.
  // An order of the game's own, not a player's: it goes in unsigned, and only a game alone
  // takes it (in a shared game nobody conjures troops).
  document.getElementById('add-units')?.addEventListener('click', () => {
    if (coop) return;
    for (let team = 0; team < 2; team++) {
      const dir = team === 0 ? -1 : 1;
      const mix: [number, number, number][] = [
        [KIND_TANK, 180, 150],
        [KIND_IFV, 80, 165],
        [KIND_INFANTRY, 124, 180],
        [KIND_ATGM, 55, 190],
        [KIND_ARTILLERY, 20, 230],
        [KIND_RECON, 8, 150],
        [KIND_DRONE, 8, 200],
        [KIND_STRIKE, 24, 215],
        [KIND_AD, 8, 170],
        [KIND_EW, 3, 185],
      ];
      for (const [kind, count, back] of mix) {
        const command: Command = {
          type: CMD_SPAWN,
          count,
          team,
          kind,
          x: fx(MAP_SIZE / 2 + dir * back),
          y: fx(MAP_SIZE / 2),
          radius: fx(70),
          wander: scenario === 'roam',
          advanceX: scenario === 'roam' ? undefined : fx(-dir * 150),
          advanceY: scenario === 'roam' ? undefined : 0,
        };
        post({ type: 'command', command, setup: true });
      }
    }
  });
  // Graphics detail is chosen on screen and remembered; it takes a reload to rebuild
  // every material.
  const pickQuality = document.getElementById('quality') as HTMLSelectElement | null;
  if (pickQuality) {
    pickQuality.value = quality;
    pickQuality.addEventListener('change', () => {
      try {
        localStorage.setItem('revolution.quality', pickQuality.value);
      } catch {
        // not remembered; the address still carries it
      }
      params.set('quality', pickQuality.value);
      location.search = params.toString();
    });
  }
  const pickVolume = document.getElementById('volume') as HTMLSelectElement | null;
  if (pickVolume) {
    pickVolume.value = String(
      [0, 0.35, 0.7, 1].reduce((a, b) =>
        Math.abs(b - sound.volume) < Math.abs(a - sound.volume) ? b : a,
      ),
    );
    pickVolume.addEventListener('change', () => {
      sound.setVolume(Number(pickVolume.value));
      pickVolume.blur();
    });
  }
  const helpEl = document.getElementById('help');
  if (LARGE && helpEl) {
    const supplyHelp = document.getElementById('help-supply');
    if (supplyHelp)
      supplyHelp.innerHTML =
        'The top bar shows <b>Net</b>: supplies a minute coming in (trucks and flags) less upkeep. ' +
        `Troops are in supply within ${SUPPLY_M[0]} m of a depot or HQ, a little past a town you hold, and within ${SUPPLY_M[1]} m of a truck that is itself within ${SUPPLY_M[2]} m of one of those. Beyond it they have two minutes of rations, then fire at half rate and vehicles crawl. In supply and out of the fight, troops mend. ` +
        `Every army point above ${UPKEEP_FREE} costs upkeep, and above ${UPKEEP_HEAVY} three times as much.`;
    const first = document.createElement('details');
    first.open = true;
    first.innerHTML =
      '<summary>How a battle here is won</summary>' +
      `<p>Hold ${holdFlags(map.townCount)} of the ${map.townCount} flags for ${HOLD_SECONDS / 60} minutes, or take the enemy headquarters. The enemy can win the same way.</p>` +
      '<p>Weapons reach as far as the ground lets them see: open fields kill, so use the woods, the banks and the houses. Fire does most from close by. Men under fire go to ground (<b>pinned</b>: slow and shooting badly), and with too much of it they <b>break</b> and run back until they rally. So pin them with machine guns, mortars and shells, then send someone round the side. Smoke hides a crossing.</p>';
    helpEl.querySelector('details')?.before(first);
  }
  const toggleHelp = () => {
    if (helpEl) helpEl.style.display = helpEl.style.display === 'block' ? 'none' : 'block';
  };
  document.getElementById('help-toggle')?.addEventListener('click', toggleHelp);
  // Esc closes the production centre or the help first; the selection stays.
  input.onEscape = () => {
    if (production.open) {
      production.toggle(false);
      return true;
    }
    if (helpEl?.style.display === 'block') {
      helpEl.style.display = 'none';
      return true;
    }
    return false;
  };
  window.addEventListener('keydown', (e) => {
    if (e.code !== 'F1') return;
    e.preventDefault();
    toggleHelp();
  });
  // Base buildings change this copy of the map too, so a reset starts from a fresh page.
  document.getElementById('reset')?.addEventListener('click', () => location.reload());
  document.getElementById('to-menu')?.addEventListener('click', () => toMenu(params));
  document.getElementById('coop-host')?.addEventListener('click', () => {
    // A fresh game as the host, on this battlefield: the lobby gives the link to send.
    const next = matchToParams({ ...match, scenario: 'skirmish' });
    next.delete('demo');
    for (const k of ['quality', 'renderer', 'net']) {
      const v = params.get(k);
      if (v !== null) next.set(k, v);
    }
    next.set('coop', 'host');
    location.search = next.toString();
  });

  const resize = () => {
    maxRatio = ratioFor(quality, window.innerWidth, window.innerHeight, window.devicePixelRatio);
    ratio = maxRatio * governor.levers.scale;
    renderer.setPixelRatio(ratio);
    renderer.setSize(window.innerWidth, window.innerHeight, false);
    rts.resize(window.innerWidth, window.innerHeight);
  };
  window.addEventListener('resize', resize);
  resize();

  // Ambient occlusion, glow and the grade (post.ts). `?ao=0` leaves the occlusion out.
  const pipeline = stage
    ? null
    : makePost(renderer, scene, rts.camera, look, { ao: params.get('ao') !== '0' });

  // The levers the governor (or the performance test) holds, applied when they move.
  const apply = (l: Levers) => {
    const next = maxRatio * l.scale;
    if (next !== ratio) {
      ratio = next;
      renderer.setPixelRatio(ratio);
    }
    hud.stats.scale = l.scale;
    units.lodNear = lodNear * l.lod;
    units.lodFar = lodFar * l.lod;
    units.lodStill = lodStill * l.lod;
    clutter.small = l.props;
    hud.stats.governor = governor.describe();
  };
  apply(governor.levers);
  const perfTest = new PerfTest(document.getElementById('perf-test-result'), (hide) => {
    units.group.visible = !hide.units;
    structures.group.visible = clutter.group.visible = !hide.town;
  });
  document.getElementById('perf-test')?.addEventListener('click', () => {
    (document.getElementById('menu') as HTMLDetailsElement | null)?.removeAttribute('open');
    perfTest.start(hud.stats, governor.levers);
  });
  // The sun's shadow map is redrawn every Nth frame; in between the old one stays valid
  // because the light only moves when it is redrawn.
  sun.shadow.autoUpdate = false;
  let frameNo = 0;
  let workMs = 0;
  let last = performance.now();
  let camSent = 0;
  if (coop && coop.mates().length > 1) {
    // The team panel, whose units are whose, and Z: a mark on the map for the others.
    team = new Team({
      coop,
      units,
      send,
      lookAt,
      scene,
      camera: rts.camera,
      heightAt: (x, z) => terrain.heightAt(x, z),
      pointerGround: () => input.pointerGround(),
      ring: (x, z, rgb) => minimap.ping(x, z, rgb),
      say: (text, x, z, voiced) =>
        alerts?.commander(text, x, z, SAY_NORMAL, false, voiced, performance.now() / 1000),
      place: (x, z) => {
        const place = board.place(x, z);
        return `${gridRef(x, z)}${place.startsWith('grid ') ? '' : `, ${place}`}`;
      },
      beep: () => sound.alert(1),
    });
  }
  if (stage) {
    stage.look(rts.camera);
    await stage.warm();
    last = performance.now();
  }
  renderer.setAnimationLoop(() => {
    const now = performance.now();
    const dtMs = now - last;
    last = now;
    // The planning canvas has its own redraw loop. Keep the frozen 3D frame behind it.
    if (updateRace?.planning()) return;
    const held = perfTest.running ? perfTest.frame(dtMs, workMs, now) : governor.levers;
    if (perfTest.running) apply(held);
    else if (perfTest.finished()) apply(governor.levers);
    else if (governor.frame(dtMs, workMs)) apply(governor.levers);
    frameNo++;
    const dt = Math.min(dtMs / 1000, 0.1);
    rts.update(dt);
    updateRace?.draw(seenTick / TICK_RATE);
    units.zoom = rts.distance;
    clutter.update(rts.distance);
    const cm = rts.camera.matrixWorld.elements;
    sound.listen(rts.focus.x, rts.focus.z, rts.distance, cm[0], cm[2]);
    const c0 = performance.now();
    units.update(now, dt, rts.camera);
    const c1 = performance.now();
    cameras.zoom = rts.distance;
    cameras.update();
    civilians.update(now / 1000, dt);
    structures.view(rts.camera, rts.focus, rts.distance);
    structures.update(now / 1000, dt, paused ? 0 : dt * speedNow);
    works.update(now / 1000);
    const c2 = performance.now();
    effects.update(dt, rts.camera);
    precipitation.update(dt, rts.camera, rts.distance, night);
    const c3 = performance.now();
    terrain.update(dt);
    terrain.treeDetail(rts.camera.position.x, rts.camera.position.y, rts.camera.position.z);
    input.update(dt);
    inspector.update(dt);
    routes.update(dt);
    rings.update(dt);
    card.update();
    if (coop) {
      // Tell the others where we look, three times a second, and show where they look.
      if (now - camSent > 330) {
        camSent = now;
        coop.camera(rts.focus.x, rts.focus.z);
      }
      minimap.partners = coop.live
        ? coop.partners
            .map((p, k) => ({ x: p.x, z: p.z, colour: SEAT_COLOURS[k] }))
            .filter((p) => p.x >= 0)
        : [];
      team?.update(now);
    }
    if (front && now - frontAt > 250) {
      frontAt = now;
      frontSources.me = units.playerTeam;
      front.update(frontSources, now / 1000);
    }
    frontOverlay?.update(rts.distance);
    minimap.update(now);
    alerts?.update(now / 1000);
    // The shadow map follows the point the camera looks at and covers only what is close
    // enough to show shadow detail; far units are drawn without shadows.
    const focus = rts.focus;
    const extent = Math.min(Math.max(rts.distance * 0.75, 45), 260);
    const sc = sun.shadow.camera;
    if (sc.right !== extent) {
      sc.left = sc.bottom = -extent;
      sc.right = sc.top = extent;
      sc.near = 1;
      sc.far = 900;
      sc.updateProjectionMatrix();
    }
    if (flareLights.length > 0 && units.flares.length === 0) {
      for (const l of flareLights) l.intensity = 0;
    } else if (flareLights.length > 0) {
      const seconds = now / 1000;
      const byDist = units.flares
        .map((f) => ({ f, d: Math.hypot(f.x - focus.x, f.z - focus.z) }))
        .sort((a, b) => a.d - b.d);
      flareLights.forEach((l, k) => {
        const f = byDist[k]?.f;
        if (!f) {
          l.intensity = 0;
          return;
        }
        // It gutters as it burns out, and flickers all the while.
        const left = Math.min(1, (f.until - seconds) / 3);
        l.position.set(f.x, flareHeight(f, seconds), f.z);
        l.intensity = 330 * left * (0.92 + 0.08 * Math.sin(seconds * 31 + k));
      });
    }
    if (held.shadowEvery > 0 && frameNo % held.shadowEvery === 0) {
      sun.target.position.copy(focus);
      sun.position.copy(focus).addScaledVector(sunDir, 400);
      sun.shadow.needsUpdate = true;
    }
    const c4 = performance.now();
    if (stage) {
      stage.look(rts.camera);
      stage.step(structures, dt);
      stage.render();
      if (!fixed && !perfTest.running) hud.stats.scale = stage.pace(now, dtMs);
    } else if (pipeline && held.post) pipeline.render();
    else renderer.render(scene, rts.camera);
    const c5 = performance.now();
    workMs = c5 - now;
    // Smoothed, so the readout is readable: where the CPU time of a frame goes.
    const st = hud.stats;
    st.cpuUnits += (c1 - c0 - st.cpuUnits) * 0.05;
    st.cpuFx += (c3 - c2 - st.cpuFx) * 0.05;
    st.cpuDraw += (c5 - c4 - st.cpuDraw) * 0.05;
    st.zoom = rts.distance;
    hud.stats.units = units.count;
    hud.stats.selected = units.selectedCount;
    hud.stats.drawCalls = renderer.info.render.drawCalls;
    hud.stats.triangles = renderer.info.render.triangles;
    hud.stats.lod = units.stats.lod;
    hud.stats.still = units.stats.still;
    hud.stats.culled = units.stats.culled;
    hud.stats.particles = effects.count;
    hud.frame(dtMs);
  });

  // Read by automated performance checks.
  (window as unknown as { __revolution: unknown }).__revolution = {
    stats: hud.stats,
    debrief,
    civilians,
    governor,
    perfTest,
    sound,
    units,
    structures,
    works,
    card,
    production,
    board,
    alerts,
    team,
    input,
    map,
    // Driving the sim from the console is for the automated checks only (`?debug=1`):
    // it is not handed to anyone who opens the console of the live game.
    send: params.get('debug') === '1' || import.meta.env.DEV ? send : undefined,
    look: (x: number, z: number, dist: number, yaw?: number) => rts.look(x, z, dist, yaw),
    camera: rts.camera,
    cameras,
    coop,
    routes,
    rings,
  };
  document.getElementById('loading')?.remove();
}

start().catch((err) => {
  console.error(err);
  const el = document.getElementById('loading');
  if (el) el.textContent = `Could not start: ${err instanceof Error ? err.message : String(err)}`;
});
