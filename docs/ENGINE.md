# Revolution II: engine recommendation

Status: recommendation for Fabio's review, 14 December 2026 (Melbourne). It is proven or
overturned by the gates in M1 of [ROADMAP.md](ROADMAP.md).

## The call

**Keep the browser. Render with Three.js on WebGPU (its WebGL2 path as a lower tier).
Write the game in TypeScript as a deterministic simulation in a Web Worker, with lockstep
co-op. Model buildings as structure inside the simulation; do cosmetic debris physics
with Rapier on the client. Build every asset with headless Blender driven by Python.**

Confidence: moderate to high for the renderer and the browser, moderate for
determinism at this level of detail (it is the main thing M1 must prove), moderate for
the destruction split.

## The strongest case against it

A native engine (Unreal Engine 5 above all) would give a better picture, mature
destruction (Chaos), a navmesh, animation tools and a profiler on day one, for far less
work. If the only goal were the best-looking squad game, the browser is the wrong place.

It loses here for four reasons:

1. **The way this project works.** Claude builds in cloud containers through pull
   requests, CI tests every change, and Fabio plays a live link minutes after a merge.
   Unreal and Unity need licensed, heavy editors and multi-gigabyte builds that do not
   run in this loop. The browser keeps the build, test and play cycle in minutes.
2. **Co-op from a link** with no install is a pillar.
3. **The browser is now good enough.** WebGPU ships in Chrome, Edge, Safari 26 and
   Firefox (Windows since 141, Apple silicon Macs since 145), so compute shaders,
   storage buffers and modern lighting techniques are available on Fabio's Mac.
4. **Revolution I already proved the hard browser parts:** a worker simulation that is
   identical to the bit in four JavaScript engines, lockstep co-op over WebRTC, WebGPU
   rendering of thousands of units.

What we accept by staying: no built-in editor, navmesh, destruction or profiler. Each of
those is either built small and specific to this game, or taken from a library, and each
is a line in M1.

## Options weighed

| Option                        | For                                                                                    | Against                                                                                                         | Verdict    |
| ----------------------------- | -------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- | ---------- |
| **Three.js, WebGPURenderer**  | Used and understood in V1; node materials (TSL) and compute; small; code-only workflow | No editor or physics; we build lighting quality ourselves                                                       | **Chosen** |
| Babylon.js 8                  | More batteries: Havok physics, frame graph, mature WebGPU, good tooling                | Throws away V1 rendering knowledge; larger runtime; Havok's cross-browser determinism is not promised by vendor | Fallback   |
| PlayCanvas                    | Fast, good WebGPU                                                                      | Built around its cloud editor; weak fit for code and Blender scripts as the source of truth                     | No         |
| Unity 6 web export            | Strong renderer and tools                                                              | Large downloads, slow builds, licence activation in CI, web WebGPU still maturing, determinism hard             | No         |
| Godot 4 web export            | Free, good editor                                                                      | Web export renders through WebGL2, so the Mac would not get its best picture                                    | No         |
| Bevy (Rust to WebAssembly)    | ECS native, WebGPU native, determinism possible                                        | Young renderer, slow compile loop, everything else written from scratch                                         | No         |
| Own WebGPU engine             | Total control                                                                          | Tried as "Vesper Square" on `revolution-ii/block` and dropped; years of work for what Three.js gives            | No         |
| Native Unreal 5 (not browser) | Best picture and destruction                                                           | Breaks the build loop, the live link and co-op from a link                                                      | No         |

Godot and Unity web facts are as last checked and should be re-checked if either becomes
a serious option again.

## How the pieces fit

```
 main thread (presentation, floats allowed)       Web Worker (simulation, integers only)
 ┌───────────────────────────────────────┐ orders ┌─────────────────────────────────────┐
 │ input, camera, selection, UI          │ ─────> │ fixed tick (20 to 30 Hz)            │
 │ Three.js WebGPU renderer              │        │ soldiers, vehicles, weapons         │
 │ skinned soldiers, glTF buildings      │ <───── │ ballistics, suppression, morale     │
 │ Rapier: cosmetic debris only          │ state  │ structure graph of every building   │
 │ particles, decals, sound              │ events │ multi-storey navigation, 3D sight   │
 └───────────────────────────────────────┘        │ state hash every tick               │
            ▲  WebRTC (orders, hashes)            └─────────────────────────────────────┘
            ▼
       other players (lockstep)                    AI players send orders like humans
```

## Decisions inside the call

### Rendering

The detailed adoption plan and rules for agents are in
[THREEJS-AMBITIONS.md](THREEJS-AMBITIONS.md).

- `WebGPURenderer` with TSL node materials. Target techniques for the Mac: cascaded or
  virtual-like shadow maps for the sun, ground-truth ambient occlusion, temporal
  anti-aliasing, physically based materials with image-based lighting, decals for
  scorch and bullet marks, GPU particles for dust and smoke.
- **WebGL2 is a lower tier, not a constraint.** Features that need compute get a simpler
  path or are switched off there. The game must run under WebGL2; it need not look the
  same.
- Fabio's Mac is the reference device. A built-in benchmark of fixed views reports frame
  time, draw calls and triangles; budgets are written into it so a change that
  overspends fails loudly (lesson from V1 decisions 019 and 089).

### Simulation and determinism

- **Keep lockstep and bit-exact determinism.** The counterargument is real: with only a
  few hundred entities, a host could simply send state, and determinism becomes optional.
  It stays because it buys three things cheaply: tiny network traffic even when a
  building throws a thousand pieces, replays and save files as a list of orders, and the
  ability to run thousands of headless AI-versus-AI battles in CI as tests.
- Integer fixed-point maths, as in V1. V1 used Q22.10 on a 1 km map with a 2D grid. V2
  needs 3D positions, finer resolution inside buildings and ballistics, so the format is
  re-chosen in M1 (likely millimetre integers with explicit range checks) and the trig
  and square root helpers come from V1.
- **Navigation:** a voxel grid per floor (about 0.5 m) with portals for doors, stairs,
  breaches and holes, searched with deterministic A\* and a cache of routes. Rebuilt
  locally when a wall or floor changes.
- **Line of sight and ballistics:** rays through the same voxel and structure data, so
  the fight and the picture agree (V1 had two systems that could disagree by a cell).

### Destruction

- **In the simulation (deterministic):** each building is a graph of structural parts:
  wall panels, slabs, columns, beams, stairs, roof. Each part has a material, health and
  the parts it rests on. Damage breaks parts; a part with no support left falls and
  breaks what it lands on. A broken part changes navigation, cover and sight. This is
  the part that decides the battle, so it must be identical on every machine.
- **On the client (not deterministic, does not need to be):** pre-fractured pieces from
  Blender are thrown by Rapier when a part breaks, then settle and freeze into static
  rubble. Dust and smoke are particles. Nothing the client does can change who lives.
- **Fallback if the graph proves too coarse:** run `@dimforge/rapier3d-deterministic`
  (Rapier's build with cross-platform determinism) inside the simulation for large
  falling pieces only. Its cost and its hashes in four engines are measured in M1 before
  it is relied on.

### Assets

- Blender as a Python module (`bpy` from PyPI, 5.x) runs headless in the cloud container
  and in GitHub Actions; the full Blender download is blocked in the container's network
  but the PyPI package is reachable.
- One command rebuilds every asset: modelling scripts, rigging, retargeting of CC0
  animation, levels of detail (decimation), pre-fracture of building parts, export to
  glTF with meshopt geometry compression and KTX2 textures.
- Sources (`.py`, and `.blend` where a hand edit is unavoidable) and built outputs both
  live in the repository, so a fresh clone plays without Blender.

### What is reused from V1 code

Copied and adapted, not imported wholesale: `src/sim/fixed.ts`, `src/sim/rng.ts`, the
golden hash and cross-browser tools (`tools/golden.ts`, `tools/crossbrowser.mjs`), the
worker protocol pattern, `src/client/net.ts` (co-op transport), the governor and
performance test, the CI and Pages workflows, the content security policy and the lint
rules that guard the simulation.

## What would change the call

- If WebGPU on Fabio's Mac cannot hold 60 frames a second on the M1 test block at a
  reasonable resolution with shadows and occlusion: try Babylon.js on the same scene for
  one week before anything else.
- If bit-exact determinism with 3D ballistics and structure costs more than a few
  milliseconds a tick or keeps breaking: drop lockstep for host-authoritative state sync.
  Single player is unaffected.
- If headless Blender cannot produce a soldier Fabio rates as good: keep Blender for
  buildings and props, and source soldiers from a CC0 or paid kit.
