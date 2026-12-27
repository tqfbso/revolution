# Revolution

A browser RTS made for Fabio to play, not to sell. How the code is built is in
[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## Branches and builds

- `main` is two games from one code base: Revolution, and Revolution: Heartland when built
  with `HEARTLAND=1`. A change to shared code has to work in both.
- `REMASTER=1` builds the first game a third time, with the look and sound of Revolution II's battle
  "The Velna" (`src/remaster`, `remaster/`, decision 203). Same rules, so it never touches `src/sim`.
- `v2` is Revolution II, a different, squad-scale game with a `CLAUDE.md` and rules of its own. For
  work on it, start from `origin/v2` and read those. The two have grown apart, so don't merge one
  into the other. `docs/v2/` and `docs/V2-ROADMAP.md` here describe an earlier idea of it.
- A merge to `main` is a release: the live site rebuilds from it. GitHub accepts changes to it only
  through a pull request with `build`, `engines` and `orders` green.
- The Cloudflare check ("Workers Builds") has failed on every branch but `main`, whatever the change.

## Simulation (`src/sim`)

Co-op players exchange orders, not positions, so every browser has to compute the same battle to
the bit. Lint catches the banned `Math` functions and clocks. It doesn't catch these:

- A fraction kept in the state. Quantities are integers; `src/sim/fixed.ts` has the helpers.
- An order of work that depends on a hash map or on anything but entity index.
- Scratch arrays that still hold numbers from an earlier game in the same session (decision 167).

The pinned hashes in `tests/sim.test.ts`, `tests/determinism.test.ts` and
`tests/heartland.test.ts` (which the three-browser check in CI does not play) move whenever the battle
does. If you meant to change the battle, update them in the same pull request and say why. If you
didn't, the change has a bug.

## Checks

- While working, run the tests for what you changed, once: `npx vitest run tests/<name>.test.ts`.
- At the end, run once: `npm run lint`, `npm run format:check`, `npm run typecheck`, `npm test`.
  The full suite plays whole battles and takes about three minutes.
- Don't re-run passing tests. Benchmark or compare old and new only when the change is about
  speed or balance, or when Fabio asks. For a desync or another bug that is hard to reproduce,
  check as much as you need.
- For anything that shows on screen, use the `verify` skill.

## Fabio's standing decisions

- Buildings are as tough as they should be ("perfect now"). Change how they fall, not how long
  they take.
- Grounded realism: real infantry proportions, muted colours, no glow or rim light, no gore, no
  science fiction. Units are made visible with flashes, tracers and dust.
- Rain stays subtle. Heavy rain made him dizzy.
- Men and drones are cheap and many, tanks are scarce. Massing tanks must not win.

`docs/DECISIONS.md` holds the rest, with reasons. It is very long, so search it for the topic or
the number a comment cites. A choice that would be expensive to reverse gets a new entry at the end.

## Scope

Do what was asked. List other work worth doing at the end and leave it alone. Weigh what other
agents and review bots say on its merits: check a claim against the code before acting on it.
