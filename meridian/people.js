import * as T from 'three';
import patrol from './patrol.mesh?raw';
import patrolLow from './patrolLow.mesh?raw';
import local from './local.mesh?raw';
import localLow from './localLow.mesh?raw';

const { sin, cos, PI } = Math;
const clamp = T.MathUtils.clamp;
const smooth = T.MathUtils.smoothstep;
const capacity = 96;
const rest = [
  [0, 0, 0],
  [0, 0.52, 0],
  ...[-1, 1].flatMap((s) => [
    [s * 0.2, 0.46, 0],
    [s * 0.2, 0.17, 0],
    [s * 0.09, 0, 0],
    [s * 0.09, -0.44, 0],
    [s * 0.09, -0.815, 0],
  ]),
].map((v) => new T.Vector3(...v));

// Blender sections are stored relative to their pivots. Assemble one mirrored
// rest mesh, assigning the cloth near each joint to both adjoining bones.
async function model(raw) {
  const bytes = Uint8Array.from(globalThis.atob(raw), (c) => c.charCodeAt(0));
  const stream = new globalThis.Blob([bytes])
    .stream()
    .pipeThrough(new globalThis.DecompressionStream('gzip'));
  const view = new DataView(await new globalThis.Response(stream).arrayBuffer());
  const positions = [],
    normals = [],
    colors = [],
    rig = [],
    index = [];
  const color = new T.Color();
  let p = 0;
  while (p < view.byteLength) {
    const key = String.fromCharCode(...new Uint8Array(view.buffer, p, 16)).split('\0')[0];
    const n = view.getUint32(p + 16, true),
      end = view.getUint32(p + 20, true);
    p += 24;
    const base = ['torso', 'head', 'upper', 'fore', 'thigh', 'shin'].indexOf(key);
    for (const s of base < 2 ? [1] : [-1, 1]) {
      const joint = base + (base >= 2 && s === 1 ? 5 : 0),
        origin = rest[joint];
      const offset = positions.length / 3;
      for (let i = 0; i < n; i++) {
        const j = p + i * 13;
        const y = view.getInt16(j + 2, true) / 5000;
        positions.push(
          origin.x + (s * view.getInt16(j, true)) / 5000,
          origin.y + y,
          view.getInt16(j + 4, true) / 5000,
        );
        normals.push(
          (s * view.getInt8(j + 6)) / 127,
          view.getInt8(j + 7) / 127,
          view.getInt8(j + 8) / 127,
        );
        color.setRGB(
          view.getUint8(j + 9) / 255,
          view.getUint8(j + 10) / 255,
          view.getUint8(j + 11) / 255,
          T.SRGBColorSpace,
        );
        colors.push(color.r, color.g, color.b);
        let other = 0,
          w = 0;
        if (base === 2 || base === 4) {
          const d = base === 2 ? 0.29 : 0.44;
          if (y < -0.14) {
            other = joint + 1;
            w = 0.6 * (1 - smooth(y, -d - 0.035, -d + 0.066));
          } else w = 0.64 * smooth(y, -0.09, 0.045);
        } else if (base === 3 || base === 5) {
          if (base === 5 && y < -0.2) {
            other = joint + 1;
            w = 1 - smooth(y, -0.393, -0.29);
          } else {
            other = joint - 1;
            w = 0.53 * smooth(y, -0.075, 0.045);
          }
        }
        rig.push(joint, other, w, view.getUint8(j + 12));
      }
      for (let i = 0; i < end; i += 3) {
        const j = p + n * 13 + i * 4;
        index.push(
          offset + view.getUint32(j, true),
          offset + view.getUint32(j + (s > 0 ? 4 : 8), true),
          offset + view.getUint32(j + (s > 0 ? 8 : 4), true),
        );
      }
    }
    p += n * 13 + end * 4;
  }
  const g = new T.BufferGeometry();
  for (const [key, array] of Object.entries({
    position: positions,
    normal: normals,
    color: colors,
    rig,
  }))
    g.setAttribute(key, new T.Float32BufferAttribute(array, key === 'rig' ? 4 : 3));
  g.setIndex(index);
  return g;
}

// Each instance reads one row of bone transforms. Reuse the pose for the
// depth pass so shadows follow the feet and shoulders through every step.
function batch(scene, geometry) {
  const width = 4 * rest.length;
  const data = new Float32Array(width * 4 * capacity);
  const texture = new T.DataTexture(data, width, capacity, T.RGBAFormat, T.FloatType);
  const material = new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.89 });
  const mesh = new T.InstancedMesh(geometry, material, capacity);
  mesh.setColorAt(0, new T.Color());
  mesh.customDepthMaterial = new T.MeshDepthMaterial({ depthPacking: T.RGBADepthPacking });
  material.onBeforeCompile = mesh.customDepthMaterial.onBeforeCompile = (shader) => {
    shader.uniforms.poseAtlas = { value: texture };
    shader.vertexShader =
      `
      attribute vec4 rig;
      uniform highp sampler2D poseAtlas;
      mat4 joint(float bone){
        ivec2 p=ivec2(int(bone)*4,gl_InstanceID);
        return mat4(texelFetch(poseAtlas,p,0),texelFetch(poseAtlas,p+ivec2(1,0),0),
          texelFetch(poseAtlas,p+ivec2(2,0),0),texelFetch(poseAtlas,p+ivec2(3,0),0));
      }
    ` +
      shader.vertexShader
        .replace(
          'void main() {',
          `void main() {
      mat4 pose=joint(rig.x)*(1.-rig.z)+joint(rig.y)*rig.z;`,
        )
        .replace('#include <begin_vertex>', 'vec3 transformed=(pose*vec4(position,1.)).xyz;')
        .replace('#include <beginnormal_vertex>', 'vec3 objectNormal=mat3(pose)*normal;')
        .replace(
          '#include <color_vertex>',
          `
      vColor=vec4(color,1.);
      if(rig.w==1. || rig.w==2.) vColor.rgb*=instanceColor.rgb;
      if(rig.w==3.) vColor.rgb*=vec3(.47,.36,.31)+instanceColor.rrr*.65;
      if(rig.w==4.) vColor.rgb*=.5+instanceColor.g*6.;
      if(rig.w==5.) vColor.rgb*=.45+instanceColor.b*2.;
    `,
        );
  };
  mesh.count = 0;
  mesh.castShadow = mesh.receiveShadow = true;
  mesh.frustumCulled = false;
  mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
  scene.add(mesh);
  return { mesh, data, texture };
}

function contactShadows(scene) {
  const d = new Uint8Array(64 * 64 * 4);
  for (let i = 0; i < 4096; i++) {
    const r = Math.hypot((i % 64) - 31.5, Math.floor(i / 64) - 31.5) / 32;
    d[i * 4 + 3] = Math.round(130 * (1 - smooth(r, 0.04, 1)) ** 2);
  }
  const map = new T.DataTexture(d, 64, 64);
  map.magFilter = T.LinearFilter;
  map.needsUpdate = true;
  const mesh = new T.InstancedMesh(
    new T.PlaneGeometry(1, 1).rotateX(-PI / 2),
    new T.MeshBasicMaterial({
      map,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -2,
    }),
    capacity * 3,
  );
  mesh.frustumCulled = false;
  mesh.count = 0;
  scene.add(mesh);
  return mesh;
}

const palette = [
  0xa74d32, 0xc78f46, 0x384e6c, 0x608992, 0x653b46, 0x95806a, 0x47796e, 0xcebaa0, 0x43445a,
].map((c) => new T.Color(c));
const patches = [new T.Color(0xff453e), new T.Color(0x368bff)];
const formation = [
  [-0.54, 0.99],
  [0.8, 0.39],
  [-0.97, -0.45],
  [0.36, -1.09],
];

export async function people(scene) {
  const batches = (await Promise.all([patrol, patrolLow, local, localLow].map(model))).map((g) =>
    batch(scene, g),
  );
  const shadows = contactShadows(scene);
  const states = new Map();
  const bones = rest.map(() => new T.Matrix4());
  const inverse = rest.map((v) => new T.Matrix4().makeTranslation(-v.x, -v.y, -v.z));
  const tmp = new T.Matrix4(),
    root = new T.Matrix4(),
    rot = new T.Euler();
  const v = new T.Vector3(),
    frustum = new T.Frustum(),
    sphere = new T.Sphere(v, 2.5);
  function bone(i, parent, x, y, z, pitch, yaw = 0, roll = 0) {
    const m = bones[i].makeRotationFromEuler(rot.set(pitch, yaw, roll, 'YXZ')).setPosition(x, y, z);
    if (parent >= 0) m.premultiply(bones[parent]);
  }
  function shadow(x, z, w, h) {
    tmp.makeScale(w, 1, h).setPosition(x, 0.016, z).premultiply(root);
    shadows.setMatrixAt(shadows.count++, tmp);
  }
  // Simple fictional silhouette carried across the uniform. Its pose is read
  // from the two animated palms, including the shoulder sway during a run.
  const kit = new T.InstancedMesh(
    new T.BoxGeometry(),
    new T.MeshStandardMaterial({ roughness: 0.7 }),
    capacity * 6,
  );
  kit.frustumCulled = false;
  kit.castShadow = true;
  scene.add(kit);
  const grip = new T.Vector3(),
    support = new T.Vector3(),
    direction = new T.Vector3(),
    orient = new T.Quaternion(),
    forward = new T.Vector3(0, 0, 1);
  const transform = new T.Matrix4(),
    basis = new T.Matrix4(),
    size = new T.Vector3();
  const colours = [0x252829, 0x384044, 0x544f3e, 0x171819].map((c) => new T.Color(c));
  function carried() {
    grip.set(0, -0.29, 0).applyMatrix4(bones[8]);
    support.set(0, -0.29, 0).applyMatrix4(bones[3]);
    direction.subVectors(support, grip).normalize();
    orient.setFromUnitVectors(forward, direction);
    basis.compose(grip, orient, size.setScalar(1)).premultiply(root);
    function detail(y, z, w, h, d, i) {
      transform.makeScale(w, h, d).setPosition(0, y, z).premultiply(basis);
      kit.setMatrixAt(kit.count, transform);
      kit.setColorAt(kit.count++, colours[i]);
    }
    detail(0.041, 0.075, 0.079, 0.118, 0.39, 0);
    detail(0.055, 0.431, 0.047, 0.049, 0.4, 3);
    detail(0.04, 0.29, 0.081, 0.092, 0.234, 2);
    detail(0.036, -0.188, 0.072, 0.095, 0.18, 1);
    detail(0.12, 0.04, 0.046, 0.054, 0.13, 3);
    detail(-0.07, 0.131, 0.05, 0.156, 0.086, 0);
  }
  return function update(squads, civilians, time, dt, camera) {
    frustum.setFromProjectionMatrix(
      tmp.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse),
    );
    kit.count = 0;
    shadows.count = 0;
    for (const b of batches) b.mesh.count = 0;
    function person(unit, k, civil) {
      const id = unit.id * 4 + k,
        seed = id * 2.39996;
      const key = civil ? 'c' + id : id;
      let state = states.get(key);
      if (!state) {
        state = { angle: unit.yaw, step: (id * 0.618) % 1, speed: unit.speed, duck: 0 };
        states.set(key, state);
      }
      const delta = unit.yaw - state.angle;
      state.angle += Math.atan2(sin(delta), cos(delta)) * (1 - Math.exp(-10 * dt));
      const a = state.angle;
      let { x, z } = unit;
      if (!civil) {
        const [u, w] = formation[k];
        x += u * cos(a) + w * sin(a) + 0.09 * sin(seed);
        z += w * cos(a) - u * sin(a) + 0.09 * cos(seed);
      }
      v.set(x, 0.87, z);
      if (!frustum.intersectsSphere(sphere) || shadows.count >= capacity * 3) return;
      const near = camera.isOrthographicCamera
        ? (camera.top - camera.bottom) / camera.zoom < 13
        : v.distanceTo(camera.position) < 12;
      const { mesh, data } = batches[(civil ? 2 : 0) + (near ? 0 : 1)];
      const slot = mesh.count++;
      const scale = 0.996 + 0.036 * sin(seed + 1);
      root
        .makeRotationY(a + 0.085 * sin(seed))
        .scale(v.set(scale, scale, scale))
        .setPosition(
          x,
          unit.inside >= 0
            ? 0.226
            : Math.abs(x) >= 6.5 && Math.abs(x) < 35.5 && Math.abs(z) >= 8 && Math.abs(z) < 32
              ? 0.16
              : 0,
          z,
        );
      mesh.setMatrixAt(slot, root);
      mesh.setColorAt(
        slot,
        civil ? palette[Math.abs(unit.id * 5) % palette.length] : patches[unit.side],
      );
      shadow(0, 0, 1.22, 1);
      state.speed += (unit.speed - state.speed) * (1 - Math.exp(-12 * dt));
      const speed = state.speed / scale;
      const move = smooth(speed, 0.01, 0.72),
        run = smooth(speed, 1.55, 3.6);
      const alert = civil ? run : unit.fighting ? 1 : 0;
      const fear = civil ? run : 1 - unit.morale;
      state.duck += (alert - state.duck) * (1 - Math.exp(-7 * dt));
      const brace = state.duck;
      const stride = 1.12 + 0.37 * run + 0.055 * cos(seed);
      state.step = (state.step + (dt * speed) / stride) % 1;
      const cycle = state.step * 2 * PI;
      const breath = sin(time * 2.6 + seed);
      const hip =
        0.889 -
        0.045 * move -
        0.137 * brace -
        0.042 * fear +
        0.004 * breath -
        (0.024 + 0.019 * run) * cos(2 * cycle) * move;
      const sway = -0.026 * sin(cycle) * move + 0.014 * (1 - move) * sin(time * 1.3 + seed);
      const lean = 0.05 + 0.16 * run + 0.19 * brace + 0.055 * fear + 0.015 * breath;
      bone(0, -1, sway, hip, 0, lean, -0.14 * cos(cycle) * move, 0.032 * sin(cycle) * move);
      bone(
        1,
        0,
        0,
        0.52,
        0,
        -lean * 0.78 + 0.05 * fear + 0.02 * sin(time * 3 + seed),
        0.39 * sin(time * 0.93 + seed) * (1 - 0.66 * move) + 0.09 * sin(time * 2.07),
        -0.023 * breath,
      );
      for (const side of [-1, 1]) {
        const i = side === -1 ? 2 : 7;
        const phase = (state.step + (side === 1 ? 0.5 : 0)) % 1;
        const t = Math.max(0, 2 * phase - 1);
        const swing = sin(t * PI);
        const lift = (0.105 + 0.12 * run) * swing * move;
        const reach = phase < 0.5 ? 0.25 - phase : -0.25 * cos(PI * t);
        const dz = stride * reach * move + side * (0.085 + 0.055 * brace) * (1 - move);
        const dx = side * (0.047 + 0.061 * brace) * (1 - 0.54 * move) - sway;
        const dy = hip - 0.105 - lift;
        const length = clamp(Math.hypot(dx, dy, dz), 0.12, 0.815);
        const roll = Math.atan2(dx, dy);
        const upper =
          -Math.atan2(dz, Math.hypot(dx, dy)) -
          Math.acos(clamp((0.44 ** 2 + length ** 2 - 0.375 ** 2) / (0.88 * length), -1, 1));
        const knee = Math.acos(
          clamp((length ** 2 - 0.44 ** 2 - 0.375 ** 2) / (0.88 * 0.375), -1, 1),
        );
        bones[i + 2]
          .makeRotationFromEuler(rot.set(upper, 0, roll, 'ZXY'))
          .setPosition(sway + 0.09 * side, hip, 0);
        bone(i + 3, i + 2, 0, -0.44, 0, knee);
        v.set(0, -0.375, 0).applyMatrix4(bones[i + 3]);
        bones[i + 4]
          .makeRotationFromEuler(rot.set(0.32 * sin(2 * PI * t) * move, side * 0.093, 0))
          .setPosition(v);
        shadow(v.x, v.z + 0.045, 0.44 - 0.48 * lift, 0.63 - 0.68 * lift);
        const arm = -side * cos(cycle) * move;
        const bend = (civil ? 0.24 : 0.62) + 0.56 * run + 0.61 * brace;
        bone(
          i,
          0,
          side * 0.2,
          0.46,
          0,
          civil
            ? 0.18 + 0.49 * arm + 0.025 * breath
            : (side === 1 ? 0.28 : -0.68) - brace * 0.49 + 0.11 * arm,
          civil ? side * 0.18 : -side * 0.12,
          side * (civil ? 0.135 : 0.087),
        );
        bone(
          i + 1,
          i,
          0,
          -0.29,
          0,
          civil ? -bend - 0.15 * arm : side === 1 ? -1.9 - 0.32 * brace : -0.87 - 0.3 * brace,
          civil ? -side * 0.21 : -side * (side === 1 ? 0.16 : 0.52),
          -side * (civil ? 0.15 : 0.24),
        );
      }
      if (!civil) carried();
      for (let b = 0; b < bones.length; b++)
        tmp.multiplyMatrices(bones[b], inverse[b]).toArray(data, (slot * bones.length + b) * 16);
    }
    for (const squad of squads)
      if (!squad.hidden) for (let k = 0; k < 4 && k * 25 < squad.hp; k++) person(squad, k, false);
    for (const c of civilians) if (!c.hidden) person(c, 0, true);
    for (const { mesh, texture } of batches) {
      mesh.visible = mesh.count > 0;
      if (mesh.visible) {
        mesh.instanceMatrix.needsUpdate = true;
        mesh.instanceColor.needsUpdate = true;
        texture.needsUpdate = true;
      }
    }
    kit.instanceMatrix.needsUpdate = true;
    if (kit.instanceColor) kit.instanceColor.needsUpdate = true;
    shadows.instanceMatrix.needsUpdate = true;
  };
}
