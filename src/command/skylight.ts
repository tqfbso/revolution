// The light of the sky on every surface, as sums instead of a picture. Three would blur a picture
// of the sky and look it up four times for every pixel of every thing; this overcast sky is so
// plain that a few numbers per colour come within one part in a hundred of it. The numbers are
// fitted by tools/front/skylight.py: run it again when the sky's colours or the sun change.
import * as THREE from 'three/webgpu';
import { clamp, dot, float, mat3, max, mix, smoothstep, vec3 } from 'three/tsl';

type V3 = THREE.Node<'vec3'>;
type F = THREE.Node<'float'>;

/** Sums over height, height squared, the angle to the sun and that squared, for matt surfaces. */
const MATT = [
  [0.4376, 0.4494, 0.4631],
  [0.222, 0.2609, 0.3102],
  [-0.0357, -0.0311, -0.025],
  [0.1875, 0.15, 0.1062],
  [0.134, 0.1072, 0.0759],
];
/** The same for a dull shine, with the sun's glow to the fourth power and the height cubed. */
const DULL = [
  [0.4131, 0.4315, 0.4523],
  [0.4618, 0.5269, 0.609],
  [-0.0993, -0.0875, -0.0714],
  [0.0763, 0.0613, 0.0437],
  [0.0678, 0.0547, 0.0394],
  [0.6721, 0.5371, 0.3797],
  [-0.2907, -0.3146, -0.3442],
];
const c3 = (k: number[]) => vec3(k[0], k[1], k[2]);
const three = (k: number[][]) => mat3(c3(k[0]), c3(k[1]), c3(k[2])) as THREE.Node<'mat3'>;

function matt(y: F, s: F): V3 {
  return three(MATT.slice(0, 3))
    .mul(vec3(1, y, y.mul(y)))
    .add(c3(MATT[3]).add(c3(MATT[4]).mul(s)).mul(s)) as V3;
}

/** What a surface as rough as `rough` sees of the sky in a direction: its height, and how near the
 * sun it is. */
function sky(y: F, s: F, rough: F): V3 {
  const y2 = y.mul(y).toVar();
  const glow = max(s, 0).mul(max(s, 0)).toVar();
  const dull = three(DULL.slice(0, 3))
    .mul(vec3(1, y, y2))
    .add(three(DULL.slice(3, 6)).mul(vec3(s, s.mul(s), glow.mul(glow))))
    .add(c3(DULL[6]).mul(y2.mul(y)))
    .toVar();
  // Wet and polished things: the sky as it is, its horizon softened.
  const wide = rough.mul(0.9).add(0.02);
  const above = mix(vec3(0.78, 0.8, 0.82), vec3(0.5, 0.58, 0.68), max(y, 0).sqrt());
  const below = mix(vec3(0.39, 0.4, 0.41), vec3(0.11, 0.1, 0.085), clamp(y.mul(-6), 0, 1));
  const clear = mix(below, above, smoothstep(wide.negate(), wide, y)).add(
    vec3(1.5, 1.2, 0.85).mul(glow.mul(glow).mul(glow)),
  );
  const k = clamp(rough.mul(2), 0, 1);
  const left = clamp(float(2).sub(rough.mul(2)), 0, 1).toVar();
  return mix(matt(y, s), mix(clear, dull, k.mul(k)), left.mul(left.sqrt())) as V3;
}

/** For `scene.environmentNode`. */
export class SkyLight extends THREE.Node {
  static get type() {
    return 'SkyLight';
  }
  constructor(private readonly sun: THREE.Vector3) {
    super('vec3');
  }
  setup(builder: THREE.NodeBuilder) {
    // Three asks twice: for the shine, with the way it is mirrored, and for the light all round.
    const ask = (
      builder as unknown as {
        context: { getUV(n: unknown, b: unknown): V3; getTextureLevel(n: unknown): F };
      }
    ).context;
    const d = ask.getUV(this, builder).toVar();
    // The picture of the sky that these sums replace hung upside down and back to front, and the
    // look of the battle was judged with it: dark from above, light from below. So it stays.
    const y = d.y.negate().toVar();
    const s = dot(d, vec3(this.sun.x, -this.sun.y, -this.sun.z)).toVar();
    const rough = ask.getTextureLevel(this);
    const round = (rough as unknown as { isConstNode?: boolean }).isConstNode;
    return round ? matt(y, s) : sky(y, s, rough);
  }
}
