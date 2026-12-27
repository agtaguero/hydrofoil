'use strict';
const assert=require('node:assert/strict');
for(const k of ['craft','trim','study'])require('../src/'+k+'.js');
const log={runtime:process.version,validated:false,clocks:[],arms:[],grid:[]};
function compare(options,lo=960){
 const runs=[lo,lo*2].map(H=>Study.run({case:'R',...options,H}));
 for(const {counts,metrics:m,config:c} of runs){
  for(const k of ['C','Z','F','A']) assert.equal(counts[k],c.duration*c[k]);
  assert(!m.invalid); assert(m.minDet>0);
  assert(m.maxWorkError<.02);
 }
 const d=Study.diff(...runs); assert(d.pass,JSON.stringify(d));
 return {runs:runs.map(({config,metrics,counts})=>({config,metrics,counts})),difference:d};
}
for(const [C,Z,F,A] of [[10,10,10,120],[120,10,10,120],[10,120,10,120],[120,120,10,120],[10,10,120,120],[10,10,10,960]]){
 log.clocks.push(compare({C,Z,F,A,speed:2.8}));
}
const arms=f=>[.60+.093*f,.45-.134*f].map(x=>+x.toFixed(7));
for(const phys of [0,.25])for(const control of [0,.25]){
 const [frontArm,rearArm]=arms(phys),[controlFrontArm,controlRearArm]=arms(control);
 const s=compare({frontArm,rearArm,controlFrontArm,controlRearArm},480);
 for(const {metrics:m} of s.runs){
   assert.equal(m.firstDry===null,phys===0);assert.equal(m.occupancy,+(phys!==0));
 }
 log.arms.push({phys,control,...s});
}
for(const f of [0,.05,.10,.11,.12,.13,.14,.15,.16,.17,.18,.19,.20,.25,.30]){
 const [frontArm,rearArm]=arms(f);
 const trim=Trim.solve({frontArm,rearArm});
 const r=Study.run({case:'R',frontArm,rearArm});
 log.grid.push({f,trim,config:r.config,metrics:r.metrics});
}
for(const v of [-.01,0,Infinity,'bad'])assert.throws(()=>Craft.run({controlRearArm:v}));
log.result='PASS';
if(process.argv.includes('--json'))console.log(JSON.stringify(log,null,2));
else console.log('PASS factors | six clock settings at two H, independent force location vs controller 2×2, 15 exploratory trim points');
