# Revolution II

A squad-scale tactical battle for the browser, by Fabio (Melbourne), who sets the vision and
plays the live build. He is not a programmer: write to him in plain words, outcome first.

## Where things are

- The default page is the battle-feel prototype (`src/field/`, `src/sim/field/`). The earlier
  block fight is still there at `?game=block`; `?bench`, `?view`, `?host` and similar go to it on
  their own.
- `/command/` is the company-scale scene Fabio is judging (`command/index.html`, `src/command/`,
  decision 008). It shares only the sound mixer and the noise functions with the rest.
- `/front/` is the base-building game Fabio asked for on 23 December 2026 ("The Velna", decision 012,
  design in `docs/FRONT.md`): rules in `src/sim/front/`, page in `src/front/`. It draws with
  Brodna's code in `src/command/`, so look at both pages after a change there. Card pictures come
  from `tools/front/icons.mjs`; `tools/front/battle.ts` plays wars without a screen.
- `docs/ROADMAP.md` opens with what is next and every future idea, and links the page where Fabio
  reads the same list: change both together. Its "Earlier directions" are a record, not a plan.
  `docs/VISION.md` holds the art direction, `docs/DECISIONS.md` the choices that are expensive to
  reverse (add an entry for a new one). `docs/archive/` is Revolution I and a dropped plan.
- `main` holds other games (Revolution and Heartland). Work here goes to `v2`, and never needs
  merging across.
- A push to `v2` publishes the live site about ten minutes later. `pages.yml` runs from `main` and
  rebuilds every game there from the tips of both branches.

## Checking a change

- `npx vitest run tests/<file>.test.ts` for what you touched, then `npm run lint`,
  `npm run format:check` and `npm run typecheck`. `npm test` takes under a minute; run it once at
  the end.
- For anything a player sees or clicks, follow the `verify` skill. Fabio wants before and after
  pictures of visual changes.
- Don't benchmark, compare old and new, or re-run passing tests unless the change is about speed,
  balance or frame cost, or Fabio asks. For a determinism or co-op bug, check as much as you need
  to.
- The pinned hash in `tests/determinism.test.ts` says whether the block battle changed. If it moves
  and the task was not to change the battle, the change is wrong; if it was, update it in the same
  pull request and say so there.
- The "Workers Builds: revolution" check (Cloudflare's copy of `main`) fails on every branch but
  `main`, whatever the change. Ignore it on a pull request.

## Things the code does not say

- The simulation must come out bit-identical in every browser, because co-op sends only orders.
  ESLint bans the unsafe `Math` calls and clocks in `src/sim`; it cannot see iteration over
  engine-ordered collections or state left over from an earlier battle, which have both to be
  avoided by hand.
- Nothing drawn may feed back into the simulation. Rules for the renderer are in
  `.claude/rules/rendering.md`; read it before changing `src/client` or `src/field`.
- Models in `public/models` are built by `npm run art` from the scripts in `art/`. Change the
  script, not the `.glb`.
- The sounds in `assets/audio/elevenlabs` cost Fabio credits. Reuse them; ask before generating
  more.

## Scope

Do what was asked. List other work worth doing at the end and leave it alone. Judge what other
agents and review bots say on its merits; only Fabio decides what the game should be.
