// The miniature on the first and the last sheet: one picture of the town, cut out of the battlefield
// as a block, with the height of every point beside it (tools/front/model). Put back at those heights
// it is a solid thing again that can be turned a little and flown into. It draws in a thread of its
// own, so it turns smoothly while the page loads the battlefield.
import type { Say, Stage } from './model';

/** the picture: how it was taken, in the measures of the town */
const MID = [20, 4, -60];
const [PITCH, YAW, FAR, FOV] = [34, -50, 640, 21].map((v, i) =>
  i === 2 ? v : (v * Math.PI) / 180,
);
/** its size, and the size of the frame the camera saw: below it there is room for the edge */
const [W, H, SEEN] = [3840, 2420, 2160];
/** metres that the darkest and the lightest height stand for */
const [LOW, HIGH] = [-14, 50];
const GRID = [960, 605];
/** how far it turns either way, in radians: by itself, and after the pointer */
const [SWAY, LEAN] = [0.075, 0.05];
/** seconds for one turn there and back */
const TURN = 34;
/** seconds it takes to fly in */
const DIVE = 1.1;
/** where the flags of whoever won stand */
const FLAGS = [
  [111, 9, -115],
  [-53, 29, -166],
  [122, 14, -46],
  [38, 3.5, -128],
  [-44, 4, -52],
];
/** the corners of a cloth of eight strips */
const CLOTH = Array.from({ length: 8 }, (_, i) =>
  [0, 1, 2, 2, 1, 3].map((k) => 4 + i * 2 + k),
).flat();
/** Milliseconds between two pictures that are too many, and how long that may go on. A computer that
 *  slow needs its strength to load the battlefield: the miniature then stands still. It tries again
 *  after REST, and waits twice as long each time that fails. */
const [SLOW, PATIENCE, REST] = [120, 1500, 6000];
/** the most pixels worth drawing */
const MOST = 8e6;

type V = [number, number, number];
const cross = (a: V, b: V): V => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const unit = (a: V): V => {
  const l = Math.hypot(...a);
  return [a[0] / l, a[1] / l, a[2] / l];
};
const EYE: V = [
  MID[0] + Math.sin(YAW) * Math.cos(PITCH) * FAR,
  2 + Math.sin(PITCH) * FAR,
  MID[2] + Math.cos(YAW) * Math.cos(PITCH) * FAR,
];
const AHEAD = unit([MID[0] - EYE[0], MID[1] - EYE[1], MID[2] - EYE[2]]);
const RIGHT = unit(cross(AHEAD, [0, 1, 0]));
const UP = cross(RIGHT, AHEAD);
const TAN = Math.tan(FOV / 2);
const vec = (v: readonly number[]) => `vec3(${v.map((n) => n.toFixed(7)).join(',')})`;

const HEAD = `#version 300 es
precision highp float;
uniform float turn;      // radians
uniform vec3 eye;        // where the camera is now
uniform vec4 box;        // the picture on the canvas: left, top, width, height, all from 0 to 1
const vec3 F = ${vec(AHEAD)}, R = ${vec(RIGHT)}, U = ${vec(UP)}, C0 = ${vec(EYE)}, MID = ${vec(MID)};
vec4 place(vec3 p) {
  vec3 q = p - MID;
  float s = sin(turn), c = cos(turn);
  p = MID + vec3(q.x * c + q.z * s, q.y, q.z * c - q.x * s);
  vec3 d = p - eye;
  float w = dot(d, F);
  vec2 n = vec2(dot(d, R) / ${((TAN * W) / SEEN).toFixed(7)}, dot(d, U) / ${TAN.toFixed(7)});
  // From the frame of the camera to the picture, and from there to the canvas.
  vec2 a = vec2((n.x + w) * 0.5, (w - n.y) * ${(SEEN / H / 2).toFixed(7)});
  vec2 b = box.xy * w + a * box.zw;
  return vec4(b.x * 2.0 - w, w - b.y * 2.0, w * clamp((w - 60.0) / 900.0, 0.0, 1.0), w);
}
vec3 along(vec2 uv, float y) {
  vec3 d = F + R * (uv.x * 2.0 - 1.0) * ${((TAN * W) / SEEN).toFixed(7)}
             + U * (1.0 - uv.y * ${((2 * H) / SEEN).toFixed(7)}) * ${TAN.toFixed(7)};
  return C0 + d * (y - C0.y) / d.y;
}`;
const RELIEF = `${HEAD}
uniform sampler2D high;
uniform float flat_;
// The picture is itself a view in perspective: carried with its own depth, it lies straight.
out vec3 on;
void main() {
  ivec2 g = ivec2(gl_VertexID % ${GRID[0]}, gl_VertexID / ${GRID[0]});
  vec2 at = (vec2(g) + 0.5) / vec2(${GRID[0]}.0, ${GRID[1]}.0);
  float y = flat_ > 0.5 ? -9.0 : texelFetch(high, g, 0).r * ${(HIGH - LOW).toFixed(1)} + ${LOW.toFixed(1)};
  if (flat_ > 0.5) at = vec2(gl_VertexID & 1, gl_VertexID >> 1);
  vec3 p = along(at, y);
  float w = dot(p - C0, F);
  on = vec3(at * w, w);
  gl_Position = place(p);
}`;
const PAINT = `#version 300 es
precision highp float;
uniform sampler2D map;
uniform float flat_;
in vec3 on;
out vec4 c;
void main() {
  c = textureProj(map, on);
  if (flat_ < 0.5 && c.a < 0.35) discard;
  c.rgb *= c.a;
}`;
const FLAG = `${HEAD}
in vec4 spot;            // where it stands, and which corner of pole or cloth
uniform float now;
uniform vec2 px;
out float shade;
void main() {
  int k = int(spot.w);
  bool cloth = k >= 4;
  float a = cloth ? float((k - 4) >> 1) / 8.0 : float(k & 1);
  float b = cloth ? float(k & 1) : float((k >> 1) & 1);
  vec4 p = place(spot.xyz + vec3(0.0, cloth ? 12.0 + b * 5.0 : b * 17.0, 0.0));
  // It ripples more toward its free end, and hangs a little.
  float roll = a * 7.0 - now * 3.2 + spot.x;
  float wave = cloth ? a * (0.45 + 0.4 * sin(roll)) : 0.0;
  shade = cloth ? 1.0 + 0.13 * min(1.0, a * 3.0) * cos(roll) : 0.0;
  p.x += (cloth ? a * 58.0 : (a - 0.5) * 4.6) * px.x * p.w;
  p.y -= wave * 9.0 * px.y * p.w;
  gl_Position = p;
}`;
const DYE = `#version 300 es
precision highp float;
uniform vec3 colour;
in float shade;
out vec4 c;
void main() { c = vec4(shade > 0.0 ? colour * shade : vec3(0.2, 0.22, 0.23), 1.0); }`;

let gl: WebGL2RenderingContext;
let canvas: OffscreenCanvas;
let stage: Stage = { w: 1, h: 1, ratio: 1, box: [0, 0, 1, 1] };
let lean = 0;
let want = 0;
let dive = -1;
/** draws one more picture, once it stands still */
let again = () => {};

const program = (v: string, f: string) => {
  const p = gl.createProgram();
  for (const [type, text] of [
    [gl.VERTEX_SHADER, v],
    [gl.FRAGMENT_SHADER, f],
  ] as const) {
    const s = gl.createShader(type)!;
    gl.shaderSource(s, text);
    gl.compileShader(s);
    gl.attachShader(p, s);
  }
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS))
    throw new Error(gl.getProgramInfoLog(p) ?? 'link');
  const at = new Map<string, WebGLUniformLocation | null>();
  return {
    p,
    u: (n: string) => {
      if (!at.has(n)) at.set(n, gl.getUniformLocation(p, n));
      return at.get(n)!;
    },
  };
};
const picture = async (url: string, slot: number, fine: boolean) => {
  const b = await createImageBitmap(await (await fetch(url)).blob(), {
    premultiplyAlpha: 'none',
    colorSpaceConversion: 'none',
  });
  gl.activeTexture(gl.TEXTURE0 + slot);
  gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, b);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  if (fine) gl.generateMipmap(gl.TEXTURE_2D);
  gl.texParameteri(
    gl.TEXTURE_2D,
    gl.TEXTURE_MIN_FILTER,
    fine ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR,
  );
  b.close();
};
const size = () => {
  const k = Math.min(stage.ratio, Math.sqrt(MOST / (stage.w * stage.h)));
  canvas.width = Math.round(stage.w * k);
  canvas.height = Math.round(stage.h * k);
};

async function begin(m: Extract<Say, { k: 'begin' }>) {
  ({ canvas, stage } = m);
  const c = canvas.getContext('webgl2', { alpha: true, antialias: false });
  if (!c) throw new Error('no webgl2');
  gl = c;
  size();
  await Promise.all([picture(m.files[0], 0, true), picture(m.files[1], 1, false)]);
  await picture(m.files[2], 2, false);
  const relief = program(RELIEF, PAINT);
  const flag = m.flags ? program(FLAG, DYE) : null;
  // Two triangles for every four neighbours, the far rows first.
  const [gw, gh] = GRID;
  const tri = new Uint32Array((gw - 1) * (gh - 1) * 6);
  let n = 0;
  for (let j = 0; j < gh - 1; j++)
    for (let i = 0; i < gw - 1; i++) {
      const a = j * gw + i;
      tri.set([a, a + gw, a + 1, a + 1, a + gw, a + gw + 1], n);
      n += 6;
    }
  const mesh = gl.createVertexArray();
  gl.bindVertexArray(mesh);
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, tri, gl.STATIC_DRAW);
  const poles = gl.createVertexArray();
  const corners = FLAGS.flatMap((f) => [0, 1, 2, 2, 1, 3, ...CLOTH].flatMap((k) => [...f, k]));
  if (flag) {
    gl.bindVertexArray(poles);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(corners), gl.STATIC_DRAW);
    const at = gl.getAttribLocation(flag.p, 'spot');
    gl.enableVertexAttribArray(at);
    gl.vertexAttribPointer(at, 4, gl.FLOAT, false, 0, 0);
  }
  gl.enable(gl.BLEND);
  gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  let last = performance.now();
  /** seconds it has been turning */
  let clock = 0;
  let told = false;
  let held = m.still;
  /** pictures in a row that came late, and since when */
  let [late, since, rest] = [0, 0, REST];
  const share = (p: ReturnType<typeof program>, turn: number, eye: V) => {
    gl.useProgram(p.p);
    gl.uniform1f(p.u('turn'), turn);
    gl.uniform3f(p.u('eye'), ...eye);
    const [x, y, w, h] = stage.box;
    gl.uniform4f(p.u('box'), x / stage.w, y / stage.h, w / stage.w, h / stage.h);
  };
  const frame = (t: number) => {
    const dt = Math.min(0.1, (t - last) / 1000);
    if (t - last < SLOW) late = 0;
    else if (!late++) since = t;
    // One long gap is only a page that was out of sight.
    if (late > 2 && t - since > PATIENCE && !held) {
      held = true;
      setTimeout(() => {
        held = false;
        late = 0;
        last = performance.now();
        requestAnimationFrame(frame);
      }, rest);
      rest *= 2;
    }
    clock += dt;
    last = t;
    lean += (want - lean) * (1 - Math.exp(-dt * 2.5));
    if (dive >= 0) dive = Math.min(1, dive + dt / DIVE);
    const k = dive > 0 ? dive * dive * (3 - 2 * dive) * 0.8 : 0;
    const eye = EYE.map((v, i) => v + (MID[i] - v) * k) as V;
    const turn = m.still ? 0 : SWAY * Math.sin((clock / TURN) * 2 * Math.PI) + lean;
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    share(relief, turn, eye);
    gl.bindVertexArray(mesh);
    gl.uniform1i(relief.u('high'), 1);
    gl.disable(gl.DEPTH_TEST);
    gl.uniform1f(relief.u('flat_'), 1);
    gl.uniform1i(relief.u('map'), 2);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.enable(gl.DEPTH_TEST);
    gl.uniform1f(relief.u('flat_'), 0);
    gl.uniform1i(relief.u('map'), 0);
    gl.drawElements(gl.TRIANGLES, tri.length, gl.UNSIGNED_INT, 0);
    if (flag) {
      share(flag, turn, eye);
      gl.uniform1f(flag.u('now'), m.still ? 1 : clock);
      // In points of a picture as wide as on a large screen.
      const s = stage.box[2] / 2048;
      gl.uniform2f(flag.u('px'), (2 * s) / stage.w, (2 * s) / stage.h);
      gl.uniform3f(flag.u('colour'), ...(m.flags as V));
      gl.bindVertexArray(poles);
      gl.drawArrays(gl.TRIANGLES, 0, corners.length / 4);
    }
    if (!told) postMessage('drawn');
    told = true;
    if (!held) requestAnimationFrame(frame);
  };
  again = () => held && requestAnimationFrame(frame);
  requestAnimationFrame(frame);
}

onmessage = (e: MessageEvent<Say>) => {
  const m = e.data;
  if (m.k === 'begin') begin(m).catch((x: unknown) => postMessage(String(x)));
  else if (m.k === 'size') {
    ({ stage } = m);
    if (gl) size();
    again();
  } else if (m.k === 'lean') want = m.x * LEAN;
  else dive = 0;
};
