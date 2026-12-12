import console from 'node:console';
// Headless model checks use the same source as the downloadable edition.
// Replace only the draw calls so Node can run without a graphics context.
import { readFileSync } from 'node:fs';
import { URL } from 'node:url';
import { runInNewContext } from 'node:vm';
import assert from 'node:assert/strict';
const source = readFileSync(new URL('vesper.js', import.meta.url), 'utf8');
const part = (from, to) => {
  const a = source.indexOf(from),
    b = source.indexOf(to);
  assert(a >= 0 && b > a);
  return source.slice(a, b);
};
const model =
  part('const { sin', 'function program') +
  `
let current=0,next=0,quiet=false
function group(){return current=next++}
function move(index,matrix){if(!Number.isFinite(matrix[13]))throw Error('Bad transform '+index)}
function box(){}function cyl(){}function leaf(){}function label(){return 10}
` +
  part('// 2. Architecture', '// 4. Input');
const outcome = runInNewContext(
  model +
    `
city();pool();reset()
assert(next<=2048)
assert.equal(sections.length,65)
assert.equal(walkers.length,62)
const bays=buildings[0].bays
fracture(bays[1][1]);fracture(bays[3][1])
for(let i=0;i<240;i++)physics(1/60)
assert(bays[2][1].broken)
assert(!bays[4][1].broken)
assert(bays[2][2].y<bays[2][2].rest)
reset()
assert(!sections.some(s=>s.broken||s.y!==s.rest))
assert(!rubble.length)
points[0].owner=0;points[0].count=[1,0]
tramZ=-13;time=23.5;tramRun();assert.equal(points.red,0)
contact=true;tramZ=-13;tramRun();tramRun();assert.equal(points.red,5)
const scores=[]
for(let plan=0;plan<3;plan++){
 let wins=0
 for(let k=0;k<10;k++){
 seed=k;mode='mission';reset()
 if(plan===1){units[0].goal=1;units[1].goal=2}
 if(plan===2)for(let j=0;j<3;j++)units[j].goal=1
 for(let i=0;i<10810&&!result;i++){
 if(plan===1&&i%300===0){selected=i/300%3;pulse()}
 time+=1/60;duel(1/60)
 if(!contact)assert.equal(points.red+points.blue,0)
 }
 assert(result&&contact)
 if(result==='Square secured')wins++
 }
 scores.push(wins)
}
assert(scores[1]>scores[0]);assert.equal(scores[2],0)
reset();mode='mission'
for(let frame=0;frame<1800;frame++)animate(1/60)
assert(contact&&evac>0&&evac<=32)
scores
`,
  { assert },
);
console.log('Red wins out of ten for idle, two stops with rally, single stop', outcome);
