// The lines between friends' browsers. They talk to each other directly (WebRTC); to find each
// other they need a meeting point, the free public PeerJS broker. Nothing of ours runs on a server.
// `?net=local` puts tabs of one browser in the place of the network, for tests.
import { type Msg, parse, wrap } from './wire';

export interface Link {
  send(m: Msg): void;
  close(): void;
  onMessage: (m: Msg) => void;
  onClose: () => void;
}
export interface Room {
  id: string;
  onLink: (l: Link) => void;
}

const link = (send: (m: Msg) => void, close: () => void): Link => ({
  send,
  close,
  onMessage: () => {},
  onClose: () => {},
});

// ---------------------------------------------------------------- tabs of one browser
interface Packet {
  /** the guest it is from or for */
  g: string;
  up: boolean;
  m?: unknown;
  bye?: boolean;
}
const channel = (id: string) => new BroadcastChannel(`velna-${id}`);

function openLocal(id: string): Room {
  const ch = channel(id);
  const room: Room = { id, onLink: () => {} };
  const all = new Map<string, Link>();
  const say = (p: Omit<Packet, 'up'>) => ch.postMessage({ ...p, up: false });
  ch.onmessage = ({ data }: MessageEvent<Packet>) => {
    if (!data.up) return;
    const { g } = data;
    if (data.bye) {
      all.get(g)?.onClose();
      all.delete(g);
      return;
    }
    let l = all.get(g);
    if (!l) {
      l = link(
        (m) => say({ g, m: wrap(m) }),
        () => {
          all.delete(g);
          say({ g, bye: true });
        },
      );
      all.set(g, l);
      room.onLink(l);
    }
    const m = parse(data.m);
    if (m) l.onMessage(m);
  };
  addEventListener('pagehide', () => {
    for (const g of all.keys()) say({ g, bye: true });
  });
  return room;
}

function joinLocal(id: string): Link {
  const ch = channel(id);
  const g = Math.random().toString(36).slice(2);
  const say = (p: Omit<Packet, 'up' | 'g'>) => ch.postMessage({ ...p, g, up: true });
  const bye = () => {
    removeEventListener('pagehide', bye);
    say({ bye: true });
    ch.close();
  };
  const l = link((m) => say({ m: wrap(m) }), bye);
  ch.onmessage = ({ data }: MessageEvent<Packet>) => {
    if (data.up || data.g !== g) return;
    if (data.bye) return l.onClose();
    const m = parse(data.m);
    if (m) l.onMessage(m);
  };
  addEventListener('pagehide', bye);
  return l;
}

// ---------------------------------------------------------------- the real thing
interface Conn {
  open: boolean;
  send(v: unknown): void;
  close(): void;
  on(e: 'open' | 'close' | 'error', f: () => void): void;
  on(e: 'data', f: (v: unknown) => void): void;
}

function through(c: Conn, after = () => {}): Link {
  let shut = false;
  const l = link(
    (m) => {
      if (c.open) c.send(wrap(m));
    },
    () => {
      shut = true;
      c.close();
      after();
    },
  );
  const gone = () => {
    if (shut) return;
    shut = true;
    after();
    l.onClose();
  };
  c.on('data', (v) => {
    const m = parse(v);
    if (m && !shut) l.onMessage(m);
  });
  c.on('close', gone);
  c.on('error', gone);
  return l;
}

async function openPeer(id: string): Promise<Room> {
  const { Peer } = await import('peerjs');
  return new Promise((done, fail) => {
    const peer = new Peer(id);
    const room: Room = { id, onLink: () => {} };
    peer.on('open', () => done(room));
    peer.on('error', (e) => {
      if (!peer.open) fail(e);
    });
    peer.on('connection', (c) => {
      const conn = c as unknown as Conn;
      conn.on('open', () => room.onLink(through(conn)));
    });
    // A battle under way does not need the meeting point, but a friend who comes later does.
    peer.on('disconnected', () => {
      setTimeout(() => {
        if (!peer.destroyed && peer.disconnected) peer.reconnect();
      }, 3000);
    });
  });
}

async function joinPeer(id: string): Promise<Link> {
  const { Peer } = await import('peerjs');
  return new Promise((done, fail) => {
    const peer = new Peer();
    let open = false;
    const give = (e: unknown) => {
      // Once the two talk, trouble at the meeting point no longer matters.
      if (open) return;
      clearTimeout(timer);
      peer.destroy();
      fail(e);
    };
    const timer = setTimeout(() => give(new Error('timeout')), 20000);
    peer.on('error', give);
    peer.on('open', () => {
      if (open) return;
      const c = peer.connect(id, { reliable: true, serialization: 'json' }) as unknown as Conn;
      c.on('open', () => {
        open = true;
        clearTimeout(timer);
        done(through(c, () => peer.destroy()));
      });
    });
  });
}

const local = () => new URLSearchParams(location.search).get('net') === 'local';
export const openRoom = async (id: string) => (local() ? openLocal(id) : openPeer(id));
export const joinRoom = async (id: string) => (local() ? joinLocal(id) : joinPeer(id));
