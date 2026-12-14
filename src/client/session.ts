// Runs the game in one of four ways: solo (you command a squad against the AI), watch (the
// scripted fight), host or guest of a co-op game. Owns the worker and, in co-op, the link.
import { squadMen } from '../sim/scenario';
import type { Command } from '../sim/world';
import type { FromWorker, Mode, Snapshot } from '../worker/protocol';
import { localLink, peerHost, peerJoin, validCommand, type Link, type Msg } from './net';
import { BUILD_ID } from './overlay';

/** Solo games open on the briefing, except the developer views (?cam, ?view, ?skip, ?charges,
 * ?bench, ?viewer, ?measure) and ?play, which go straight in. */
export function wantsBriefing(params: URLSearchParams): boolean {
  const dev = ['cam', 'view', 'skip', 'charges', 'bench', 'viewer', 'measure', 'play'];
  return !['host', 'join', 'watch', ...dev].some((k) => params.has(k));
}

export interface Session {
  mode: Mode;
  /** let the simulation run (it waits behind the briefing) */
  begin(): void;
  seat: number;
  /** ids of the men this player commands */
  myMen: number[];
  order(c: Command): void;
  status(): string;
  onSnapshot: (s: Snapshot) => void;
}

export function startSession(params: URLSearchParams, onSnapshot: (s: Snapshot) => void): Session {
  const joinId = params.get('join');
  const mode: Mode = params.has('host')
    ? 'host'
    : joinId
      ? 'guest'
      : params.has('watch')
        ? 'watch'
        : 'solo';
  const local = params.get('net') === 'local';
  // Solo plays the full mission (sim/mission.ts) with a platoon of three squads; ?battle
  // keeps the one-squad fight. Watch and co-op play the squad battle.
  const mission = mode === 'solo' && !params.has('battle');
  const worker = new Worker(new URL('../worker/sim.worker.ts', import.meta.url), {
    type: 'module',
  });
  const s: Session = {
    mode,
    seat: 0,
    myMen: mission ? [0, 1, 2].flatMap((k) => squadMen(k)) : squadMen(0),
    order: () => {},
    begin: () => worker.postMessage({ type: 'pause', paused: false }),
    status: () => '',
    onSnapshot,
  };
  let line =
    mode === 'host' ? 'co-op host: waiting for a player' : mode === 'guest' ? 'joining…' : '';
  const hashes = new Map<number, number>();
  const checks = new Map<number, number>();
  let desync = -1;
  let checked = 0;
  let delayMs = 0;
  let seq = 0;
  const sentAt = new Map<number, number>();
  const guests: { link: Link; seat: number }[] = [];

  worker.onerror = (e) => {
    document.body.insertAdjacentHTML(
      'beforeend',
      `<pre id="error">Simulation failed: ${e.message}</pre>`,
    );
  };
  worker.onmessage = (e: MessageEvent<FromWorker>) => {
    const snap = e.data;
    const now = performance.now();
    hashes.set(snap.tick, snap.hash);
    hashes.delete(snap.tick - 600);
    const want = checks.get(snap.tick);
    if (want !== undefined) {
      checks.delete(snap.tick);
      checked++;
      if (want !== snap.hash && desync < 0) desync = snap.tick;
    }
    for (const c of snap.cmds)
      if (c.seat === s.seat && c.seq !== undefined && sentAt.has(c.seq)) {
        delayMs = now - sentAt.get(c.seq)!;
        sentAt.delete(c.seq);
      }
    if (mode === 'host' && guests.length > 0) {
      for (const g of guests)
        g.link.send({ t: 'f', f: [{ tick: snap.tick - 1, cmds: snap.cmds }] });
      if (snap.tick % 20 === 0)
        for (const g of guests) g.link.send({ t: 'h', tick: snap.tick, hash: snap.hash });
    }
    s.onSnapshot(snap);
  };

  const start = (seed: number, squads: number, m: Mode) =>
    worker.postMessage({
      type: 'start',
      seed,
      squads,
      skipTicks: Number(params.get('skip') ?? 0) * 20,
      demo: params.get('charges') === 'demo',
      mode: m,
      mission,
      paused: m === 'solo' && wantsBriefing(params),
    });

  if (mode === 'solo' || mode === 'watch') {
    start(7, Number(params.get('squads') ?? 1), mode);
    s.order = (c) =>
      worker.postMessage({ type: 'commands', commands: [{ ...c, seat: 0, seq: seq++ }] });
  }

  if (mode === 'host') {
    const squads = Math.max(2, Number(params.get('squads') ?? 2));
    const id = params.get('host') || `rev2-${Math.random().toString(36).slice(2, 8)}`;
    const seed = 7;
    let started = false;
    const accept = (link: Link) => {
      const seat = guests.length + 1;
      if (seat >= squads || started) {
        link.send({ t: 'bad', build: BUILD_ID });
        return;
      }
      guests.push({ link, seat });
      link.onMessage = (m: Msg) => {
        if (m.t === 'hello' && m.build !== BUILD_ID) link.send({ t: 'bad', build: BUILD_ID });
        if (m.t === 'c') {
          const mine = new Set(squadMen(seat));
          if (validCommand(m.c, (x) => mine.has(x)))
            worker.postMessage({ type: 'commands', commands: [{ ...m.c, seat, seq: m.seq }] });
        }
      };
      link.onClose = () => (line = `player ${seat} left`);
      link.send({ t: 'cfg', seed, squads, seat, build: BUILD_ID });
      line = `co-op host: player ${seat} joined`;
      started = true;
      start(seed, squads, 'host');
    };
    const url = `${location.origin}${location.pathname}?join=${id}${local ? '&net=local' : ''}`;
    showInvite(url);
    if (local) localLink(id, 'host', accept);
    else
      peerHost(id, accept).catch((e) => {
        line = `co-op unavailable: ${String(e)}`;
      });
    s.order = (c) =>
      worker.postMessage({ type: 'commands', commands: [{ ...c, seat: 0, seq: seq++ }] });
  }

  if (mode === 'guest' && joinId) {
    const onLink = (link: Link) => {
      link.onMessage = (m: Msg) => {
        if (m.t === 'cfg') {
          if (m.build !== BUILD_ID)
            line = `host runs build ${m.build}, you run ${BUILD_ID}: reload both`;
          s.seat = m.seat;
          s.myMen = squadMen(m.seat);
          line = `co-op guest, seat ${m.seat}`;
          start(m.seed, m.squads, 'guest');
        } else if (m.t === 'f') worker.postMessage({ type: 'frames', frames: m.f });
        else if (m.t === 'h') {
          const have = hashes.get(m.tick);
          if (have === undefined) checks.set(m.tick, m.hash);
          else {
            checked++;
            if (have !== m.hash && desync < 0) desync = m.tick;
          }
        } else if (m.t === 'bad') line = `the host runs build ${m.build}: reload`;
      };
      link.onClose = () => (line = 'the host left');
      link.send({ t: 'hello', build: BUILD_ID });
      s.order = (c) => {
        const n = seq++;
        sentAt.set(n, performance.now());
        link.send({ t: 'c', c, seq: n });
      };
    };
    if (local) localLink(joinId, 'guest', onLink);
    else
      peerJoin(joinId)
        .then(onLink)
        .catch((e) => (line = `could not join: ${String(e)}`));
  }

  if (mode !== 'guest') {
    const plain = s.order;
    s.order = (c) => {
      sentAt.set(seq, performance.now());
      plain(c);
    };
  }

  s.status = () => {
    if (mode === 'solo' || mode === 'watch')
      return delayMs ? `order delay ${delayMs.toFixed(0)} ms` : '';
    const sync =
      desync >= 0 ? `DESYNC at tick ${desync}` : checked > 0 ? `in sync (${checked} checks)` : '';
    return [line, sync, delayMs ? `order delay ${delayMs.toFixed(0)} ms` : '']
      .filter(Boolean)
      .join(' · ');
  };
  return s;
}

function showInvite(url: string): void {
  const el = document.createElement('div');
  el.id = 'invite';
  el.innerHTML = `Send this link to the other player:<br><input readonly value="${url.replace(/"/g, '&quot;')}" size="60"> `;
  const btn = document.createElement('button');
  btn.textContent = 'Copy';
  btn.onclick = () => {
    void navigator.clipboard?.writeText(url);
    btn.textContent = 'Copied';
  };
  el.appendChild(btn);
  const close = document.createElement('button');
  close.textContent = 'Hide';
  close.onclick = () => el.remove();
  el.appendChild(close);
  document.body.appendChild(el);
}
