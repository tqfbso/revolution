# Revolution II: Three.js ambitions

Status: plan, 14 December 2026 (Melbourne). Read with [ENGINE.md](ENGINE.md) (why Three.js),
[VISION.md](VISION.md) (art direction) and [ROADMAP.md](ROADMAP.md) (when).

## Why this document

Three.js has changed more in the last year than in the five before it. The WebGPU
renderer is no longer a port of the WebGL one: it now ships cascaded sun shadows, baked
and voxel global illumination, temporal upscaling, a GPU-driven meshlet pipeline,
clustered lights, order-independent transparency and an in-page profiler, all written in
TSL (its node shading language) so one shader runs on WebGPU and WebGL2. Much of what
ENGINE.md said "we build lighting quality ourselves" is now in the box. This document
says which of it we take, where in the roadmap, and the rules every thread follows when
it writes rendering code.

**How this was checked.** We pin `three@0.187.0` (r187, 30 October 2026, the latest on
npm today). threejs.org is not reachable from the build container, so every claim below
was read from the r187 package itself (the class doc comments that the threejs.org docs
are generated from) and the r187 example list (`examples/files.json` at tag `r187`).
Example links point at threejs.org, which serves the latest release; if one has been
renamed, search the examples page for the name.

## Where we stand (M1, `src/client/look.ts`)

- `WebGPURenderer`, AgX tone mapping, `SkyMesh`, a hand-made equirectangular sky for
  image-based light, distance fog.
- One `DirectionalLight` with a single 4096 shadow map stretched over 150 m by 150 m.
- Pre-pass (normals, depth, velocity), GTAO at half resolution with temporal filtering,
  TRAA at full resolution.
- Everything repeated is an `InstancedMesh`; soldiers are one skinned clone and one
  `AnimationMixer` each, with frustum culling switched off.

That is a solid base. The gaps are: shadow detail at street level, interiors that are
lit like the street, full-resolution rendering on a Retina screen, smoke and dust as
instanced boxes, and soldier cost that grows linearly with men.

## What to adopt

Ordered by value for this game, highest first. "Tier" says where it runs: H is the Mac
on WebGPU, L is the WebGL2 path.

### 1. Cascaded sun shadows (`SunLight`)

When: M1 polish. Tier: H and L.

`SunLight` (addons/lights) is a directional light with view-fitted cascaded shadow maps
that blend at the seams. It replaces our single 150 m map, which gives a soldier at
street zoom about 3.6 cm per shadow texel; cascades give centimetres near the camera and
still cover the whole block from the command view. `CSMShadowNode` is the more
configurable alternative, `TileShadowNode` splits one huge map into tiles if cascades
shimmer in our camera moves.

- Examples: [webgpu_lights_sunlight](https://threejs.org/examples/#webgpu_lights_sunlight),
  [webgpu_shadowmap_csm](https://threejs.org/examples/#webgpu_shadowmap_csm).
- Must call `SunLight.registerNode(SunLightNode)` before use with `WebGPURenderer`.

### 2. Baked light probe grids for interiors

When: M2. Tier: H and L.

Room clearing is a pillar, and today a room is lit by the same sky light as the street.
`LightProbeGrid` is a 3D grid of L2 spherical harmonic irradiance probes, baked fully on
the GPU (cube captures, projection and packing, no readback), with optional extra
bounces. Added to the scene it lights every node material by position: dark corridors,
warm bounce off a sunlit floor, a dim stairwell. It can bake a **range** of probes, so
after a collapse we re-bake only the cells around the broken parts, spread over a few
frames.

- One grid per building, about 1 m spacing inside, bake at mission load. Measure the
  bake time per building in the benchmark before relying on it.
- `LightMapper` can bake the same irradiance into a light map for static ground and
  facades if probes leak at thin walls.
- Examples: [webgpu_lightprobes](https://threejs.org/examples/#webgpu_lightprobes),
  [webgpu_lightprobes_complex](https://threejs.org/examples/#webgpu_lightprobes_complex),
  [webgpu_lightprobes_sponza](https://threejs.org/examples/#webgpu_lightprobes_sponza),
  [webgpu_lightmap_baking](https://threejs.org/examples/#webgpu_lightmap_baking).

### 3. Temporal upscaling (TAAU) instead of full-resolution TRAA

When: M1 polish. Tier: H.

Fabio's Mac renders at device pixel ratio 2, so every full-screen pass costs four times
a 1080p screen. `taau()` renders beauty, depth and velocity at a lower scale
(`pass.setResolutionScale(0.6)` or so) and reconstructs a full-resolution image with
anti-aliasing in one pass. It slots into our pipeline where `traa()` is now; the frame
time it saves pays for items 1, 2 and 5. MSAA stays off.

- Examples: [webgpu_upscaling_taau](https://threejs.org/examples/#webgpu_upscaling_taau),
  [webgpu_upscaling_fsr1](https://threejs.org/examples/#webgpu_upscaling_fsr1) (cheaper
  spatial fallback for L).

### 4. The Inspector in developer builds

When: now. Tier: H and L.

`three/addons/inspector/Inspector.js` assigned to `renderer.inspector` gives an in-page
panel with performance, timeline (GPU timestamps per pass and per compute), memory,
parameters and a TSL graph view. Put it behind `?inspect`. Every rendering pull request
reads its numbers from it or from `?bench`, not from guesses.

### 5. GPU particles, soft particles and real smoke

When: M2 for smoke and dust, M3 for blasts. Tier: H first.

Smoke grenades, plaster dust from a breach, brick dust from a collapse and muzzle smoke
are what make a fight read as real. Today they are instanced boxes. Three.js now has:

- TSL compute particles (storage buffers updated by a compute shader): thousands of
  particles for the cost of a draw.
  [webgpu_compute_particles](https://threejs.org/examples/#webgpu_compute_particles),
  [webgpu_tsl_vfx_flames](https://threejs.org/examples/#webgpu_tsl_vfx_flames),
  [webgpu_tsl_vfx_tornado](https://threejs.org/examples/#webgpu_tsl_vfx_tornado).
- `softParticles()` (addons/tsl/utils) fades particles where they meet walls and the
  ground, which kills the hard intersection lines of billboard smoke.
  [webgpu_particles_soft](https://threejs.org/examples/#webgpu_particles_soft).
- `oitPass()`: weighted blended order-independent transparency, so overlapping smoke
  clouds and dust do not pop when sorted.
  [webgpu_oit](https://threejs.org/examples/#webgpu_oit).
- `VolumeNodeMaterial` for raymarched volumes lit by the sun and its shadows: a smoke
  screen that the sun actually shines through, dust hanging in a room with light from a
  window. High tier only and kept subtle.
  [webgpu_volume_lighting](https://threejs.org/examples/#webgpu_volume_lighting),
  [webgpu_volume_lighting_traa](https://threejs.org/examples/#webgpu_volume_lighting_traa),
  [webgpu_volume_cloud](https://threejs.org/examples/#webgpu_volume_cloud).

The smoke that **blocks sight** lives in the simulation (deterministic); the GPU only
draws it. Low tier gets fewer, larger sprites.

### 6. Soldiers that scale to a company

When: M2 for a platoon, M5 for four sides. Tier: H and L.

- Instanced skinning: one draw for many men sharing a rig, each with its own animation
  time. [webgpu_skinning_instancing](https://threejs.org/examples/#webgpu_skinning_instancing),
  [webgpu_skinning_instancing_individual](https://threejs.org/examples/#webgpu_skinning_instancing_individual).
- Levels of detail from the Blender pipeline (already planned), switched by distance;
  far men use a cheap pose, not a full mixer update.
- Give skinned men a fixed, generous bounding sphere and turn frustum culling back on.
- Retargeting for CC0 animation sets:
  [webgpu_animation_retargeting](https://threejs.org/examples/#webgpu_animation_retargeting).

### 7. Readability without glow

When: M1 polish and M2. Tier: H and L.

The art direction forbids glow, outlines and rim light, but the player still has to see
men inside buildings. Two tools in the box fit the rule:

- **Occlusion dither:** fragments of walls between the camera and our men are dithered
  out in a small screen-space hole, so the wall is still there and the man is seen.
  [webgpu_tsl_occlusion_dither](https://threejs.org/examples/#webgpu_tsl_occlusion_dither).
- **Clipping groups:** cut a building above the selected floor so the player looks into
  the floor where the fight is. `ClippingGroup` applies planes to a subtree.
  [webgpu_clipping](https://threejs.org/examples/#webgpu_clipping).

Built in M1 (src/client/cutaway.ts), pulled forward after Fabio's playtest: both as a
`maskNode` on masked copies of the building materials, swapped in only for the buildings
that are cut or stand in a line of sight (a material that can discard loses the early
depth test), with full shadows kept. A per-building cut height rather than a
`ClippingGroup`, so the grey boxes, which share one material across buildings, cut too.
Silhouettes for our men behind walls read the opaque pre-pass depth.

### 8. Atmosphere and grade

When: M5 (time of day, weather). Tier: H and L.

- Exponential height fog (`exponentialHeightFogFactor` in core TSL) for morning haze
  that lies in streets, and scattering fog that takes colour from the sky.
  [webgpu_fog_height](https://threejs.org/examples/#webgpu_fog_height),
  [webgpu_custom_fog_scattering](https://threejs.org/examples/#webgpu_custom_fog_scattering).
- A 3D LUT per time of day for the muted palette (dawn, overcast, dusk, night vision).
  [webgpu_postprocessing_3dlut](https://threejs.org/examples/#webgpu_postprocessing_3dlut),
  [webgpu_color_grading](https://threejs.org/examples/#webgpu_color_grading).
- Light rain as compute particles at low density with no camera streaks, plus a single
  `wetness` uniform that darkens albedo and lowers roughness on upward faces.
  [webgpu_compute_particles_rain](https://threejs.org/examples/#webgpu_compute_particles_rain).
- Night: many muzzle flashes, fires and torches need many lights. `ClusteredLighting`
  (Forward+, up to 1024 lights) or `DynamicLighting` (light count changes without
  recompiling materials).
  [webgpu_lights_clustered_city](https://threejs.org/examples/#webgpu_lights_clustered_city),
  [webgpu_lights_dynamic](https://threejs.org/examples/#webgpu_lights_dynamic).

### 9. A district within the frame budget

When: spike before M5. Tier: H.

- `BatchedMesh`: many different geometries with one material in one draw, with
  per-instance visibility. A fit for building parts whose intact and broken variants are
  swapped by damage (today an index buffer and draw range per building).
  [webgpu_mesh_batch](https://threejs.org/examples/#webgpu_mesh_batch).
- `BundleGroup`: WebGPU render bundles for static scenery that is recorded once.
  [webgpu_performance_renderbundle](https://threejs.org/examples/#webgpu_performance_renderbundle).
- `MeshletDrawingPipeline` (experimental): set as `renderer.drawingPipeline`; compute
  shaders cull and pick a level of detail per 64-triangle cluster and draw all visible
  clusters in one indirect draw. Opaque and alpha-tested meshes only; anything else
  falls back to the normal path. This is the route to a dense district with lasting
  rubble and wrecks. Spike it on the M1 block before M5 and adopt only on numbers.
  [webgpu_meshlets_city](https://threejs.org/examples/#webgpu_meshlets_city),
  [webgpu_meshlets](https://threejs.org/examples/#webgpu_meshlets).

### 10. Global illumination on the high tier

When: experiment in M5. Tier: H.

- `ssgi()`: screen-space indirect light and occlusion with temporal filtering
  (presets in its doc comment: low is 1 slice by 12 steps). Cheap to try on top of the
  probes. [webgpu_postprocessing_ssgi](https://threejs.org/examples/#webgpu_postprocessing_ssgi).
- `vxgi()`: voxel cone tracing for dynamic light with static geometry; geometry changes
  need a re-voxelization. Our destruction is discrete (a part breaks on a tick), so a
  re-voxelization per collapse may be affordable. WebGPU only.
  [webgpu_vxgi](https://threejs.org/examples/#webgpu_vxgi).
- The path tracer example is a look-development reference, not a game feature: render
  a fixed view of the block offline and tune our real-time lighting against it.
  [webgpu_renderer_pathtracer](https://threejs.org/examples/#webgpu_renderer_pathtracer).

### Small things worth taking whenever they come up

- `renderer.compileAsync(scene, camera)` at load, with one of every effect on screen, so
  the first explosion does not hitch on a shader compile.
  [webgpu_compile_async](https://threejs.org/examples/#webgpu_compile_async).
- `reversedDepthBuffer: true` on the renderer for depth precision from 1.7 m to the
  horizon (coplanar rubble, decals, floors).
  [webgpu_reversed_depth_buffer](https://threejs.org/examples/#webgpu_reversed_depth_buffer).
- KTX2 compressed textures (already in ENGINE.md).
  [webgpu_loader_texture_ktx2](https://threejs.org/examples/#webgpu_loader_texture_ktx2).
- Procedural wear, dirt and damage masks in TSL with MaterialX noise (`mx_noise_float`,
  already used) and triplanar mapping for rubble that has no UVs.
  [webgpu_materialx_noise](https://threejs.org/examples/#webgpu_materialx_noise).
- `ReadbackBuffer` for reading compute results back, for profiling and debugging only.
- Decals: `DecalGeometry` for lasting scorch and craters; for thousands of bullet marks,
  write into a per-facade damage texture from a compute shader
  ([webgpu_compute_texture](https://threejs.org/examples/#webgpu_compute_texture)).

## What we do not take

| Feature                                                                  | Why not                                                      |
| ------------------------------------------------------------------------ | ------------------------------------------------------------ |
| Bloom, selective bloom, emissive glow                                    | Glow is banned by the art direction                          |
| Outline pass, rim or fresnel lighting                                    | Banned; readability comes from cards, rings and order lines  |
| Lens flare, anamorphic, chromatic aberration, film, retro, pixel effects | Not grounded realism                                         |
| Depth of field as tilt-shift                                             | Banned; reads as a toy                                       |
| Motion blur, camera shake                                                | Fabio found heavy rain dizzying; these carry the same risk   |
| Godrays                                                                  | Only if subtle and only inside dusty rooms; off by default   |
| Screen-space reflections                                                 | Few mirror surfaces; maybe wet streets on H in M5, no sooner |
| Gaussian splats                                                          | Cannot be destroyed or lit with the scene                    |
| Ocean, water, caustics, toon, XR                                         | Not this game                                                |

## Roadmap at a glance

| When      | Adopt                                                                                                                                                                                             |
| --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| M1 polish | `SunLight` cascades, TAAU, Inspector behind `?inspect`, `compileAsync`, reversed depth, culling on for soldiers                                                                                   |
| M2        | Light probe grid per building with ranged re-bake on collapse; compute smoke and dust with soft particles and OIT; instanced skinning for a platoon (occlusion dither and floor cut: built in M1) |
| M3        | Blast effects (compute particles, short volumetric dust), lasting scorch decals and facade damage texture                                                                                         |
| Before M5 | Spike: `BatchedMesh` for building parts, render bundles, meshlet pipeline on the M1 block                                                                                                         |
| M5        | Height fog, LUT per time of day, light rain with wetness, clustered lights at night, SSGI and VXGI experiments on H                                                                               |
| M7        | Low tier pass: FSR1 or plain resolution scale, fewer particles, no volumes                                                                                                                        |

Each line is a pull request with before and after screenshots at fixed `?view`s and
`?bench` numbers. A feature that misses the 16.6 ms budget on the Mac is switched to a
lower setting or left out, not merged with an excuse.

## Guidance for agents

Rules for any thread that writes rendering code. They override habits from older
Three.js tutorials, most of which teach the WebGL renderer.

1. **Import only from `three/webgpu`, `three/tsl` and `three/addons/...`.** Never use
   `WebGLRenderer`, `EffectComposer`, `ShaderMaterial`, `RawShaderMaterial`,
   `onBeforeCompile` or GLSL strings. Write shaders in TSL (`Fn`, node materials) so
   they run on both WebGPU and WebGL2.
2. **Use node materials** (`MeshStandardNodeMaterial` and friends). Change looks
   through `uniform()` values and node inputs, not by creating materials at runtime.
   Share one material per look.
3. **Post-processing goes through `THREE.RenderPipeline` in `src/client/look.ts`**, the
   single place passes are wired. Temporal effects (TRAA or TAAU) need MSAA off and
   the `velocity` output in the pre-pass MRT.
4. **The GPU never decides the battle.** Nothing from the renderer, a compute shader,
   a readback or Rapier may flow into the simulation worker. Line of sight, smoke that
   blocks sight, damage and collapse are simulated in integers in the worker; the
   renderer only shows them.
5. **Do not change the number of lights at runtime** without `DynamicLighting` or
   `ClusteredLighting`: a new light recompiles every lit material and hitches. Pool
   muzzle-flash lights; prefer a short emissive sprite with no glow.
6. **Warm pipelines at load** with `renderer.compileAsync` for every material and
   effect that can appear later.
7. **Repeated things are instanced** (`InstancedMesh`, `BatchedMesh`, instanced
   skinning). A pull request that adds draw calls in proportion to soldiers, pieces of
   rubble or particles is wrong.
8. **Every visual feature has a high and a low setting** through `LookOptions`, and
   works (perhaps simpler, perhaps off) under `?renderer=webgl2`. Treat compute shaders,
   VXGI, the meshlet pipeline and volumes as WebGPU only unless tested on WebGL2.
9. **Measure.** Report `?bench` for all fixed views before and after, and read pass
   costs from the Inspector. Attach before and after screenshots at the same `?view`.
10. **Respect the art direction:** no bloom, glow, outlines, rim or fresnel light,
    lens flare, chromatic aberration, tilt-shift, motion blur, camera shake or heavy
    rain. Weather and volumes are subtle. When unsure, keep it duller.
11. **Look in the examples first.** Before writing a technique, search
    [threejs.org/examples](https://threejs.org/examples/) for `webgpu_` and the addons
    under `node_modules/three/examples/jsm` (`tsl/display`, `lighting`, `lights`,
    `pipelines`, `tsl/utils`). Read the class doc comment in the installed version;
    it is the documentation and it matches our pin, unlike blog posts.
12. **Wrap experimental addons** (meshlets, VXGI, Inspector extensions) in one module
    of ours, so an API change between releases touches one file.
13. **Upgrading Three.js is its own pull request:** read the
    [migration guide](https://github.com/mrdoob/three.js/wiki/Migration-Guide) for every
    release skipped, run the benchmark and the screenshot views, and do nothing else in
    it.
14. **Dispose what you create** (geometries, materials, render targets, storage
    buffers) when a building part is swapped or a mission ends; check the memory tab.
