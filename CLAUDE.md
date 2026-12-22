# Revolution

Browser battle games by Fabio (Melbourne), who sets the vision and plays the live build. He
is not a programmer: write to him in plain words, outcome first.

## Which game is where

- `main`: Revolution (the army RTS) and Revolution: Heartland, one code base. `HEARTLAND=1` at
  build time makes Heartland; what differs hangs on `LARGE` in `src/sim/size.ts`.
- `v2`: Revolution II, a separate game with its own tree. For work on it, start from
  `origin/v2` and read the `CLAUDE.md` and `.claude/rules/` there, because this file does not
  cover it. `docs/v2/` and `docs/V2-ROADMAP.md` on `main` describe an earlier, dropped plan.

A push to `main` or `v2` publishes the live site about ten minutes later, all three games
together (`.github/workflows/pages.yml`). Merging is a release, so check first that Fabio has
not asked to keep the live build as it is while he plays it.

## Checking a change

- `npx vitest run tests/<file>.test.ts` for what you touched, or
  `npx vitest run --changed origin/main` to let Vitest pick. Then `npm run lint`,
  `npm run format:check` and `npm run typecheck`.
- The full `npm test` plays whole games and takes several minutes; run it once at the end, in
  the background, when `src/sim` changed. CI runs it on every pull request, and plays shorter
  versions of Revolution's two pinned games in three browsers. Heartland is not played there.
- For anything a player sees or clicks, follow the `verify` skill. Fabio wants before and after
  pictures of visual changes.
- Don't benchmark, compare old and new, or re-run passing tests unless the change is about speed
  or balance, or Fabio asks. For a determinism or co-op bug, check as much as you need to.
- The pinned hashes in `tests/determinism.test.ts`, `tests/heartland.test.ts` and
  `tests/sim.test.ts` say whether the game itself changed. If one moves and the task was not to
  change the game, the change is wrong; if it was, update the hash in the same pull request and
  say so there.
- The "Workers Builds: revolution" check (Cloudflare's copy of `main`) fails on every branch but
  `main`, whatever the change. Ignore it on a pull request.

## Things the code does not say

- The simulation must come out bit-identical in every browser, because co-op sends only orders.
  ESLint bans the unsafe `Math` calls and clocks in `src/sim`; it cannot see iteration over
  engine-ordered collections or state left over from an earlier game, which have both to be
  avoided by hand.
- Units are told apart by markers, flashes and dust. Fabio ruled out outlines, rim light and glow
  round units, and stretched proportions.
- `docs/DECISIONS.md` is the log of why, about 4,000 lines. Search it by number (comments cite
  "decision 148") or by word instead of reading it whole. Add an entry for a choice that would be
  expensive to reverse.
- `docs/ROADMAP.md` is the plan. Model names in it and in `docs/URBAN.md` record how old work was
  split, and are not instructions.

## Scope

Do what was asked. List other work worth doing at the end and leave it alone. Judge what other
agents and review bots say on its merits; only Fabio decides what the game should be.
