---
paths:
  - 'src/client/**'
  - 'src/field/**'
---

# Rendering code

Most Three.js tutorials teach the old WebGL renderer; this game uses the WebGPU one. Why each
technique was chosen, and what is planned, is in `docs/THREEJS-AMBITIONS.md`.

1. Import from `three/webgpu`, `three/tsl` and `three/addons/...`, and write shaders in TSL
   (`Fn`, node materials), because one TSL shader runs on both WebGPU and WebGL2.
   `WebGLRenderer`, `EffectComposer`, `ShaderMaterial`, `onBeforeCompile` and GLSL strings do
   not work with this renderer.
2. Share one node material per look and change it through `uniform()` values and node inputs. A
   material created during play compiles a new pipeline and drops frames.
3. The block fight's passes are wired in one place, `THREE.RenderPipeline` in
   `src/client/look.ts`. The temporal
   passes need MSAA off and the `velocity` output of the pre-pass.
4. Nothing from the renderer, a compute shader, a readback or Rapier may reach the simulation
   worker, because co-op needs the same battle on every machine. Sight, smoke that blocks sight,
   damage and collapse are simulated in integers in the worker; the renderer shows them.
5. Keep the number of lights fixed during play: a new light recompiles every lit material. Pool
   muzzle-flash lights, or use a short emissive sprite.
6. Warm every material and effect that can appear later with `renderer.compileAsync` at load.
7. Draw repeated things instanced (`InstancedMesh`, `BatchedMesh`, instanced skinning), so draw
   calls do not grow with soldiers, rubble or particles.
8. A visual feature has a high and a low setting through `LookOptions` (block fight
   only; the field battle has no such setting yet) and works, perhaps simpler or off, under `?renderer=webgl2`. Treat compute shaders, VXGI, meshlets and volumes as
   WebGPU only unless tested on WebGL2.
9. Attach before and after screenshots from the same place (`?view` in the
   block fight, `?cam` in the field battle). When a change could cost frame time,
   report it before and after too: `?bench` for the block fight, the corner overlay at the same
   `?cam` for the field battle. Only Fabio's Mac gives numbers that mean anything.
10. Art direction: no bloom, glow, outlines, rim or fresnel light, lens flare, chromatic
    aberration, tilt-shift, motion blur, camera shake or heavy rain (it made Fabio dizzy).
    Weather and volumes are subtle. When unsure, keep it duller.
11. Before writing a technique, look for it in `node_modules/three/examples/jsm` (`tsl/display`,
    `tsl/utils`, `lighting`, `lights`, `pipelines`) and read the class doc comment there: it
    matches the version we pin. The cloud cannot open threejs.org; the example sources are on
    raw.githubusercontent.com at the matching release tag.
12. Keep each experimental addon (meshlets, VXGI, Inspector extensions) behind one module of
    ours, so an API change touches one file.
13. Upgrade Three.js in a pull request of its own: read the
    [migration guide](https://github.com/mrdoob/three.js/wiki/Migration-Guide) for every release
    skipped, then run the benchmark and the screenshot views.
14. Dispose of geometries, materials, render targets and storage buffers when a building part is
    swapped or a mission ends.
