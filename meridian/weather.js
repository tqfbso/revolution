import * as T from 'three';
import { random } from './district.js';

// A second camera below the asphalt renders the street reflected in puddles.
// Only use this pass near eye level. It reuses the main shadow atlas.
export function weather(scene, renderer, road, sun) {
  const rand = random(117);
  const mirror = new T.PerspectiveCamera();
  const pool = new T.WebGLRenderTarget(640, 400);
  const projection = new T.Matrix4(),
    aim = new T.Vector3();
  const amount = { value: 0 };
  road.material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, {
      reflection: { value: pool.texture },
      puddle: { value: projection },
      wet: amount,
    });
    shader.vertexShader =
      'uniform mat4 puddle; varying vec4 projected; varying vec3 ground;\n' +
      shader.vertexShader.replace(
        '#include <project_vertex>',
        `
 #include <project_vertex>
 vec4 patchWorld=modelMatrix*vec4(transformed,1.);
 projected=puddle*patchWorld;
 ground=patchWorld.xyz;
 `,
      );
    shader.fragmentShader =
      `uniform sampler2D reflection;
 uniform float wet;
 varying vec4 projected;
 varying vec3 ground;
 float hashP(vec2 q){return fract(sin(dot(q,vec2(43.76,19.5)))*4573.556);}
 float noiseP(vec2 p){
 vec2 i=floor(p),a=smoothstep(0.,1.,fract(p));
 return mix(mix(hashP(i),hashP(i+vec2(1.,0.)),a.x),mix(hashP(i+vec2(0.,1.)),hashP(i+1.),a.x),a.y);
 }
 ` +
      shader.fragmentShader.replace(
        '#include <opaque_fragment>',
        `
 if(wet>.001){
 vec2 q=ground.xz*vec2(.7,1.1);
 float ripple=texture2D(map,vMapUv).r-.13;
 float water=smoothstep(.29,.58,noiseP(q*.45)*.62+.23*noiseP(q*1.6)+.15*noiseP(q*5.)-ripple*.45);
 vec2 uv=projected.xy/projected.w*.5+.5+vec2(ripple*.016,ripple*.075);
 vec3 reflected=texture2D(reflection,clamp(uv,.001,.999)).rgb;
 float fresnel=1.-clamp(normalize(cameraPosition-ground).y,0.,1.);
 outgoingLight=mix(outgoingLight*(1.-wet*.16),reflected,wet*(.06+.72*water)*fresnel);
 }
 #include <opaque_fragment>
 `,
      );
  };
  const streaks = new Float32Array(1500 * 6);
  for (let i = 0; i < streaks.length; i += 6) {
    const x = rand() * 94 - 47,
      y = rand() * 22,
      z = rand() * 84 - 42;
    streaks.set([x, y, z, x - 0.066, y + 0.53, z - 0.038], i);
  }
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.BufferAttribute(streaks, 3));
  const rain = new T.LineSegments(
    g,
    new T.ShaderMaterial({
      uniforms: { seconds: { value: 0 }, strength: { value: 0 } },
      vertexShader: `uniform float seconds;
 void main(){
 vec3 p=position;
 p.y=mod(p.y-15.*seconds,22.);
 p.x+=sin(seconds*.45)*1.6;
 gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.);
 }`,
      fragmentShader: `uniform float strength;
 void main(){gl_FragColor=vec4(.74,.84,.89,strength*.25);}`,
      transparent: true,
      depthWrite: false,
    }),
  );
  rain.frustumCulled = false;
  scene.add(rain);
  const day = scene.fog.color.clone(),
    overcast = new T.Color(0x8c9ca6);
  return (camera, time, r) => {
    const storm = T.MathUtils.smoothstep(time, 18, 33) * (1 - T.MathUtils.smoothstep(time, 59, 80));
    rain.visible = storm > 0.01;
    rain.material.uniforms.seconds.value = time;
    rain.material.uniforms.strength.value = storm;
    sun.intensity = 3.65 - 2.45 * storm;
    scene.fog.color.copy(day).lerp(overcast, storm);
    scene.fog.density = 0.008 + storm * 0.004;
    amount.value = (1 - T.MathUtils.smoothstep(r, 8, 20)) * (0.77 + 0.23 * storm);
    if (amount.value < 0.001) return;
    mirror.copy(camera);
    mirror.position.y *= -1;
    camera.getWorldDirection(aim);
    aim.y *= -1;
    mirror.lookAt(aim.add(mirror.position));
    mirror.updateMatrixWorld();
    projection.multiplyMatrices(mirror.projectionMatrix, mirror.matrixWorldInverse);
    road.visible = false;
    renderer.setRenderTarget(pool);
    renderer.shadowMap.autoUpdate = false;
    renderer.render(scene, mirror);
    renderer.shadowMap.autoUpdate = true;
    renderer.setRenderTarget(null);
    road.visible = true;
  };
}
