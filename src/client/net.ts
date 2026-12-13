// Lockstep co-op (M1 spike 4). Nothing of the battle is sent, only orders. The host's
// simulation is the clock: every tick it sends the guests a frame, the player orders that
// went into that tick. A guest's simulation runs exactly those ticks with exactly those
// orders and arrives at the same world. A guest's own orders travel to the host first and
// come back inside a frame. Every second both compare the world hash; a difference is shown
// at once instead of drifting apart quietly.
//
// Browsers talk directly over WebRTC, found through the free public PeerJS broker (which
// also relays when a direct connection is blocked); nothing of ours runs on a server.
// `?net=local` uses a BroadcastChannel between tabs of one browser instead, for tests.
import { BLAST_MAX, CMD_BLAST, CMD_LAST, CMD_MOVE, type Command } from '../sim/world';

export interface Frame {
  tick: number;
  cmds: Command[];
}

export type Msg =
  | { t: 'hello'; build: string }
  | { t: 'cfg'; seed: number; squads: number; seat: number; build: string }
  | { t: 'f'; f: Frame[] }
  | { t: 'c'; c: Command; seq: number }
  | { t: 'ack'; seq: number; tick: number }
  | { t: 'h'; tick: number; hash: number }
  | { t: 'bad'; build: string };

const isInt = (v: unknown, lo: number, hi: number): v is number =>
  typeof v === 'number' && Number.isInteger(v) && v >= lo && v <= hi;

/** Everything another browser sends is checked here before anything reads it. */
export function validCommand(c: unknown, allowed: (m: number) => boolean): c is Command {
  if (typeof c !== 'object' || c === null) return false;
  const k = c as Record<string, unknown>;
  if (k.type === CMD_BLAST)
    return (
      Array.isArray(k.men) &&
      k.men.length === 0 &&
      isInt(k.x, -1e6, 1e6) &&
      isInt(k.z, -1e6, 1e6) &&
      isInt(k.level, 0, 8) &&
      isInt(k.power, 1, BLAST_MAX)
    );
  if (!isInt(k.type, CMD_MOVE, CMD_LAST)) return false;
  if (k.y !== undefined && !isInt(k.y, -1e5, 1e5)) return false;
  if (
    !Array.isArray(k.men) ||
    k.men.length > 16 ||
    !k.men.every((m) => isInt(m, 0, 127) && allowed(m))
  )
    return false;
  return (
    isInt(k.x, -1e6, 1e6) && isInt(k.z, -1e6, 1e6) && isInt(k.level, 0, 8) && isInt(k.pace, 0, 2)
  );
}

export function parseMsg(d: unknown): Msg | null {
  if (typeof d !== 'object' || d === null) return null;
  const m = d as Record<string, unknown>;
  switch (m.t) {
    case 'hello':
    case 'bad':
      return typeof m.build === 'string' && m.build.length < 64 ? (m as Msg) : null;
    case 'cfg':
      return isInt(m.seed, 0, 2 ** 31) &&
        isInt(m.squads, 1, 5) &&
        isInt(m.seat, 0, 3) &&
        typeof m.build === 'string'
        ? (m as Msg)
        : null;
    case 'f':
      return Array.isArray(m.f) &&
        m.f.length <= 200 &&
        m.f.every(
          (f: unknown) =>
            typeof f === 'object' &&
            f !== null &&
            isInt((f as Frame).tick, 0, 2 ** 31) &&
            Array.isArray((f as Frame).cmds) &&
            (f as Frame).cmds.every((c) => validCommand(c, () => true)),
        )
        ? (m as Msg)
        : null;
    case 'c':
      return isInt(m.seq, 0, 2 ** 31) && validCommand(m.c, () => true) ? (m as Msg) : null;
    case 'ack':
      return isInt(m.seq, 0, 2 ** 31) && isInt(m.tick, 0, 2 ** 31) ? (m as Msg) : null;
    case 'h':
      return isInt(m.tick, 0, 2 ** 31) && isInt(m.hash, 0, 2 ** 32) ? (m as Msg) : null;
    default:
      return null;
  }
}

export interface Link {
  send(m: Msg): void;
  onMessage: (m: Msg) => void;
  onClose: () => void;
  close(): void;
}

// --- Two tabs of one browser ------------------------------------------------------------

interface LocalPacket {
  from: 'host' | 'guest';
  m?: Msg;
  bye?: boolean;
}

export function localLink(id: string, as: 'host' | 'guest', onOpen: (l: Link) => void): void {
  const ch = new BroadcastChannel(`rev2-coop-${id}`);
  const other = as === 'host' ? 'guest' : 'host';
  const link: Link = {
    send: (m) => ch.postMessage({ from: as, m } satisfies LocalPacket),
    onMessage: () => {},
    onClose: () => {},
    close: () => {
      ch.postMessage({ from: as, bye: true } satisfies LocalPacket);
      ch.close();
    },
  };
  let opened = as === 'guest';
  ch.onmessage = (e: MessageEvent<LocalPacket>) => {
    if (e.data.from !== other) return;
    if (e.data.bye) return link.onClose();
    const m = parseMsg(e.data.m);
    if (!m) return;
    if (!opened) {
      opened = true;
      onOpen(link);
    }
    link.onMessage(m);
  };
  if (as === 'guest') onOpen(link);
}

// --- WebRTC through the PeerJS broker ---------------------------------------------------

interface PeerConn {
  open: boolean;
  send(data: unknown): void;
  close(): void;
  on(event: 'open' | 'close', fn: () => void): void;
  on(event: 'data', fn: (data: unknown) => void): void;
  on(event: 'error', fn: (err: Error) => void): void;
}

function peerLink(conn: PeerConn): Link {
  const link: Link = {
    send: (m) => {
      if (conn.open) conn.send(m);
    },
    onMessage: () => {},
    onClose: () => {},
    close: () => conn.close(),
  };
  conn.on('data', (d) => {
    const m = parseMsg(d);
    if (m) link.onMessage(m);
  });
  conn.on('close', () => link.onClose());
  conn.on('error', () => link.onClose());
  return link;
}

export async function peerHost(id: string, onLink: (l: Link) => void): Promise<void> {
  const { Peer } = await import('peerjs');
  await new Promise<void>((resolve, reject) => {
    const peer = new Peer(id);
    peer.on('open', () => resolve());
    peer.on('error', (e) => reject(e));
    peer.on('connection', (conn) => {
      const c = conn as unknown as PeerConn;
      c.on('open', () => onLink(peerLink(c)));
    });
    peer.on('disconnected', () => {
      if (!peer.destroyed) peer.reconnect();
    });
  });
}

export async function peerJoin(id: string): Promise<Link> {
  const { Peer } = await import('peerjs');
  return new Promise((resolve, reject) => {
    const peer = new Peer();
    peer.on('error', (e) => reject(e));
    peer.on('open', () => {
      const c = peer.connect(id, { reliable: true, serialization: 'json' }) as unknown as PeerConn;
      const timer = setTimeout(() => reject(new Error('timeout')), 15000);
      c.on('open', () => {
        clearTimeout(timer);
        resolve(peerLink(c));
      });
    });
  });
}
