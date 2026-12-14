// Which game the page runs. The battle-feel prototype is the default; the block fight of M1
// and M2 stays at ?game=block, and its developer and co-op views go there on their own.
const params = new URLSearchParams(location.search);
const BLOCK_KEYS = [
  'host',
  'join',
  'net',
  'battle',
  'viewer',
  'bench',
  'measure',
  'charges',
  'view',
  'watch',
  'skip',
];
const block = params.get('game') === 'block' || BLOCK_KEYS.some((k) => params.has(k));

if (block) void import('./client/main');
else
  void import('./field/main').then((m) =>
    m.startField().catch((err: unknown) => {
      const el = document.createElement('div');
      el.id = 'error';
      el.textContent = `Could not start: ${err instanceof Error ? err.message : String(err)}`;
      document.body.appendChild(el);
      console.error(err);
    }),
  );
