/* global window, performance */
// 1. Maths and renderer
// Native WebGL 2. Column-major matrices, +Y up. Each instance references a movable parent.
const { document } = window;
const $ = (id) => document.getElementById(id),
  canvas = $('city'),
  gl = canvas.getContext('webgl2', { antialias: false, alpha: false });
if (!gl) {
  $('error').hidden = false;
  throw Error('WebGL 2 unavailable');
}
const { sin, cos, PI, hypot, min, max, abs, sqrt } = Math,
  clamp = (x, a, b) => max(a, min(x, b));
let seed = 71;
function rand() {
  seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
  return seed / 4294967296;
}
const pick = (a) => a[Math.floor(rand() * a.length)];
const dot = (a, b) => a.reduce((s, v, i) => s + v * b[i], 0),
  norm = (a) => a.map((v) => v / hypot(...a)),
  cross = ([a, b, c], [d, e, f]) => [b * f - c * e, c * d - a * f, a * e - b * d];
function mul(a, b) {
  return b.map((_, k) => {
    let i = k % 4,
      j = k - i;
    return a[i] * b[j] + a[i + 4] * b[j + 1] + a[i + 8] * b[j + 2] + a[i + 12] * b[j + 3];
  });
}
function view(eye, target) {
  let z = norm(eye.map((v, i) => v - target[i])),
    x = norm(cross([0, 1, 0], z)),
    y = cross(z, x);
  return [
    x[0],
    y[0],
    z[0],
    0,
    x[1],
    y[1],
    z[1],
    0,
    x[2],
    y[2],
    z[2],
    0,
    -dot(x, eye),
    -dot(y, eye),
    -dot(z, eye),
    1,
  ];
}
function trs(x = 0, y = 0, z = 0, yaw = 0, pitch = 0, roll = 0, w = 1, h = 1, d = 1) {
  const a = cos(yaw),
    b = sin(yaw),
    c = cos(pitch),
    s = sin(pitch),
    u = cos(roll),
    v = sin(roll);
  return [
    (a * u + b * s * v) * w,
    c * v * w,
    (a * s * v - b * u) * w,
    0,
    (b * s * u - a * v) * h,
    c * u * h,
    (a * s * u + b * v) * h,
    0,
    b * c * d,
    -s * d,
    a * c * d,
    0,
    x,
    y,
    z,
    1,
  ];
}
function program(v, f) {
  const p = gl.createProgram();
  for (const [type, src] of [
    [gl.VERTEX_SHADER, v],
    [gl.FRAGMENT_SHADER, f],
  ]) {
    let s = gl.createShader(type);
    gl.shaderSource(s, '#version 300 es\nprecision highp float;\n' + src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(s));
    gl.attachShader(p, s);
  }
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(p));
  return p;
}
function texture(unit, w, h, format = gl.RGBA8, filter = gl.LINEAR) {
  const t = gl.createTexture();
  gl.activeTexture(gl.TEXTURE0 + unit);
  gl.bindTexture(gl.TEXTURE_2D, t);
  gl.texStorage2D(gl.TEXTURE_2D, 1, format, w, h);
  for (let flag of [gl.TEXTURE_MAG_FILTER, gl.TEXTURE_MIN_FILTER])
    gl.texParameteri(gl.TEXTURE_2D, flag, filter);
  for (let flag of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T])
    gl.texParameteri(gl.TEXTURE_2D, flag, gl.CLAMP_TO_EDGE);
  return t;
}
const parents = new Float32Array(2048 * 16),
  atlas = document.createElement('canvas');
atlas.width = 2048;
atlas.height = 2048;
let next = 0,
  current = 0,
  labels = 0;
function move(id, m) {
  parents.set(m, id * 16);
}
function group(m = trs()) {
  move(next, m);
  return (current = next++);
}
group();
const parentTex = texture(0, 4, 2048, gl.RGBA32F, gl.NEAREST);
const vertex = `
layout(location=0) in vec3 vert;
layout(location=1) in vec3 normal;
layout(location=2) in vec2 uv;
layout(location=3) in mat4 local;
layout(location=7) in vec4 tint;
layout(location=8) in float parent;
uniform highp sampler2D transforms;
uniform mat4 vp,sun;uniform float mirror;
out vec3 P,N;out vec4 ink;out vec3 L;out vec2 U;
void main(){
 int j=int(parent);
 mat4 m=mat4(texelFetch(transforms,ivec2(0,j),0),texelFetch(transforms,ivec2(1,j),0),texelFetch(transforms,ivec2(2,j),0),texelFetch(transforms,ivec2(3,j),0))*local;
 vec4 p=m*vec4(vert,1.); P=p.xyz;
 N=normalize(mat3(m)*normal);ink=tint;
 if(length(texelFetch(transforms,ivec2(1,j),0).xyz)<.68||length(texelFetch(transforms,ivec2(2,j),0).xyz)<.58)ink=vec4(tint.rgb*.32,0.);
 U=uv;
 L=(sun*p).xyz*.5+.5;p.y*=mirror;gl_Position=vp*p;
}`;
const depth = program(vertex, 'void main(){}');
const solid = program(
  vertex,
  `
in vec3 P,N,L;in vec4 ink;in vec2 U;out vec4 frag;
uniform highp sampler2DShadow shade;
uniform sampler2D signs,reflection;uniform vec2 pixel;uniform float mirror;
uniform vec3 eye;
uniform float dusk,rain,clock;
float hash(vec2 u){vec3 p=fract(u.xyx*.1031);p+=dot(p,p.yzx+33.33);return fract((p.x+p.y)*p.z);}
float noise(vec2 u){vec2 f=fract(u),i=floor(u);f=f*f*(3.-2.*f);return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+1.),f.x),f.y);}
void main(){
 if(mirror<0.&&P.y<.24)discard;
 vec3 n=normalize(N),v=normalize(eye-P);float mat=ink.a;vec3 base=ink.rgb;
 vec3 dir=normalize(vec3(-.72,.85,.45));
 float light=max(dot(n,dir),0.);
 float shadow=1.;
 if(light>.0&&all(lessThan(abs(L.xy-.5),vec2(.498)))){
 shadow=0.;
 for(int i=0;i<4;i++){
 vec2 offset=vec2(i%2,i/2)-.5;
 shadow+=.25*texture(shade,vec3(L.xy+offset*.00074,L.z-.00032-.00075*(1.-light)));
 }}
 vec2 uv=abs(n.y)>.6?P.xz:vec2(P.x+P.z,P.y);
 float speck=hash(floor(uv*63.));
 float wet=noise(uv*.63);
 float glint=pow(max(dot(reflect(-dir,n),v),0.),24.);
 float glow=0.;
 if(mat>9.5){
 float id=floor(mat+.5)-10.;
 vec2 t=(vec2(mod(id,4.),floor(id*.25))+clamp(U,.001,.999))/vec2(4,16);
 base=texture(signs,t).rgb;
 glow=.55+.5*dusk;
 }else if(mat>4.5&&mat<5.5){
 vec2 bricks=uv*vec2(2.7,5.6);bricks.x+=.5*mod(floor(bricks.y),2.);
 vec2 f=fract(bricks);base*=.86+.2*hash(floor(bricks))+.19*(1.-smoothstep(.0,.09,min(f.x,f.y)));
 }else if(mat>2.5&&mat<3.5){
 base*=.76+.34*wet+.26*speck;
 base+=vec3(.15,.19,.23)*smoothstep(.46,.7,wet)*(.4+rain)*pow(1.-v.y,1.2);
 glint*=.2+wet*rain;
 }else if(mat>1.5&&mat<2.5){
 glow=.65+.62*dusk;
 }else if(mat>.5&&mat<1.5){
 vec3 r=reflect(-v,n);
 base=mix(base,vec3(.67,.79,.86),.12+.35*smoothstep(-.6,.3,r.y)+.17*noise(r.xy*12.));
 glint*=3.;
 }
 float ao=mix(.65,1.,smoothstep(.05,1.9,P.y))*(.86+.14*n.y);
 if(n.y>.8)ao=max(ao,.93);
 vec3 ambient=mix(vec3(.58,.64,.73),vec3(.26,.34,.53),dusk)*ao;
 vec3 sunlight=vec3(1.,.775,.51)*(1.-.92*dusk)*shadow*(1.-rain*.6);
 if(mat<.5)glint*=.08;
 vec3 color=base*(ambient+sunlight*light+glow)*(.94+.065*speck+.09*wet)+sunlight*glint*.33;
 if(P.y<3.){
 vec2 q=abs(P.xz)-vec2(7.6);
 float pool=max(exp(-.105*dot(q,q)),exp(-.13*dot(q.yx-vec2(0,12),q.yx-vec2(0,12))));
 color+=vec3(1.,.53,.19)*pool*(.07+.57*dusk)*(.5+wet);
 }
 if(mat>2.5&&mat<3.5&&mirror>0.&&rain>.02){
 vec2 coord=gl_FragCoord.xy*pixel+vec2(.001,.013)*(wet-.5)+vec2(.002,.009)*(speck-.5);
 vec3 reflected=texture(reflection,coord).rgb;
 color=mix(color,reflected,rain*(.17+.45*wet));
 }
 float fog=smoothstep(19.,85.,length(P.xz))*.93;
 vec3 haze=mix(vec3(.96,.76,.59),vec3(.135,.19,.31),dusk);
 frag=vec4(mix(color,haze,fog),1.);
}`,
);
const screen = `out vec2 U;void main(){U=vec2((gl_VertexID<<1)&2,gl_VertexID&2);gl_Position=vec4(U*2.-1.,0.,1.);}`;
const post = program(
  screen,
  `in vec2 U;out vec4 frag;uniform sampler2D frame;uniform vec2 pixel;uniform float focus,rain,clock;
void main(){
 vec3 c=texture(frame,U).rgb,b=c;
 float blur=focus*smoothstep(.22,.54,abs(U.y-.49))*5.;
 vec3 bloom=vec3(0);
 for(int i=0;i<12;i++){
 float f=float(i),a=f*2.4;
 vec2 p=vec2(cos(a),sin(a))*sqrt(f+.5)*pixel;
 b+=texture(frame,U+p*blur*.36).rgb;
 vec3 l=texture(frame,U+p*2.7).rgb;
 bloom+=l*smoothstep(.77,.99,max(l.r,max(l.g,l.b)));
 }
 c=b/13.+bloom*.037;
 c=(c-.43)*1.13+.43;
 c*=1.04-.49*dot(U-.5,U-.5);
 c+=.022*(fract(52.982*fract(dot(gl_FragCoord.xy,vec2(.06711,.00584))))-.5);
 frag=vec4(c,1.);
}`,
);
const batches = [];
function batch(vertices) {
  const vao = gl.createVertexArray();
  gl.bindVertexArray(vao);
  function buffer(data) {
    const b = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, b);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(data), gl.STATIC_DRAW);
  }
  function attr(i, n, stride, offset, step = 0) {
    gl.enableVertexAttribArray(i);
    gl.vertexAttribPointer(i, n, gl.FLOAT, false, stride * 4, offset * 4);
    gl.vertexAttribDivisor(i, step);
  }
  buffer(vertices);
  attr(0, 3, 8, 0);
  attr(1, 3, 8, 3);
  attr(2, 2, 8, 6);
  const list = [];
  batches.push({
    finish() {
      gl.bindVertexArray(vao);
      buffer(list);
      for (let i = 0; i < 4; i++) attr(i + 3, 4, 21, 4 * i, 1);
      attr(7, 4, 21, 16, 1);
      attr(8, 1, 21, 20, 1);
    },
    draw() {
      gl.bindVertexArray(vao);
      gl.drawArraysInstanced(gl.TRIANGLES, 0, vertices.length / 8, list.length / 21);
    },
  });
  return (x, y, z, w, h, d, c, mat = 0, yaw = 0, pitch = 0, roll = 0) =>
    list.push(
      ...trs(x, y, z, yaw, pitch, roll, w, h, d),
      (c >> 16) / 255,
      ((c >> 8) & 255) / 255,
      (c & 255) / 255,
      mat,
      current,
    );
}
function prism(n) {
  const vertices = [];
  function face(points) {
    const [a, b, c] = points,
      dir = norm(
        cross(
          b.map((x, i) => x - a[i]),
          c.map((x, i) => x - a[i]),
        ),
      );
    for (let j of points.length === 4 ? [0, 1, 2, 2, 3, 0] : [0, 1, 2])
      vertices.push(
        ...points[j],
        ...dir,
        ...[
          [0, 1],
          [1, 1],
          [1, 0],
          [0, 0],
        ][j],
      );
  }
  function point(i, y) {
    let a = ((i - 0.5) * 2 * PI) / n,
      r = n === 4 ? Math.SQRT1_2 : 0.5;
    return [r * sin(a), y, r * cos(a)];
  }
  for (let i = 0; i < n; i++) {
    let a = point(i, -0.5),
      b = point(i + 1, -0.5),
      c = point(i + 1, 0.5),
      d = point(i, 0.5);
    face([a, b, c, d]);
    face([[0, 0.5, 0], d, c]);
    face([[0, -0.5, 0], b, a]);
  }
  return batch(vertices);
}
function crown() {
  const data = [];
  function at(i, j) {
    let a = ((i + j * 0.46) * PI) / 3.5,
      b = (j * PI) / 4,
      r = sin(b) * 0.5;
    return [r * sin(a), cos(b) * 0.5, r * cos(a)];
  }
  for (let i = 0; i < 7; i++)
    for (let j = 0; j < 4; j++) {
      let a = at(i, j),
        b = at(i + 1, j),
        c = at(i + 1, j + 1),
        d = at(i, j + 1);
      for (let v of [a, d, c, a, c, b]) data.push(...v, ...norm(v), 0, 0);
    }
  return batch(data);
}
const leaf = crown();
const box = prism(4),
  cyl = prism(10);
function label(text, bg, fg) {
  let id = labels++,
    ctx = atlas.getContext('2d'),
    x = (id % 4) * 512,
    y = Math.floor(id / 4) * 128;
  ctx.fillStyle = '#' + bg.toString(16).padStart(6, '0');
  ctx.fillRect(x, y, 512, 128);
  ctx.fillStyle = '#' + fg.toString(16).padStart(6, '0');
  ctx.textAlign = 'center';
  ctx.font = 'bold 84px Georgia,serif';
  if (text.length === 1) {
    ctx.save();
    ctx.translate(x + 256, y + 98);
    ctx.scale(4, 1.08);
    ctx.fillText(text, 0, 0);
    ctx.restore();
  } else ctx.fillText(text, x + 256, y + 93, 470);
  return 10 + id;
}
const sun = mul(
  [1 / 43, 0, 0, 0, 0, 1 / 43, 0, 0, 0, 0, -1 / 160, 0, 0, 0, 0, 1],
  view([-54, 63.75, 33.75], [0, 0, 0]),
);
function target() {
  const f = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, f);
  return f;
}
function attach(t, where = gl.COLOR_ATTACHMENT0) {
  gl.framebufferTexture2D(gl.FRAMEBUFFER, where, gl.TEXTURE_2D, t, 0);
}
const shadowF = target(),
  mapSize = 2048;
attach(texture(1, mapSize, mapSize, gl.DEPTH_COMPONENT24), gl.DEPTH_ATTACHMENT);
gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE);
gl.drawBuffers([gl.NONE]);
gl.readBuffer(gl.NONE);
const mainF = target(),
  waterF = target();
let image,
  wetMap,
  wetDepth,
  depthBuf,
  quality = min(1.6, window.devicePixelRatio),
  width,
  height,
  eye,
  vp;
function prepare() {
  for (let b of batches) b.finish();
  texture(2, 2048, 2048);
  gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, atlas);
  gl.enable(gl.CULL_FACE);
}
function size() {
  width = window.innerWidth;
  height = window.innerHeight;
  const scale = min(quality, 1900 / width);
  canvas.width = Math.floor(width * scale);
  canvas.height = Math.floor(height * scale);
  gl.bindFramebuffer(gl.FRAMEBUFFER, mainF);
  if (image) {
    gl.deleteTexture(image);
    gl.deleteTexture(depthBuf);
    gl.deleteTexture(wetMap);
    gl.deleteTexture(wetDepth);
  }
  attach((image = texture(3, canvas.width, canvas.height)));
  attach(
    (depthBuf = texture(4, canvas.width, canvas.height, gl.DEPTH_COMPONENT24, gl.NEAREST)),
    gl.DEPTH_ATTACHMENT,
  );
  gl.bindFramebuffer(gl.FRAMEBUFFER, waterF);
  let w = canvas.width >> 1,
    h = canvas.height >> 1;
  attach((wetMap = texture(5, w, h)));
  attach((wetDepth = texture(6, w, h, gl.DEPTH_COMPONENT24, gl.NEAREST)), gl.DEPTH_ATTACHMENT);
}
function project(x, y, z) {
  const p = [x, y, z, 1],
    q = [0, 1, 2, 3].map((i) => dot(p, [vp[i], vp[i + 4], vp[i + 8], vp[i + 12]]));
  return [((q[0] / q[3] + 1) * width) / 2, ((1 - q[1] / q[3]) * height) / 2, q[3]];
}
function render(cam, t, dusk, rain, focus) {
  if (width !== window.innerWidth || height !== window.innerHeight) size();
  let { x, y, z, yaw, pitch, d } = cam;
  eye = [x + d * sin(yaw) * cos(pitch), y + d * sin(pitch), z + d * cos(yaw) * cos(pitch)];
  let f = 2.55 * min(1, (width / height) * 1.24);
  vp = mul(
    [(f * height) / width, 0, 0, 0, 0, f, 0, 0, 0, 0, -1.001, -1, 0, 0, -0.2, 0],
    view(eye, [x, y, z]),
  );
  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D, parentTex);
  gl.texSubImage2D(
    gl.TEXTURE_2D,
    0,
    0,
    0,
    4,
    next,
    gl.RGBA,
    gl.FLOAT,
    parents.subarray(0, next * 16),
  );
  gl.enable(gl.DEPTH_TEST);
  for (let pass of rain > 0.02 ? [0, 1, 2, 3] : [0, 2, 3]) {
    let p = [depth, solid, solid, post][pass],
      reflecting = pass === 1;
    gl.cullFace(reflecting ? gl.FRONT : gl.BACK);
    gl.useProgram(p);
    const u = (name) => gl.getUniformLocation(p, name);
    for (const [i, name] of ['transforms', 'shade', 'signs', 'frame'].entries())
      gl.uniform1i(u(name), i);
    gl.uniform1i(u('reflection'), reflecting ? 2 : 5);
    gl.uniform1f(u('mirror'), reflecting ? -1 : 1);
    gl.uniform2f(u('pixel'), 1 / canvas.width, 1 / canvas.height);
    for (const [key, value] of Object.entries({ clock: t, dusk, rain, focus }))
      gl.uniform1f(u(key), value);
    gl.uniformMatrix4fv(u('vp'), false, p === depth ? sun : vp);
    gl.uniformMatrix4fv(u('sun'), false, sun);
    gl.uniform3fv(u('eye'), eye);
    gl.bindFramebuffer(
      gl.FRAMEBUFFER,
      reflecting ? waterF : p === depth ? shadowF : p === solid ? mainF : null,
    );
    gl.viewport(
      0,
      0,
      p === depth ? mapSize : canvas.width >> (reflecting ? 1 : 0),
      p === depth ? mapSize : canvas.height >> (reflecting ? 1 : 0),
    );
    if (p === post) {
      gl.disable(gl.DEPTH_TEST);
      gl.bindVertexArray(null);
      gl.uniform2f(u('pixel'), 1 / canvas.width, 1 / canvas.height);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      continue;
    }
    gl.clearColor(0.96 - 0.82 * dusk, 0.76 - 0.57 * dusk, 0.59 - 0.28 * dusk, 1);
    gl.clear(gl.DEPTH_BUFFER_BIT | gl.COLOR_BUFFER_BIT);
    for (let b of batches) b.draw();
  }
}
// 2. Architecture and characters
// Vesper Square, metres. Facades face local +Z. Four different building programmes.
const cream = 0xf5dfb6,
  stone = 0xb8ad98,
  black = 0x202733,
  glass = 0x112337,
  brass = 0xcb9253,
  scarlet = 0xad372b,
  teal = 0x276965,
  iron = 0x34404a,
  white = 0xfff3da;
const lit = 0xffb659,
  shopSigns = [
    label('A S T O R', 0x842f22, 0xffde92),
    label('P O S T E', 0x1b3439, cream),
    label('BRASSERIE', teal, cream),
    label('MARCHÉ', scarlet, white),
  ];
const film = label('TONIGHT   •   19.30', cream, black),
  route = label('07    VESPER', black, lit);
const buildings = [],
  sections = [],
  vehicles = [],
  walkers = [];
function pane(x, y, z, w, h, bright = false) {
  box(x, y, z, w + 0.22, h + 0.22, 0.15, iron);
  box(x, y, z + 0.079, w, h, 0.055, bright ? 0xd08039 : glass, bright ? 2 : 1);
  box(x, y, z + 0.14, 0.062, h, 0.07, black);
  box(x, y + h * 0.18, z + 0.14, w, 0.07, 0.07, black);
  box(x, y - h * 0.5 - 0.08, z + 0.14, w + 0.35, 0.15, 0.41, cream);
}
function billboard(x, y, z, w, h, sign) {
  box(x, y, z, w, h, 0.06, white, sign);
}
function build(name, x, z, angle, count, floors, color, kind) {
  const b = { name, x, z, angle, count, floors, color, kind, bays: [] };
  buildings.push(b);
  for (let i = 0; i < count; i++) {
    let side = (i - (count - 1) / 2) * 3.65,
      tx = x + cos(angle) * side,
      tz = z - sin(angle) * side;
    let stack = [];
    b.bays.push(stack);
    for (let j = 0; j < floors; j++) {
      let y = 0.22 + j * 3.35 + 1.675,
        roof = j === floors - 1,
        end = i === 0 ? -1 : i === count - 1 ? 1 : 0;
      let s = {
        face: 0,
        id: group(trs(tx, y, tz, angle)),
        b,
        i,
        j,
        x: tx,
        y,
        z: tz,
        rest: y,
        v: 0,
        drop: 0,
        broken: false,
        hp: 2,
        tilt: 0,
      };
      sections.push(s);
      stack.push(s);
      const base = j ? color : stone;
      box(0, -1.57, 0, 3.65, 0.21, 9, 0x8f8274);
      // The front wall can peel away independently of the slab underneath.
      box(0, 0, -4.29, 3.62, 3.28, 0.36, base, 5);
      box(0, 0, -0.36, 3.62, 3.18, 0.24, j ? 0x6b483c : 0x634734);
      box(-1.74, 0, 1.82, 0.17, 3.17, 4.24, stone);
      box(0.41, -1.08, 1.45, 1.67, 0.92, 0.66, 0x704531);
      box(0.41, -0.54, 1.45, 1.82, 0.12, 0.72, cream);
      box(-0.67, 0.99, 0.28, 0.67, 0.31, 0.22, lit, 2);
      s.face = group(trs(tx, y, tz, angle));
      box(0, 0, 4, 3.64, 3.24, 0.68, base, j ? 5 : 0);
      box(0, 1.57, 4.36, 3.65, 0.19, 0.47, j ? stone : cream);
      for (let sign of [-1, 1])
        box(1.68 * sign, 0, 4.38, 0.28, 3.12, 0.23, kind === 0 ? cream : stone);
      if (j) {
        for (let v of [-0.78, 0.78]) {
          pane(v, -0.05, 4.4, 1.07, 1.92, rand() < 0.24);
          box(v, 1.07, 4.48, 1.36, 0.18, 0.3, cream);
        }
        if (kind === 2 || (kind === 0 && j === 1)) {
          box(0, -1.18, 4.85, 3.55, 0.18, 1.15, cream);
          box(0, -0.44, 5.37, 3.55, 0.09, 0.08, iron);
          for (let k = -5; k <= 5; k++) box(k * 0.34, -0.78, 5.37, 0.046, 0.72, 0.05, iron);
          if (i % 2) box(0.7, -0.92, 5.05, 0.7, 0.38, 0.38, 0x4b723d);
        }
      } else {
        pane(0, -0.19, 4.39, 2.88, 2.55, i % 3 !== 0);
        box(0, 1.32, 4.52, 3.62, 0.7, 0.33, kind === 2 ? teal : scarlet);
        if (i % 2 === 0) billboard(0, 1.32, 4.7, 2.96, 0.65, shopSigns[kind]);
        if (kind >= 2) {
          for (let k = -4; k <= 4; k++) {
            const c = k % 2 ? white : kind === 2 ? teal : scarlet;
            box(k * 0.4, 0.72, 5.14, 0.401, 0.1, 1.52, c, 0, 0, 0.32);
            box(k * 0.4, 0.37, 5.84, 0.4, 0.22, 0.09, c);
          }
        }
        if (kind === 0) {
          box(0, 0.83, 5.64, 3.65, 0.21, 2.65, brass);
          box(0, 1.21, 6.88, 3.65, 0.72, 0.16, cream, 2);
          billboard(0, 1.22, 6.98, 3.42, 0.63, i === 2 ? film : shopSigns[0]);
          for (let k = -3; k <= 3; k++) box(k * 0.48, 0.68, 6.68, 0.137, 0.14, 0.14, lit, 2);
        }
      }
      current = s.id;
      if (end) {
        box(end * 1.71, 0, 0, 0.23, 3.3, 8.86, base, 5);
        for (let k = -1; k <= 1; k++) {
          box(end * 1.85, 0, k * 2.69, 0.12, 2, 1.38, rand() < 0.21 ? 0xc57932 : glass, 1);
          box(end * 1.94, -1, k * 2.69, 0.33, 0.14, 1.64, cream);
          box(end * 1.95, 0, k * 2.69, 0.09, 2, 0.08, black);
        }
        box(end * 1.8, 1.57, 0, 0.45, 0.2, 9.04, cream);
      }
      if (roof) {
        box(0, 1.75, 0, 3.65, 0.27, 9.62, cream);
        box(0, 1.97, 0, 3.63, 0.27, 9.22, iron);
        if (kind === 0 || kind === 2) {
          box(0, 2.89, 0, 3.64, 1.73, 6.94, 0x364954);
          for (let sign of [-1, 1])
            box(0, 2.87, sign * 3.78, 3.66, 2.25, 0.21, 0x446075, 0, 0, -sign * 0.52);
          box(0, 2.62, 3.92, 1.54, 1.32, 1.1, stone);
          pane(0, 2.66, 4.5, 1, 0.83);
          box(0, 3.42, 4, 1.82, 0.18, 1.55, iron);
          box(1.21, 3.8, -2, 0.67, 1.74, 0.83, 0x9a5341, 5);
          box(1.21, 4.65, -2, 0.91, 0.18, 1.04, stone);
        } else {
          box(0, 2.47, -1, 2, 0.87, 2.62, stone);
          for (let k = 0; k < 6; k++) box(0, 2.93, -2 + k * 0.36, 1.85, 0.05, 0.17, iron);
        }
        if (kind === 0 && i === count - 1) {
          box(0.6, -0.39, 5.1, 1.6, 9.2, 0.77, 0x922c20);
          for (let k = 0; k < 5; k++)
            billboard(0.6, 3 - k * 1.62, 5.52, 1.33, 1.48, label('ASTOR'[k], 0x922c20, 0xffdf9f));
          for (let sign of [-1, 1]) box(0.6 + sign * 0.8, -0.39, 5.54, 0.07, 9.2, 0.08, lit, 2);
        }
        if (kind === 1 && i === 2) {
          box(0, 3.86, 1, 3.46, 4, 4, stone);
          cyl(1.75, 4, 1, 2.83, 0.25, 2.83, iron, 0, 0, 0, PI / 2);
          cyl(1.9, 4, 1, 2.56, 0.09, 2.56, cream, 0, 0, 0, PI / 2);
          for (let k = 0; k < 12; k++) {
            let a = (k * PI) / 6;
            box(1.99, 4 + cos(a) * 1.06, 1 + sin(a) * 1.06, 0.08, 0.26, 0.09, iron, 0, 0, a);
          }
          box(2, 4.32, 1.2, 0.09, 0.84, 0.095, black, 0, 0, 0.56);
          box(2, 4.09, 0.61, 0.09, 0.09, 0.89, black, 0, 0, 0.21);
          box(0, 5.9, 1, 3.64, 0.3, 4.22, cream);
          cyl(0, 6.35, 1, 3.62, 0.75, 3.62, teal);
          cyl(0, 7, 1, 2.62, 0.62, 2.62, teal);
          cyl(0, 7.5, 1, 1.32, 0.56, 1.32, brass);
          cyl(0, 8.3, 1, 0.15, 1.33, 0.15, brass);
          cyl(0, 4, 3.08, 2.83, 0.25, 2.83, iron, 0, 0, PI / 2);
          cyl(0, 4, 3.23, 2.56, 0.09, 2.56, cream, 0, 0, PI / 2);
          for (let k = 0; k < 12; k++) {
            let a = (k * PI) / 6;
            box(sin(a) * 1.06, 4 + cos(a) * 1.06, 3.31, 0.09, 0.26, 0.08, iron, 0, 0, 0, -a);
          }
          box(0.2, 4.32, 3.36, 0.095, 0.84, 0.09, black, 0, 0, 0, -0.56);
          box(-0.39, 4.09, 3.35, 0.89, 0.09, 0.09, black, 0, 0, 0, -0.21);
        }
      }
    }
  }
  current = 0;
}
function avenue() {
  box(0, -0.24, 0, 172, 0.46, 172, 0x50535b, 3);
  for (let a of [-1, 1])
    for (let b of [-1, 1]) {
      box(a * 41, 0.095, b * 41, 69, 0.21, 69, 0xb4aa96);
      for (let k = 0; k < 36; k++) {
        const v = 7 + k * 1.04;
        box(a * v, 0.21, b * 6.65, 1, 0.08, 0.34, stone);
        box(a * 6.65, 0.21, b * v, 0.34, 0.08, 1, stone);
        for (let l = 0; l < 3; l++) {
          let c = pick([0xaaa397, 0xa9a092, 0xb2aa9f, 0x9f9c94]);
          box(a * v, 0.202, b * (7.4 + l * 1.04), 1.018, 0.042, 1.018, c);
          box(a * (7.4 + l * 1.04), 0.202, b * v, 1.018, 0.042, 1.018, c);
        }
      }
    }
  for (let a of [-1, 1]) {
    for (let j = -7; j <= 7; j++) {
      box(j * 0.78, 0.012, a * 7.57, 0.39, 0.02, 1.9, white);
      box(a * 7.57, 0.013, j * 0.78, 1.9, 0.02, 0.39, white);
    }
    for (let z = 11; z < 70; z += 3.7) {
      box(0, 0.012, a * z, 0.13, 0.02, 2, cream);
      box(a * z, 0.012, 0, 2, 0.02, 0.13, cream);
    }
    box(a * 0.81, 0.025, 0, 0.17, 0.06, 145, black);
    box(a * 0.81, 0.061, 0, 0.078, 0.024, 145, stone);
    for (let b of [-1, 1]) {
      box(a * 34, 0.015, b * 5.92, 51, 0.02, 0.11, cream);
      box(b * 5.92, 0.015, a * 34, 0.11, 0.02, 51, cream);
      for (let z of [7.6, 19.6, 32]) {
        let x = a * 7.6;
        cyl(x, 2.52, z * b, 0.13, 4.8, 0.13, iron);
        cyl(x, 0.62, z * b, 0.34, 0.93, 0.34, iron);
        cyl(x, 5.08, z * b, 0.46, 0.8, 0.46, lit, 2);
        cyl(x, 5.54, z * b, 0.67, 0.13, 0.67, black);
        if (z === 7.6) {
          box(x - a * 0.52, 3.65, z * b, 1.56, 0.08, 0.14, black);
          box(x - a * 1.15, 3.55, z * b, 0.41, 1.23, 0.48, black);
          for (let j = -1; j <= 1; j++)
            box(
              x - a * 1.15,
              3.55 + j * 0.37,
              z * b - 0.25 * b,
              0.22,
              0.22,
              0.085,
              j === 1 ? 0xff3221 : iron,
              j === 1 ? 2 : 0,
            );
        }
      }
    }
  }
  for (let z = -36; z <= 36; z += 12) {
    box(0, 6, z, 15.4, 0.035, 0.04, black);
    for (let x of [-7.2, 7.2]) cyl(x, 3, z, 0.11, 6, 0.11, iron);
  }
  box(0, 5.94, 0, 0.035, 0.035, 130, black);
  for (let [x, z] of [
    [9, 12],
    [16, 9],
    [24, 9],
    [-9, 15],
    [-18, 9],
    [-9, -15],
    [9, -17],
    [9, 23],
    [-23, -9],
    [9, 30],
    [-9, 28],
    [27, -9],
  ]) {
    cyl(x, 2.05, z, 0.32, 3.8, 0.32, 0x503732);
    for (let j = 0; j < 7; j++) {
      let a = j * 2.4;
      box(x + 0.55 * sin(a), 3.53, z + 0.55 * cos(a), 0.14, 2.61, 0.15, 0x503732, 0, a, 0.62);
    }
    for (let j = 0; j < 112; j++) {
      let a = rand() * PI * 2,
        r = rand() ** 0.6 * 1.97;
      leaf(
        x + sin(a) * r,
        4.84 + rand() * 2.3 - r * 0.65,
        z + cos(a) * r,
        1.06,
        0.93,
        1.22,
        pick([0x916020, 0xdf9527, 0xbf6512, 0xbe5916, 0xa43d13, 0xf5b730]),
        0,
        a,
        rand(),
        rand(),
      );
    }
    for (let j = 0; j < 42; j++)
      box(
        x + rand() * 4 - 2,
        0.257,
        z + rand() * 4 - 2,
        0.105,
        0.015,
        0.075,
        pick([0xb16a2a, 0xd69527]),
        0,
        rand() * 6,
      );
  }
  // Sunken fountain and benches on the south-east plaza.
  for (let [r, y, h, c] of [
    [8, 0.33, 0.32, stone],
    [7, 0.52, 0.32, cream],
    [6.4, 0.71, 0.08, 0x376571],
    [2, 1, 0.76, stone],
    [0.75, 1.8, 1.4, cream],
    [2.6, 2.5, 0.2, stone],
    [0.42, 3.12, 1.1, brass],
  ])
    cyl(15, y, 15, r, h, r, c, c === 0x376571 ? 1 : 0);
  for (let x of [10.5, 19.5])
    for (let z of [12, 17]) {
      for (let k = -1; k < 2; k++) box(x + k * 0.22, 0.73, z, 0.18, 0.11, 2.4, 0x935329);
      for (let k of [-1, 1]) box(x, 0.49, z + k * 0.87, 0.56, 0.52, 0.12, black);
    }
}
function backdrop() {
  for (let a of [-1, 1])
    for (let b of [-1, 1])
      for (let i = 0; i < 6; i++)
        for (let j = 0; j < 6; j++) {
          if (i < 2 && j < 2) continue;
          let x = a * (15 + i * 11.2),
            z = b * (15 + j * 11.2),
            h = 6 + Math.floor(rand() * 5) * 3;
          box(x, h / 2, z, 10.9, h, 10.9, pick([0xc2997b, 0x935749, 0xe4cba6, 0xb8b2a1]), 5);
          box(x, h, z, 11.2, 0.42, 11.2, cream);
          box(x, h + 0.48, z, 10.7, 0.65, 10.7, iron);
          box(x + 2, h + 1, z + 2, 2, 2, 3, stone);
          if (i + j < 6)
            for (let k = -1; k <= 1; k++)
              for (let y = 1.8; y < h; y += 3) {
                let bright = rand() < 0.19;
                box(
                  x + k * 3,
                  y,
                  z - b * 5.5,
                  1.6,
                  1.8,
                  0.12,
                  bright ? lit : glass,
                  bright ? 2 : 1,
                );
                box(x - a * 5.5, y, z + k * 3, 0.12, 1.8, 1.6, glass, 1);
              }
        }
}
function vehicle(axis, index, tram = false) {
  const c = tram ? teal : pick([scarlet, cream, teal, 0xd59326, 0x698598, iron]);
  const id = group(),
    l = tram ? 11 : 4.2,
    w = tram ? 2.41 : 1.87;
  box(0, 0.61, 0, w, 0.62, l, c);
  box(0, 0.97, 0, w + 0.01, 0.13, l - 0.08, c);
  if (!tram) {
    for (let k of [-1, 1]) {
      box(0, 0.47, k * 2.14, 1.95, 0.11, 0.14, stone);
      box(0, 0.69, k * 2.116, 0.86, 0.28, 0.055, black);
      for (let t = -3; t <= 3; t++) box(t * 0.11, 0.69, k * 2.15, 0.035, 0.23, 0.031, stone);
      box(0, 1.31, k * 1.17, 1.73, 0.85, 0.11, glass, 1, 0, -k * 0.58);
      for (let g of [-1, 1]) box(0.87 * g, 1.31, k * 1.17, 0.1, 0.85, 0.1, c, 0, 0, -k * 0.58);
      box(k * 0.99, 1.17, 0.81, 0.17, 0.12, 0.19, iron);
      box(k * 0.949, 0.88, 0, 0.045, 0.05, 3.91, stone);
    }
  } else box(0, 1.1, 0, w, 0.27, l, cream);
  box(0, tram ? 1.94 : 1.34, 0, w - 0.13, tram ? 1.48 : 0.69, tram ? l - 0.2 : 1.97, glass, 1);
  box(0, tram ? 2.85 : 1.72, 0, w, tram ? 0.32 : 0.104, tram ? l : 2.02, tram ? cream : c);
  for (let s of [-1, 1]) {
    for (let j of [-1, 1]) {
      cyl(w * 0.49 * s, 0.382, l * 0.32 * j, 0.79, 0.27, 0.79, black, 0, 0, 0, PI / 2);
      cyl(w * 0.532 * s, 0.382, l * 0.32 * j, 0.377, 0.171, 0.377, stone, 0, 0, 0, PI / 2);
      box(s * 0.63, 0.83, l * 0.505 * j, 0.3, 0.22, 0.088, j === 1 ? cream : scarlet, 2);
    }
    for (let j = tram ? -5 : -1; j <= (tram ? 5 : 1); j++)
      box(
        s * (w * 0.5 - 0.06),
        tram ? 1.94 : 1.34,
        j * (tram ? 1.05 : 0.92),
        0.15,
        tram ? 1.56 : 0.62,
        0.096,
        c,
      );
  }
  if (tram) {
    billboard(0, 2.46, 5.49, 1.91, 0.42, route);
    for (let k of [-1, 1]) box(0, 4.46, k * 0.78, 0.09, 3.36, 0.09, iron, 0, 0, -k * 0.5);
  }
  vehicles.push({
    id,
    axis,
    index,
    tram,
    dir: index % 2 ? -1 : 1,
    p: tram ? -13 : -49 + index * 13,
  });
}
function person(team, x, z, i) {
  const c =
    team === 0
      ? 0xe43e26
      : team === 1
        ? 0x2078ee
        : pick([0xffce66, 0x516367, 0x71382c, cream, teal]);
  const id = group();
  box(0, 0.95, 0, 0.43, 0.57, 0.32, c);
  box(0, 1.26, 0, 0.53, 0.22, 0.35, c);
  box(0, 1.41, 0, 0.21, 0.22, 0.21, 0xc88457);
  box(0, 1.54, 0.175, 0.22, 0.043, 0.015, black);
  box(0, 0.8, 0, 0.448, 0.09, 0.34, 0x392a25);
  box(0, 1.52, 0, 0.32, 0.35, 0.32, 0xd29b74);
  cyl(0, 1.71, 0, 0.45, 0.15, 0.45, team < 2 ? c : black);
  if (team < 2) box(0, 1, -0.23, 0.42, 0.49, 0.23, iron);
  const limbs = [];
  for (let s = 0; s < 2; s++) {
    limbs.push(group());
    box(0, -0.34, 0, 0.18, 0.68, 0.21, black);
    box(0, -0.67, 0.04, 0.19, 0.13, 0.32, iron);
    limbs.push(group());
    box(0, -0.29, 0, 0.136, 0.62, 0.2, c);
  }
  walkers.push({ id, x, z, team, i, limbs, phase: rand() * 6, yaw: 0 });
}
function city() {
  avenue();
  backdrop();
  build('Astor Cinema', -18, -14.6, 0, 5, 4, 0xba6951, 0);
  build('Central Post', 14.6, -18, -PI / 2, 5, 3, 0xe0c392, 1);
  build('Hotel Alba', -14.6, 18, PI / 2, 5, 4, 0xd9af85, 2);
  build('Market Hall', 18, 24, PI, 5, 2, 0x9e5144, 3);
  for (let a of [0, 1]) for (let i = 0; i < 8; i++) vehicle(a, i);
  vehicle(1, 0, true);
  for (let team of [0, 1]) for (let i = 0; i < 15; i++) person(team, 0, 0, i);
  for (let i = 0; i < 32; i++)
    person(2, (i % 2 ? 1 : -1) * (7 + rand() * 1.7), rand() * 54 - 27, i);
  current = 0;
}
// 3. Simulation
// The simulation has its own clock. Orders stay editable while planning.
let mode = 'title',
  paused = false,
  time = 0,
  selected = 0,
  tool = 'order',
  result = '',
  tramZ = -50,
  points,
  units,
  evac = 0,
  contact = false,
  charges = 3,
  nextWave = 16,
  notice = '',
  until = 0;
const debris = [],
  dust = [],
  sparks = [],
  rubble = [],
  rings = [];
let audio;
function sound(freq, seconds, volume, type = 'sine') {
  if (!audio || quiet) return;
  const o = audio.createOscillator(),
    g = audio.createGain(),
    now = audio.currentTime;
  o.type = type;
  o.frequency.setValueAtTime(freq, now);
  o.frequency.exponentialRampToValueAtTime(freq * 0.43, now + seconds);
  g.gain.setValueAtTime(volume, now);
  g.gain.exponentialRampToValueAtTime(0.0001, now + seconds);
  o.connect(g);
  g.connect(audio.destination);
  o.start();
  o.stop(now + seconds);
}
function tell(s) {
  notice = s;
  until = time + 4;
}
function pool() {
  for (let j = 0; j < 360; j++) {
    let id = group(trs(0, -20, 0)),
      r = 0.15 + rand() * 0.68;
    box(0, 0, 0, r, r * 0.64, r * 1.38, pick([0x955342, 0xc6aa87, 0x6c625d, 0x474543, 0xb28e6d]));
    debris.push({ id, r, active: false });
  }
  current = 0;
}
let cursor = 0;
function effect(x, y, z, strength) {
  for (let i = 0; i < strength * 8; i++) {
    let p = debris[cursor++ % debris.length];
    Object.assign(p, {
      active: true,
      x,
      y,
      z,
      vx: rand() * 9 - 4.5,
      vy: rand() * 6 + 1,
      vz: rand() * 9 - 4.5,
      a: rand() * 5,
      spin: rand() * 7,
      life: 0,
    });
  }
  for (let i = 0; i < strength * 6; i++)
    dust.push({
      x: x + rand() * 3 - 1.5,
      y,
      z: z + rand() * 3 - 1.5,
      r: rand() + 0.5,
      t: 0,
      life: 1.4 + rand() * 2,
    });
}
function street(s, k = 5) {
  return [s.x + sin(s.b.angle) * k, s.z + cos(s.b.angle) * k];
}
function fracture(s) {
  if (!s || s.broken) return;
  const [x, z] = street(s);
  s.broken = true;
  s.hp = 0;
  s.timer = 0;
  s.origin = s.y;
  // A shared wall carries neighbouring upper floors until both piers are gone.
  for (let offset of [-1, 1]) {
    let neighbour = s.b.bays[s.i + offset]?.[s.j];
    if (neighbour && !neighbour.broken && --neighbour.hp === 0) neighbour.failure = 0.42;
  }
  sound(77, 0.72, 0.15, 'triangle');
  effect(x, s.y, z, 3);
  // A failed bay crushes into a smaller layer. Every floor above must settle.
  for (let h = s.j + 1; h < s.b.floors; h++) {
    let up = s.b.bays[s.i][h];
    up.delay = 0.1 * (h - s.j);
    up.tilt = (rand() - 0.5) * 0.14;
  }
  if (!s.b.bays[s.i].some((o) => o !== s && o.broken)) {
    const [a, b] = street(s, 7.2);
    rubble.push({ x: a, z: b, age: 0 });
  }
}
function physics(dt) {
  for (let b of buildings)
    for (let stack of b.bays) {
      let floor = 0.22;
      for (let s of stack) {
        if (s.failure > 0) {
          s.failure -= dt;
          if (s.failure <= 0) fracture(s);
        }
        if (s.broken) s.timer += dt;
        const scale = s.broken ? max(0.105, 1 - s.timer * 1.55) : 1;
        let target = floor + scale * 1.675;
        if (s.delay > 0) s.delay -= dt;
        else if (s.y > target || s.v < 0) {
          s.v -= 16 * dt;
          s.y += s.v * dt;
          if (s.y <= target) {
            let impact = -s.v;
            s.y = target;
            s.v = 0;
            if (impact > 6) {
              let [x, z] = street(s);
              effect(x, target, z, 2);
              sound(94, 0.28, 0.064);
              let below = stack[s.j - 1];
              if (below && !below.broken && impact > 8.2 && --below.hp <= 0) fracture(below);
              if (!s.broken && impact > 8.7 && --s.hp <= 0) s.failure = 0.15;
            }
          }
        }
        floor = s.y + scale * 1.675;
        const lean = s.tilt * (1 - scale * 0.6),
          out = (1 - scale) * (2 + sin(s.i * 4 + s.j) * 0.79);
        const [x, z] = street(s, out);
        const slab = trs(
          x,
          s.y,
          z,
          b.angle + 0.18 * (1 - scale) * cos(s.i + s.j * 4),
          lean * 0.3 + (1 - scale) * 0.13 * sin(s.i + s.j * 5),
          lean,
          1,
          scale,
          1,
        );
        move(s.id, slab);
        if (!s.broken) move(s.face, slab);
        else {
          const duration = sqrt((s.origin - 0.28) / 6);
          let progress = min(1, s.timer / duration);
          let angle = progress * PI * 0.48;
          let [fx, fz] = street(s, 4.22 + progress * (2.56 + s.i * 0.12));
          let y = s.origin - (s.origin - 0.33) * progress * progress;
          const pose = trs(
            fx,
            y,
            fz,
            b.angle + 0.18 * progress * sin(s.i + 2),
            angle,
            progress * 0.05,
            1,
            1,
            1 - 0.84 * progress,
          );
          move(s.face, mul(pose, trs(0, 0, -4.22)));
          if (progress === 1 && !s.landed) {
            s.landed = true;
            effect(fx, 0.65, fz, 2);
            sound(63, 0.32, 0.075);
          }
        }
      }
    }
  for (let p of debris)
    if (p.active) {
      p.life += dt;
      p.vy -= 17 * dt;
      p.x += dt * p.vx;
      p.y += dt * p.vy;
      p.z += dt * p.vz;
      p.a += dt * p.spin;
      if (p.y < p.r * 0.32 + 0.19) {
        p.y = p.r * 0.32 + 0.19;
        p.vy *= -0.28;
        p.vx *= 0.59;
        p.vz *= 0.59;
        p.spin *= 0.42;
        if (p.vy < 0.4) p.active = false;
      }
      move(p.id, trs(p.x, p.y, p.z, p.a, p.a * 0.3, p.a * 0.21));
    }
  for (let r of rubble) r.age += dt;
  for (let p of dust) {
    p.t += dt;
    p.x += dt * 0.8;
    p.y += dt * 0.83;
    p.r += dt * 1.06;
  }
  for (let i = dust.length - 1; i >= 0; i--) if (dust[i].t > dust[i].life) dust.splice(i, 1);
  for (let list of [sparks, rings])
    for (let i = list.length - 1; i >= 0; i--) {
      list[i].life -= dt;
      if (list[i].life <= 0) list.splice(i, 1);
    }
}
function reset() {
  points = ['Post', 'Crossing', 'Plaza'].map((name, i) => ({
    name,
    x: 0,
    z: (i - 1) * 12,
    control: 0,
    count: [0, 0],
    owner: -1,
  }));
  units = Array.from({ length: 6 }, (_, i) => ({
    team: i < 3 ? 0 : 1,
    id: i % 3,
    x: i < 3 ? -21 : 21,
    z: ((i % 3) - 1) * 3,
    hp: 100,
    goal: i % 3,
    wait: 0,
    cool: 0,
    boost: 0,
    shots: 0,
  }));
  for (let s of sections)
    Object.assign(s, {
      broken: false,
      delay: 0,
      timer: 0,
      failure: 0,
      landed: false,
      tilt: 0,
      v: 0,
      y: s.rest,
      hp: 2,
    });
  for (let p of debris) {
    p.active = false;
    move(p.id, trs(0, -20, 0));
  }
  for (let l of [rubble, dust, sparks, rings]) l.length = 0;
  for (let v of vehicles) v.p = v.tram ? -13 : -49 + v.index * 13;
  for (let p of walkers)
    if (p.team === 2) {
      p.x = (p.i % 2 ? 1 : -1) * 8;
      p.z = rand() * 54 - 27;
      p.safe = false;
    }
  selected = 0;
  time = 0;
  nextWave = 16;
  tramZ = -50;
  evac = 0;
  points.red = points.blue = 0;
  points.bonus = [0, 0];
  result = '';
  tool = 'order';
  contact = false;
  charges = 3;
  notice = '';
  until = 0;
  paused = false;
}
function order(i) {
  let u = units[selected];
  u.goal = i;
  const p = points[i];
  rings.push({ x: p.x, z: p.z, life: 1 });
  sound(560, 0.15, 0.045);
  tell(['Ember', 'Kite', 'Vale'][selected] + ' → ' + p.name);
}
function pulse() {
  let u = units[selected];
  if (u.cool > 0 || u.wait > 0) return;
  u.cool = 25;
  u.boost = 7;
  sound(360, 0.34, 0.08);
  tell('Rally active for 7 seconds');
}
const dist = (a, b) => hypot(a.x - b.x, a.z - b.z);
// A shift in control along the tram line can overturn a static majority.
function tramRun() {
  const before = tramZ;
  tramZ = -54 + (time % 45) * 1.8;
  if (!contact || tramZ < before) return;
  for (let p of points)
    if (before < p.z && tramZ >= p.z) {
      let team = p.owner;
      if (team < 0 || p.count[team] <= p.count[1 - team]) {
        tell('Tram passed ' + p.name + ' · no clear owner');
        continue;
      }
      points[team ? 'blue' : 'red'] += 5;
      points.bonus[team] += 5;
      tell((team ? 'Blue' : 'Red') + ' +5 · Tram at ' + p.name);
      sound(team ? 330 : 740, 0.54, 0.06);
    }
}
function duel(dt) {
  if (time >= nextWave) {
    nextWave += 16;
    let id = Math.floor(time / 16) % 3;
    let aims = points.map((p) => p.control + p.count[0] * 15 - p.count[1] * 38);
    if (
      points[units[3 + id].goal].owner !== 1 ||
      units.slice(3).some((u) => u.id !== id && u.goal === units[3 + id].goal)
    )
      units[3 + id].goal = aims.indexOf(max(...aims));
    const b = buildings[(id + Math.floor(time / 48)) % 4];
    let s = b.bays[Math.floor(rand() * b.count)].find((f) => !f.broken);
    if (s) {
      fracture(s);
      tell(b.name + ' damaged · debris slows movement');
    }
  }
  for (let p of points) p.count = [0, 0];
  for (let u of units) {
    u.cool = max(0, u.cool - dt);
    u.boost = max(0, u.boost - dt);
    if (u.wait > 0) {
      u.wait = max(0, u.wait - dt);
      continue;
    }
    const goal = points[u.goal];
    let tx = goal.x + (u.team ? 1.7 : -1.7),
      tz = goal.z + u.id - 1;
    // Stay inside the two streets while turning the corner.
    if (abs(u.x) > 4 && abs(tz) > 5) tz = Math.sign(tz) * 3;
    let dx = tx - u.x,
      dz = tz - u.z,
      range = hypot(dx, dz),
      speed = u.boost > 0 ? 4.8 : u.team ? 2.73 : 2.67;
    if (rubble.some((r) => dist(r, u) < 6.7)) speed *= 0.35;
    if (range > 0.14) {
      u.x += (speed * dt * dx) / range;
      u.z += (speed * dt * dz) / range;
    }
    u.walk = range > 0.14;
    const enemy = units
      .filter((v) => !v.wait && v.team !== u.team && dist(v, u) < 8)
      .sort((a, b) => dist(a, u) - dist(b, u))[0];
    if (enemy) {
      contact = true;
      u.shots -= dt;
      if (u.shots <= 0) {
        u.shots = 0.72 + rand() * 0.4;
        enemy.hp -=
          (u.boost > 0 ? 11 : u.team ? 7.42 : 6.8) *
          (u.walk ? 0.72 : 1) *
          (enemy.boost > 0 ? 0.67 : 1);
        sparks.push({ x: u.x, z: u.z, ex: enemy.x, ez: enemy.z, life: 0.21 });
        sound(100 + rand() * 80, 0.083, 0.023, 'triangle');
        if (enemy.hp <= 0) {
          effect(enemy.x, 0.6, enemy.z, 1);
          enemy.wait = 6;
          enemy.hp = 100;
          enemy.x = enemy.team ? 22 : -22;
          enemy.z = (enemy.id - 1) * 3;
          enemy.boost = 0;
          if (!enemy.team) tell(['Ember', 'Kite', 'Vale'][enemy.id] + ' regrouping');
        }
      }
    } else u.hp = min(100, u.hp + dt * 1.2);
    for (let p of points) if (dist(u, p) < 4.35) p.count[u.team]++;
  }
  for (let p of points) {
    const diff = p.count[0] - p.count[1];
    p.control = clamp(p.control + dt * diff * 23, -100, 100);
    if (abs(p.control) >= 100) p.owner = p.control > 0 ? 0 : 1;
    else if ((p.owner === 0 && p.control <= 0) || (p.owner === 1 && p.control >= 0)) p.owner = -1;
  }
  if (contact) {
    for (let team of [0, 1]) {
      if (points.filter((p) => p.owner === team && p.count[team] > p.count[1 - team]).length >= 2)
        points[team ? 'blue' : 'red'] += dt;
    }
  }
  tramRun();
  if (points.red >= 45 || points.blue >= 45 || time >= 180) {
    result =
      abs(points.red - points.blue) < 0.1
        ? 'Stalemate'
        : points.red > points.blue
          ? 'Square secured'
          : 'Square lost';
    paused = true;
  }
}
function animate(dt) {
  time += dt;
  if (mode === 'mission') duel(dt);
  physics(dt);
  const alert = mode === 'mission' && contact;
  for (let v of vehicles) {
    if (mode === 'mission' && v.tram) {
      v.p = tramZ;
      move(v.id, trs(0, 0.02, tramZ));
      continue;
    }
    let speed = v.tram ? 3.2 : 5.4;
    const stop =
      Math.floor(time / 10) % 2 !== v.axis && v.dir * v.p < -9 && v.dir * v.p > -14 && !v.tram;
    const queued = vehicles.some(
      (other) =>
        other !== v &&
        other.axis === v.axis &&
        other.dir === v.dir &&
        other.tram === v.tram &&
        (other.p - v.p) * v.dir > 0 &&
        (other.p - v.p) * v.dir < 6,
    );
    const crossing = vehicles.some(
      (other) => other.axis !== v.axis && abs(other.p) < (other.tram ? 10 : 7),
    );
    const blocked = crossing && v.dir * v.p < -8 && v.dir * v.p > -12 && !v.tram;
    if (((!stop && !blocked) || alert) && !queued) v.p += dt * speed * v.dir;
    if (v.p * v.dir > 55 && !alert) v.p = -55 * v.dir;
    let q = v.tram ? 0 : v.dir * (v.axis ? -3.7 : 3.7);
    move(
      v.id,
      trs(
        v.axis ? q : v.p,
        0.02,
        v.axis ? v.p : q,
        v.axis ? (v.dir > 0 ? 0 : PI) : (v.dir * PI) / 2,
      ),
    );
  }
  for (let p of walkers) {
    let walk = true;
    if (p.team < 2) {
      let u = units[p.team * 3 + Math.floor(p.i / 5)];
      if (mode !== 'mission' || u.wait) {
        for (let i of [p.id, ...p.limbs]) move(i, trs(0, -22, 0));
        continue;
      }
      let a = p.i * 2.51;
      p.x = u.x + cos(a) * 1.23;
      p.z = u.z + sin(a) * 1.23;
      p.yaw = u.team ? -PI / 2 : PI / 2;
      walk = u.walk;
    } else {
      if (p.safe) continue;
      let dir = alert ? Math.sign(p.z || 1) : p.i % 4 < 2 ? 1 : -1;
      p.yaw = dir > 0 ? 0 : PI;
      const slow = rubble.some((r) => dist(r, p) < 3.1);
      p.z += dir * dt * (alert ? 2.65 : 1.07) * (slow ? 0.18 : 1);
      if (abs(p.z) > 32) {
        if (alert) {
          p.safe = true;
          evac++;
          p.z = 120;
        } else p.z *= -0.99;
      }
    }
    if (walk) p.phase += dt * (alert ? 11 : 6);
    let m = trs(p.x, 0.24 + (walk ? 0.055 * abs(sin(p.phase)) : 0), p.z, p.yaw);
    move(p.id, m);
    for (let k = 0; k < 4; k++) {
      let side = k < 2 ? -1 : 1,
        arm = k % 2;
      move(
        p.limbs[k],
        mul(
          m,
          trs(
            side * (arm ? 0.305 : 0.118),
            arm ? 1.26 : 0.71,
            0,
            0,
            walk ? sin(p.phase) * side * (arm ? -0.52 : 0.57) : 0,
          ),
        ),
      );
    }
  }
}
// 4. Input and presentation
const ui = $('ui'),
  fx = $('fx'),
  ctx = fx.getContext('2d');
const home = { x: 0, y: 3, z: 0, d: 57, yaw: 0.56, pitch: 0.62 },
  cam = { ...home },
  goal = { ...home };
let demo = false,
  stage = 0;
let weather = 0,
  dusk = 0.1,
  rain = 0,
  brief = false,
  quiet = false,
  clock = 0,
  free = false,
  hidden = false;
const names = ['Ember', 'Kite', 'Vale'],
  colors = ['#ff5b3d', '#519bff', '#fff0ce'];
function btn(id, text, style = '') {
  return '<button data-act="' + id + '" class="' + style + '">' + text + '</button>';
}
function hud() {
  if (mode === 'title') {
    ui.innerHTML = `<section class="title"><div class="intro"><div class="tag">Vesper Square &nbsp; / &nbsp; 01</div><h1>Revolution <em>II</em></h1><p>At the last tram stop in the old city, three crews stand between you and the square.</p><div class="actions">${btn('start', 'Take command', 'primary')}${btn('studio', 'Explore the city')}</div></div><div class="credit">The Vesper District <span>48° 12′ N &nbsp; · &nbsp; 16° 22′ E</span></div></section>`;
    return;
  }
  let mission = mode === 'mission';
  ui.innerHTML = `<div class="hud"><div class="toolbar">${btn('home', '‹ Menu')}${btn('pause', paused ? 'Resume' : 'Pause')}${btn('center', 'Recenter')}</div>
 ${mission ? '<div class="score"><strong id="red"></strong><b id="timer"></b><strong id="blue"></strong></div>' : ''}
 <div class="toolbar">${btn('weather', ['Sunset', 'Rain', 'Night'][weather])}${btn('detail', quality < 1 ? 'Eco' : 'Fine')}${btn('sound', quiet ? 'Muted' : 'Audio')}${btn('help', '?')}</div>
 <div class="objective" id="note"></div>
 <div class="deck">${mission ? names.map((n, i) => btn('u' + i, i + 1 + ' &nbsp; ' + n + '<small id="stat' + i + '"></small><span id="bar' + i + '"></span>', selected === i && tool === 'order' ? 'on' : '')).join('') + btn('rally', 'Rally <small id="cool"></small>') : btn('demo', 'Cascade', demo ? 'on' : '') + btn('street', 'Street view') + btn('orbit', free ? 'Stop orbit' : 'Orbit')}
 ${btn('break', mission ? 'Fracture <small>' + charges + ' remaining</small>' : 'Fracture', tool === 'break' ? 'on' : '')}${mission ? '' : btn('reset', 'Restore')}</div></div>`;
  if (brief || result) {
    let title = result || (mission ? 'Hold Vesper Square' : 'Explore Vesper Square');
    ui.innerHTML += `<div class="dialog"><section class="panel"><div class="tag">${result ? 'After action' : mission ? 'Operation 01' : 'Free camera'}</div><h2>${title}</h2>
 ${result ? `<p>Red scored ${Math.floor(points.red)}s including ${points.bonus[0]}s from the tram. Blue scored ${Math.floor(points.blue)}s including ${points.bonus[1]}s from the tram.</p><p>${evac} of 32 residents evacuated. ${sections.filter((s) => s.broken).length} structural sections lost.</p>` : mission ? `<p>Command red. Hold two occupied flags for 45 seconds in total. The higher score wins after 3 minutes.</p><p>Tram 07 runs north to south every 45 seconds. Earn 5 bonus seconds for each stop you hold as it passes.</p><p>Select a crew, then tap a flag. Rally boosts that crew for 7 seconds. Exhausted crews regroup and return.</p><p>Fracture a building to slow nearby movement. Residents use those streets too.</p>` : '<p>Choose Fracture and tap any of the four main buildings to bring down one section. Hit another floor to test the supports.</p>'}
 ${result ? '' : '<p>Drag to orbit. Scroll or pinch to zoom. Shift-drag to pan. Space pauses. H hides the interface.</p>'}
 <div class="actions">${btn('home', 'Menu')}${btn(result ? 'retry' : 'go', result ? 'Replay' : mission ? 'Command red' : 'Explore', 'primary')}</div></section></div>`;
  }
}
function start(m) {
  mode = m;
  demo = false;
  reset();
  free = false;
  ui.hidden = hidden = false;
  Object.assign(goal, home);
  if (m === 'mission') {
    goal.yaw = 0.28;
    goal.pitch = 1.06;
    goal.d = 54;
    goal.y = 0;
  }
  brief = m === 'mission';
  paused = brief;
  hud();
}
function action(a) {
  if (!a) return;
  if (!audio && window.AudioContext && !quiet) {
    try {
      audio = new window.AudioContext();
    } catch {
      quiet = true;
    }
  }
  if (audio && !quiet) audio.resume();
  if (a === 'start' || a === 'retry') start('mission');
  if (a === 'studio') start('studio');
  if (a === 'home') start('title');
  if (a === 'go') {
    brief = false;
    paused = false;
  }
  if (a === 'help') {
    paused = true;
    brief = true;
  }
  if (a === 'pause') paused = !paused;
  if (['center', 'orbit', 'break', 'reset', 'street'].includes(a)) demo = false;
  if (a === 'reset') {
    reset();
    physics(0);
  }
  if (a === 'demo') {
    reset();
    demo = true;
    stage = 0;
    free = false;
    Object.assign(goal, { x: -17, y: 7, z: -11, d: 28, yaw: 0.52, pitch: 0.53 });
    tell('Astor Cinema · watch the centre bays');
  }
  if (a === 'sound') {
    quiet = !quiet;
    if (quiet) audio?.suspend();
    else audio?.resume();
  }
  if (a === 'detail') {
    quality = quality >= 1 ? 0.72 : min(1.6, window.devicePixelRatio);
    size();
  }
  if (a === 'weather') weather = (weather + 1) % 3;
  if (a === 'center') {
    Object.assign(goal, home);
    free = false;
    if (mode === 'mission') Object.assign(goal, { pitch: 1.06, yaw: 0.28, d: 54, y: 0 });
  }
  if (a === 'street') {
    Object.assign(goal, { x: -9, y: 3, z: -8, d: 17, yaw: 0.75, pitch: 0.06 });
    free = false;
  }
  if (a === 'orbit') free = !free;
  if (a[0] === 'u') {
    selected = +a[1];
    tool = 'order';
  }
  if (a === 'rally') pulse();
  if (a === 'break' && (charges || mode === 'studio')) tool = tool === 'break' ? 'order' : 'break';
  hud();
}
ui.onclick = (e) => action(e.target.closest('button')?.dataset.act);
function overlay() {
  if (fx.width !== width || fx.height !== height) {
    fx.width = width;
    fx.height = height;
  }
  ctx.clearRect(0, 0, width, height);
  if (rain > 0.02) {
    ctx.strokeStyle = 'rgba(195,218,245,' + 0.36 * rain + ')';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let i = 0; i < 420; i++) {
      let x = (i * 277 + clock * 160) % width,
        y = (i * 317 + clock * (660 + (i % 7) * 52)) % height;
      ctx.moveTo(x, y);
      ctx.lineTo(x + 4, y + 18);
    }
    ctx.stroke();
  }
  for (let p of dust) {
    let [x, y, d] = project(p.x, p.y, p.z);
    if (d < 1) continue;
    let r = (p.r * height) / d,
      g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, 'rgba(184,158,131,' + 0.29 * (1 - p.t / p.life) + ')');
    g.addColorStop(1, '#b2998000');
    ctx.fillStyle = g;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }
  for (let s of sparks) {
    let a = project(s.x, 1, s.z),
      b = project(s.ex, 1, s.ez);
    ctx.beginPath();
    ctx.moveTo(a[0], a[1]);
    ctx.lineTo(b[0], b[1]);
    ctx.strokeStyle = '#ffde88';
    ctx.lineWidth = 1.6;
    ctx.stroke();
  }
  if (mode === 'title' || hidden) return;
  function ring(p, r, color, t = 1) {
    ctx.strokeStyle = color;
    ctx.lineWidth = 2;
    ctx.beginPath();
    for (let i = 0; i <= 60 * t; i++) {
      let a = (i * PI) / 30,
        [x, y] = project(p.x + sin(a) * r, 0.36, p.z - cos(a) * r);
      ctx.lineTo(x, y);
    }
    ctx.stroke();
  }
  function tag(p, label, color, y = 2.5) {
    let [x, v, d] = project(p.x, y, p.z);
    if (d < 0) return;
    ctx.font = 'bold 12px Arial';
    ctx.textAlign = 'center';
    let w = ctx.measureText(label).width + 18;
    ctx.fillStyle = '#0b141eee';
    ctx.fillRect(x - w / 2, v - 14, w, 25);
    ctx.fillStyle = color;
    ctx.fillRect(x - w / 2, v + 10, w, 2);
    ctx.fillText(label, x, v + 3);
  }
  if (mode === 'mission') for (let r of rubble) ring(r, 6.7, '#f8b85482');
  if (tool === 'break') {
    for (let b of buildings) tag(b, b.name, colors[2], b.floors * 3.35 + 2);
  }
  if (brief || result) return;
  if (mode === 'mission') {
    for (let u of units)
      if (!u.wait) {
        const on = u === units[selected];
        if (on && dist(u, points[u.goal]) > 4.35) {
          const target = points[u.goal];
          ctx.beginPath();
          ctx.setLineDash([4, 5]);
          ctx.moveTo(...project(u.x, 0.5, u.z).slice(0, 2));
          if (abs(u.x) > 4 && abs(target.z) > 5)
            ctx.lineTo(...project(Math.sign(u.x) * 4, 0.5, Math.sign(target.z) * 3).slice(0, 2));
          ctx.lineTo(...project(target.x, 0.5, target.z).slice(0, 2));
          ctx.strokeStyle = '#fff9';
          ctx.lineWidth = 1.5;
          ctx.stroke();
          ctx.setLineDash([]);
        }
        ring(u, 1.72, on ? 'white' : colors[u.team]);
        if (u.boost > 0) ring(u, 2.1, '#ffd178');
        let [x, y] = project(u.x, 2.2, u.z);
        ctx.fillStyle = '#171c20';
        ctx.fillRect(x - 16, y, 32, 5);
        ctx.fillStyle = colors[u.team];
        ctx.fillRect(x - 15, y + 1, 0.3 * u.hp, 3);
      }
    for (let p of points) {
      ring(p, 4.35, '#ffffff7a');
      ring(p, 4.35, colors[p.control > 0 ? 0 : 1], abs(p.control) / 100);
      tag(p, p.name.toUpperCase(), colors[p.owner < 0 ? 2 : p.owner], 4.3);
    }
    if (abs(tramZ) < 21) tag({ x: 0, z: tramZ }, '07  +5', '#ffd075', 6);
    for (let p of rings) ring(p, (1 - p.life) * 5, 'white');
    $('red').textContent = 'RED ' + Math.floor(points.red);
    $('blue').textContent = Math.floor(points.blue) + ' BLUE';
    $('timer').innerHTML =
      Math.floor(max(0, 180 - time) / 60) +
      ':' +
      String(Math.floor(max(0, 180 - time) % 60)).padStart(2, '0') +
      '<br><small>FIRST TO 45</small>';
    for (let i = 0; i < 3; i++) {
      let u = units[i];
      $('stat' + i).textContent = u.wait
        ? 'Return ' + Math.ceil(u.wait) + 's'
        : u.boost > 0
          ? 'Rallied'
          : points[u.goal].name;
      $('bar' + i).style.width = u.hp + '%';
    }
    $('cool').textContent =
      units[selected].cool > 0 ? Math.ceil(units[selected].cool) + 's' : 'Ready';
  }
  $('note').textContent =
    tool === 'break'
      ? 'Tap a floor on a named building'
      : time < until
        ? notice
        : paused
          ? 'Paused · orders are open'
          : mode === 'mission'
            ? names[selected] +
              ' · Tap a flag    /    ' +
              evac +
              ' safe   /   Tram ' +
              (tramZ < -12
                ? 'to Post'
                : tramZ < 0
                  ? 'to Crossing'
                  : tramZ < 12
                    ? 'to Plaza'
                    : 'departed')
            : 'Drag to orbit · Scroll to zoom · Choose Fracture to break a floor';
}
function clickScene(x, y) {
  if (brief || result || mode === 'title' || hidden) return;
  const near = (p, h) => {
    let [u, v, d] = project(p.x, h, p.z);
    return d > 0 ? hypot(x - u, y - v) : Infinity;
  };
  if (tool === 'break') {
    // Intersect the camera ray with each remaining oriented bay.
    let f = 2.55 * min(1, (width / height) * 1.24),
      forward = norm([cam.x - eye[0], cam.y - eye[1], cam.z - eye[2]]),
      right = norm(cross(forward, [0, 1, 0])),
      up = cross(right, forward);
    const ray = forward.map(
      (v, i) =>
        v + (right[i] * (2 * x - width)) / (height * f) + (up[i] * (height - 2 * y)) / (height * f),
    );
    let best = Infinity,
      target;
    for (let s of sections)
      if (!s.broken) {
        let a = s.b.angle,
          c = cos(a),
          j = sin(a),
          dx = eye[0] - s.x,
          dz = eye[2] - s.z;
        let origin = [dx * c - dz * j, eye[1] - s.y, dx * j + dz * c],
          dir = [ray[0] * c - ray[2] * j, ray[1], ray[0] * j + ray[2] * c];
        let t0 = 0,
          t1 = Infinity;
        for (let k = 0; k < 3; k++) {
          let half = [1.83, 1.68, 4.75][k],
            v = dir[k] || 1e-9;
          let lo = (-half - origin[k]) / v,
            hi = (half - origin[k]) / v;
          t0 = max(t0, min(lo, hi));
          t1 = min(t1, max(lo, hi));
        }
        if (t0 <= t1 && t0 < best) {
          target = s;
          best = t0;
        }
      }
    if (!target) {
      for (let b of buildings)
        if (near(b, b.floors * 3.35 + 2) < 52) target = b.bays[2].find((s) => !s.broken);
    }
    if (target) {
      fracture(target);
      if (mode === 'mission') {
        charges--;
        tool = 'order';
        hud();
      }
      tell(target.b.name + ' · floor ' + (target.j + 1) + ' lost');
    }
    return;
  }
  if (mode !== 'mission') return;
  let flag = points.findIndex((p) => near(p, 4.3) < 40);
  if (flag >= 0) {
    order(flag);
    return;
  }
  let unit = units.slice(0, 3).findIndex((u) => !u.wait && near(u, 1) < 25);
  if (unit >= 0) {
    action('u' + unit);
    return;
  }
  flag = points.findIndex((p) => near(p, 0) < max(40, height * 0.1));
  if (flag >= 0) order(flag);
}
const pointers = new Map();
let dragged = false,
  origin = [0, 0];
canvas.onpointerdown = (e) => {
  canvas.setPointerCapture(e.pointerId);
  pointers.set(e.pointerId, [e.clientX, e.clientY]);
  origin = [e.clientX, e.clientY];
  dragged = pointers.size > 1;
};
canvas.onpointermove = (e) => {
  let last = pointers.get(e.pointerId);
  if (!last || mode === 'title' || brief) return;
  let dx = e.clientX - last[0],
    dy = e.clientY - last[1];
  if (pointers.size > 1) {
    let p = [...pointers.values()].find((a) => a !== last);
    goal.d = clamp(
      (goal.d * hypot(p[0] - last[0], p[1] - last[1])) /
        max(1, hypot(p[0] - e.clientX, p[1] - e.clientY)),
      8,
      87,
    );
  } else if (e.shiftKey || e.buttons === 2) {
    let k = (goal.d / height) * 0.72;
    goal.x = clamp(goal.x - (dx * cos(cam.yaw) + dy * sin(cam.yaw)) * k, -23, 23);
    goal.z = clamp(goal.z - (dy * cos(cam.yaw) - dx * sin(cam.yaw)) * k, -23, 23);
  } else {
    goal.yaw -= dx * 0.006;
    goal.pitch = clamp(goal.pitch + dy * 0.005, 0.035, 1.48);
  }
  if (hypot(e.clientX - origin[0], e.clientY - origin[1]) > 5) dragged = true;
  pointers.set(e.pointerId, [e.clientX, e.clientY]);
};
canvas.onpointerup = (e) => {
  if (!dragged) clickScene(e.clientX, e.clientY);
  pointers.delete(e.pointerId);
};
canvas.onpointercancel = (e) => pointers.delete(e.pointerId);
canvas.oncontextmenu = (e) => e.preventDefault();
canvas.onwheel = (e) => {
  if (mode !== 'title') goal.d = clamp(goal.d * Math.exp(e.deltaY * 0.001), 8, 87);
};
window.onkeydown = (e) => {
  if (e.repeat || mode === 'title') return;
  if (e.key === 'Escape') {
    if (brief) action('go');
    else if (tool === 'break') {
      tool = 'order';
      hud();
    } else if (!result) action('pause');
    return;
  }
  if (result || brief) return;
  if (e.code === 'Space') {
    e.preventDefault();
    action('pause');
  }
  if (e.code === 'KeyH') {
    hidden = !hidden;
    ui.hidden = hidden;
  }
  if (mode === 'mission' && '123'.includes(e.key)) action('u' + (+e.key - 1));
};
city();
pool();
prepare();
start('title');
let last = performance.now(),
  bank = 0,
  slow = 0;
function cascade() {
  const cues = [
    [1.6, 1, 1],
    [2.2, 3, 1],
    [3.6, 3, 0],
    [4.1, 1, 0],
    [5.2, 4, 0],
    [5.9, 0, 0],
  ];
  if (stage < cues.length && time >= cues[stage][0]) {
    const [, i, j] = cues[stage++];
    fracture(buildings[0].bays[i][j]);
  }
  goal.yaw = 0.52 - 0.076 * time;
  goal.pitch = 0.53 + 0.035 * time;
  goal.d = 28 + sin(time * 0.64) * 1.8;
  goal.y = 7 - min(4, max(0, time - 2));
  if (time > 9) {
    demo = false;
    hud();
    tell('Restore the district or replay Cascade');
  }
}
function frame(now) {
  let elapsed = max(0, (now - last) / 1000),
    dt = min(0.15, elapsed);
  last = now;
  clock += dt;
  if (!paused) {
    if (demo) cascade();
    bank += dt;
    while (bank >= 1 / 60 && !paused) {
      animate(1 / 60);
      bank -= 1 / 60;
      if (result) {
        ui.hidden = hidden = false;
        hud();
      }
    }
  }
  if (mode === 'title')
    Object.assign(goal, {
      x: width < 620 ? 0 : -5,
      y: 4,
      z: width < 620 ? 0 : 6,
      yaw: 0.58 + 0.16 * sin(clock * 0.12),
      pitch: 0.53,
      d: width < 620 ? 50 : 51,
    });
  if (free) goal.yaw += dt * 0.17;
  for (let k in cam) cam[k] += (goal[k] - cam[k]) * (1 - Math.exp(-dt * 7));
  dusk += ([0.14, 0.58, 1][weather] - dusk) * dt * 2;
  rain += ((weather === 1 ? 1 : 0) - rain) * dt * 2;

  render(cam, clock, dusk, rain, mode === 'mission' ? 0.12 : 1);
  overlay();
  if (elapsed > 0.044 && quality >= 1) slow++;
  else slow = max(0, slow - 1);
  if (slow > 55) {
    quality = 0.82;
    size();
    slow = 0;
    if (mode !== 'title') hud();
  }
  window.requestAnimationFrame(frame);
}
window.requestAnimationFrame(frame);
