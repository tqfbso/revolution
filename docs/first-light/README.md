# First Light · realism study

[Download the standalone build](First-Light.html) with GitHub's **Download raw file** button. Open the saved HTML in a current browser with hardware acceleration enabled. The single-player build includes the art, code and worker. It can run offline. Online co-op still needs a connection.

![First Light title in WebKit](Portrait.jpg)

## Try it

- **Enter campaign** opens the City of Ash campaign at First Light. Take command, select a friendly infantry squad outdoors, then click **Follow squad** or press **F3**. With no selection, the camera looks for an eligible squad near the objective. Use Q and E to orbit, scroll to zoom and click the return button to go back to command. On a Mac the function key may require Fn.
- **Inspect scene** opens the model viewer. Drag to orbit. Click **Idle** to cycle through walking and kneeling. Try **Vehicle → Orbit** and **Street → Collapse**. Click a building bay to choose the starting point. Use **Reset** to restore it. Click **Dawn** for dusk lighting.
- **Main menu** opens the existing game modes. Choose **Street view** to revisit the title.

![Squad follow during the first campaign operation](Squad.jpg)

## Design and implementation

Preserve the original command decisions, people, economy and consequences for the city. Make a squad recognizable when the camera travels from a city map to the pavement. The campaign keeps its deterministic simulation, contact and scoring rules. This branch changes presentation and camera control. The Vesper Square experiment stays separate.

The character uses six custom sections with mirrored limbs. Blender generates vertex colours, folds, straps and local shading. The browser decodes the compressed geometry once and uses the existing animated joint transforms in instanced batches. Nearby infantry use the detailed model within a per-faction budget. Distant troops retain the game models. Section boundaries can show during extreme poses.

The inspection scene uses the same character mesh with its own lighting, surface materials and depth of field. The municipal truck and seven-bay facade currently live only in that scene. The collapse uses timed structural motion, ballistic fragments and expanding dust. It does not affect campaign paths or casualties.

![Municipal vehicle in WebKit](Utility.jpg)

## Rebuild

Use Node 24 and npm. Blender 4.3.2 is only needed to regenerate the art. The scripts overwrite the corresponding Blender files and meshes. Save hand edits separately before regenerating.

```sh
npm ci
blender -b -t 2 --factory-startup -P art/figure.py
blender -b -t 2 --factory-startup -P art/utility.py
npm test
npm run build
node tools/standalone.mjs
cp dist/Revolution-II.html docs/first-light/First-Light.html
```

[Character source](../../art/Figure.blend) · [Truck source](../../art/Utility.blend) · [Exporter](../../art/bake.py)

## Next steps

- [ ] Profile Safari and Chrome on Apple silicon at command height and in squad follow. Measure initial load, worst frame time and memory at the busiest intersection.
- [ ] Replace rigid joints with skinning, foot placement on slopes and natural turns. Review transitions between detailed and distant models.
- [ ] Add camera obstruction handling, then compare several squad views in motion with the inspection scene.
- [ ] Bring a single block into the campaign with moving civilians, traffic, weather and damage states shared by rendering and simulation. Verify rerouting, visibility and evacuation around debris.
- [ ] Playtest the opening operations across difficulty levels. Track first contact, objective changes and recovery after a lost district. Extend the art to other districts after this pass.
