// Quality switches, read once from the address so any of them can be compared on the Mac
// against the same live build (?bench with and without). Defaults are what ships.
//   ?surf=flat     plain colours instead of the procedural ground and building surfaces
//   ?ao=0          no ambient occlusion pass
//   ?shadow=N      shadow map size per cascade (default 2048)
//   ?scale=F       render scale before TAAU (high tier)
const params = new URLSearchParams(typeof location === 'undefined' ? '' : location.search);

export const QUALITY = {
  surfaces: params.get('surf') === 'flat' ? ('flat' as const) : ('full' as const),
  ao: params.get('ao') !== '0',
  shadowSize: Number(params.get('shadow') ?? 0) || 0,
};
