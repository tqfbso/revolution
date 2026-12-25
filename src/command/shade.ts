// The sun's shadows, kept cheap for a graphics card that shares its memory with everything else.
// Three's own node draws both halves, near and far, side by side on one big picture in three goes,
// and each go reads all of it from memory and writes it back, along with a colour nobody looks at.
// Here each half is its own layer with depth and nothing else, drawn in one go. The halves also
// take turns, one a frame, so no frame has to carry both.
import * as THREE from 'three/webgpu';
import {
  float,
  If,
  mix,
  normalWorld,
  positionView,
  reference,
  renderGroup,
  shadowPositionWorld,
  smoothstep,
  uniform,
  vec3,
  vec4,
} from 'three/tsl';
import type { SunLight } from 'three/addons/lights/SunLight.js';
import { SunLightNode } from 'three/addons/lights/SunLightNode.js';
import { SunShadowNode } from 'three/addons/lights/SunShadowNode.js';

/** What three's shadow keeps for each half and does not declare. */
interface Halves {
  mapSize: THREE.Vector2;
  radius: number;
  map: THREE.RenderTarget | null;
  camera: THREE.Camera;
  _cascadeData: THREE.Vector4[];
  updateMatrices(light: THREE.Light, camera: THREE.Camera): void;
  getMatrix(i: number): THREE.Matrix4;
  getCamera(i: number): THREE.Camera;
  getViewport(i: number): THREE.Vector4;
}
interface Inside {
  light: SunLight;
  shadow: Halves;
  shadowMap: THREE.RenderTarget;
  _atlasSize: THREE.Vector2;
  _filterShadow: object;
  depthLayer: number;
  setupShadowCoord(b: THREE.NodeBuilder, p: THREE.Node<'vec4'>): THREE.Node<'vec3'>;
  setupShadowFilter(b: THREE.NodeBuilder, o: object): THREE.Node<'float'>;
}
const HALVES = [0, 1];
/** how far the seam between the halves may move, of its distance, before one cannot wait for the
 * other */
const SEAM = 0.02;

/** Which halves the next drawing of the shadows is for. While the view changes quickly it draws
 * both and says so, and the next frame can go without. */
export const turn = { near: true, far: true, both: false };

class Shade extends SunShadowNode {
  private drawn: THREE.Vector4[] | null = null;
  private readonly was = HALVES.map(() => ({ at: new THREE.Matrix4(), data: new THREE.Vector4() }));

  setupRenderTarget(shadow: { mapSize: THREE.Vector2 }, builder: THREE.NodeBuilder) {
    const { x: w, y: h } = shadow.mapSize;
    // Sixteen bits: a step of a few centimetres, far finer than the bias.
    const depthTexture = new THREE.DepthTexture(w, h, THREE.UnsignedShortType);
    (depthTexture.image as { depth: number }).depth = 2;
    depthTexture.isArrayTexture = true;
    depthTexture.name = 'sun';
    depthTexture.compareFunction = THREE.LessEqualCompare;
    const shadowMap = (
      builder as unknown as {
        createRenderTarget(w: number, h: number, o: object): THREE.RenderTarget;
      }
    ).createRenderTarget(w, h, { count: 0, depth: 2, useArrayDepthTexture: true });
    shadowMap.depthTexture = depthTexture;
    this.drawn = null;
    return { shadowMap, depthTexture };
  }

  _setupCascades(builder: THREE.NodeBuilder, filterFn: unknown) {
    (builder as unknown as { observer: { hasNode: boolean } }).observer.hasNode = true;
    const me = this as unknown as Inside;
    const { shadow, shadowMap } = me;
    me._atlasSize.copy(shadow.mapSize);
    const bias = reference('normalBias', 'float', shadow).setGroup(renderGroup);
    const at = vec4(
      (shadowPositionWorld as THREE.Node<'vec3'>).add(normalWorld.mul(bias)),
      1,
    ).toVar();
    const deep = positionView.z.negate().toVar();
    const lit = float(1).toVar();
    // From the far half to the near one, so the near one fades into it.
    for (const i of [1, 0]) {
      const m = uniform(new THREE.Matrix4())
        .setGroup(renderGroup)
        .onRenderUpdate(() => shadow.getMatrix(i));
      const reach = uniform(new THREE.Vector4())
        .setGroup(renderGroup)
        .onRenderUpdate(() => shadow._cascadeData[i]);
      If(deep.greaterThanEqual(reach.x).and(deep.lessThan(reach.y)), () => {
        const c = me.setupShadowCoord(builder, m.mul(at)).toVar();
        const half = me.setupShadowFilter(builder, {
          filterFn,
          depthTexture: shadowMap.depthTexture,
          // Three's matrix is for the two side by side.
          shadowCoord: vec3(c.x.mul(2).sub(i), c.y, c.z),
          shadow: me._filterShadow,
          depthLayer: i,
        });
        lit.assign(mix(half, lit, smoothstep(reach.z, reach.y, deep)));
      });
    }
    return lit;
  }

  renderShadow(frame: THREE.NodeFrame) {
    const { shadow, shadowMap, light } = this as unknown as Inside;
    const { renderer, scene, camera } = frame as unknown as {
      renderer: THREE.WebGPURenderer;
      scene: THREE.Scene;
      camera: THREE.Camera;
    };
    HALVES.forEach((i) => {
      this.was[i].at.copy(shadow.getMatrix(i));
      this.was[i].data.copy(shadow._cascadeData[i]);
    });
    shadow.updateMatrices(light, camera);
    const now = shadow._cascadeData;
    const seam = this.drawn && Math.abs(now[0].y / this.drawn[0].y - 1) < SEAM;
    const far = this.drawn && Math.abs(now[1].y / this.drawn[1].y - 1) < SEAM;
    const both = !seam || !far;
    turn.both = both;
    this.drawn ??= HALVES.map(() => new THREE.Vector4());
    const { x: w, y: h } = shadow.mapSize;
    shadowMap.setSize(w, h, 2);
    const name = scene.name;
    scene.name = 'sun';
    for (const i of HALVES) {
      if (!both && !(i ? turn.far : turn.near)) {
        // This half stays as it was drawn, and so does where it was drawn from.
        shadow.getMatrix(i).copy(this.was[i].at);
        now[i].copy(this.was[i].data);
        continue;
      }
      this.drawn[i].copy(now[i]);
      const v = shadow.getViewport(i);
      shadowMap.viewport.set(w * (v.x - i), h * (1 - v.y - v.w), w * v.z, h * v.w);
      renderer.setRenderTarget(shadowMap, i);
      renderer.render(scene, shadow.getCamera(i));
    }
    scene.name = name;
  }
}

/** The light's own node, with these shadows. For `SunLight.registerNode`. */
export class SunNode extends (SunLightNode as unknown as new (light?: SunLight) => {
  light: SunLight;
}) {
  setupShadowNode() {
    return new Shade(this.light as unknown as ConstructorParameters<typeof SunShadowNode>[0]);
  }
}
