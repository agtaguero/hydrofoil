'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
for(const k of ['craft','trim','baseline','study'])require('../src/'+k+'.js');
const trace=process.argv.find(x=>x.startsWith('--traces='))?.slice(9);
if(trace)fs.mkdirSync(trace,{recursive:true});
const log={runtime:process.version,scope:'model tests only',physicalValidation:false};
function near(a,b,e=1e-10,label=''){assert.ok(Number.isFinite(a)&&Math.abs(a-b)<=e,label+' '+a+' vs '+b)}
function verify(r){
 let m=r.metrics,c=r.config;
 assert.equal(r.samples.length,120*c.duration+1);
 for(const k of ['C','Z','A','F'])assert.equal(r.counts[k],c[k]*c.duration);
 assert(!r.config.validated);
 assert(m.minDet>0&&m.minDiss>=-1e-9);
 assert(m.maxResidualZ<1e-8&&m.maxResidualR<1e-8);
 assert(m.maxSpeed<=c.vLimit+1e-9&&m.maxB<=c.stroke+1e-9&&m.maxAcc<=c.aLimit+1e-9);
 assert(m.maxAngle<=12+1e-9&&m.minAngle>=-1e-9&&m.maxDiff<=c.diffMax+1e-9&&m.maxSlew<=c.slew+1e-9);
 assert(r.samples.every((v,i)=>v.t===i/120&&Number.isFinite(v.roll+v.u+v.pitch+v.height+v.energy)));
}
const base={case:'R',H:480};
const sims=[
 ['nominal',{}],['off',{rail:false}],['highSpeed',{speed:2.8}],['highSpeedOff',{speed:2.8,rail:false}],
 ['largerCap',{cap:1.05}],['longerArm',{frontArm:.68}],['twoChanges',{cap:1.10,slope:5.4}],
 ['independent',{speed:2.8,allocation:'independent'}],['strongRoll',{speed:2.8,bias:2,initRoll:3}],
 ['rateLimit',{initRoll:14,C:120,F:120,Z:120,speed:2.8}],
 ['locked',{bias:0,mode:'free'}],['noThrust',{thrust0:0,bias:0}],
 ['smallStroke',{bias:4.5,stroke:.015,initRoll:6}],['pitch',{initPitch:5,bias:0}],
 ['reversed',{initRoll:-14,C:120,Z:120,A:240,speed:2.8}],['nearLimit',{bias:3,rail:false,speed:2.75}]];
log.cases={};
for(const [tag,o] of sims){
 const r=Study.run({...base,...o});verify(r);
 assert(r.metrics.maxWorkError<.02,tag+' >0.02J');
 if(trace&&['nominal','off','highSpeed','strongRoll'].includes(tag)){
  fs.writeFileSync(path.join(trace,tag+'_120Hz.csv'),Study.toCSV(r.samples));
 }
 log.cases[tag]={config:r.config,metrics:r.metrics,counts:r.counts};
}
assert.equal(log.cases.nominal.metrics.firstDry,null);
assert.equal(log.cases.highSpeed.metrics.occupancy,1);
assert.equal(log.cases.largerCap.metrics.firstDry,null);
assert.equal(log.cases.longerArm.metrics.occupancy,1);
near(log.cases.locked.metrics.maxWorkError,0);
near(log.cases.noThrust.metrics.meanU,0);
near(log.cases.smallStroke.metrics.maxB,.015,1e-6);
// Cross-check the tangent model in infinitesimal damped free roll. No foil force at first order.
const D=Craft.defaults, I=D.ix+D.railMass*D.railH**2;
const k=D.mass*D.g*D.waterY**2/D.draft-D.railMass*D.g*D.railH;
const gamma=(D.rollD+4*D.contactC*D.waterY**2)/(2*I),om=Math.sqrt(k/I-gamma**2);
const exact=t=>Math.exp(-gamma*t)*(Math.cos(om*t)+gamma/om*Math.sin(om*t));
log.linear=[];
for(const scheme of ['euler','midpoint','rk4']){
 for(const H of [120,240,480,960]){
  const scale=1e-9;
  const y=Craft.run({H,scheme,mode:'free',initRoll:scale,bias:0,duration:5});
  const e=Math.max(...y.samples.map(p=>Math.abs(p.roll/scale-exact(p.t))));
  const prev=log.linear.at(-1);
  log.linear.push({scheme,H,maxNormalisedError:e,order:H>120?Math.log2(prev.maxNormalisedError/e):null});
 }
}
assert(log.linear[3].order>.90&&log.linear[7].order>1.9);
assert(log.linear[8].maxNormalisedError<1e-4);
// Exact limiting case. In free mode disable foil polar/strut and longitudinal drag;
// all 4 buoyancy stations stay on the linear, fully damped branch for this amplitude.
log.exactPitch=[];
const gp=(D.pitchD+4*D.contactC*D.waterX**2)/(2*D.iy);
const op=Math.sqrt(D.mass*D.g*D.waterX**2/D.draft/D.iy-gp**2);
const pitchExact=t=>Math.exp(-gp*t)*(Math.cos(op*t)+gp/op*Math.sin(op*t));
for(const scheme of ['euler','midpoint','rk4']){
 for(const H of [120,240,480,960]){
  const z=Craft.run({H,scheme,mode:'free',initPitch:1,bias:0,duration:5,slope:0,k:0,cd0:0,strut:0,hullD:0});
  assert(z.samples.every(r=>r.height+D.waterX*Math.abs(r.pitch)*Math.PI/180<-.03));
  const e=Math.max(...z.samples.map(p=>Math.abs(p.pitch-pitchExact(p.t))));
  const prev=log.exactPitch.at(-1),ord=H>120?Math.log2(prev.maxAbsDeg/e):null;
  log.exactPitch.push({scheme,H,maxAbsDeg:e,order:ord});
  if(ord!==null)assert(Math.abs(ord-({euler:1,midpoint:2,rk4:4})[scheme])<.16,scheme+' observed order '+ord);
 }
}
// Mirror torque and initial roll reverse lateral channels. Opposite wings exchange their loads.
const mirror=sign=>Craft.run({initRoll:sign*2,bias:sign*.9,speed:2.8,H:480});
const l=mirror(1),r=mirror(-1);
let err=0;
for(let j=0;j<l.samples.length;j++){
 const a=l.samples[j],b=r.samples[j];
 err=Math.max(err,Math.abs(a.roll+b.roll),Math.abs(a.aftL-b.aftR),Math.abs(a.ballast+b.ballast),Math.abs(a.height-b.height),Math.abs(a.u-b.u));
}
log.maxMirrorDifference=err;assert(err<1e-8);
log.refinement={};
for(const [name,c] of [['nominal',{}],['flight',{speed:2.8}],['disturbed',{speed:2.8,bias:2,initRoll:3}],['midpoint',{scheme:'midpoint',speed:2.8}]]){
 const series=Study.refine({...base,...c});
 assert(series.passedLastTwo,name);log.refinement[name]=series;
}
log.methodComparison=Study.diff(Study.run({...base,speed:2.8,scheme:'midpoint'}),Study.run({...base,speed:2.8}));
assert(log.methodComparison.pass);
log.clocks=Study.clocks({...base,speed:2.8},960);
log.changeF=[10,20,30,60,120].map(F=>Craft.run({F,H:960,speed:2.8})).map(({config,metrics})=>({config,metrics}));
log.changeA=[120,240,480,960].map(A=>Craft.run({A,H:960,speed:2.8})).map(({config,metrics})=>({config,metrics}));
log.static=Trim.solve();
log.arms=Trim.solveArms({},{thrustZ:-.5,frontZ:-.6,rearZ:-.6,extraZ:0});
log.grid=Trim.scan({},{frontArm:[.56,.60,.64],moment:[-10,0,10],cap:[.91,.97,1.05]}).map(x=>[x.config.frontArm,x.config.moment,x.config.cap,x.frontCL,x.rearCL,x.ok]);
for(const o of [{H:250},{Z:17},{mass:2},{stroke:.155},{extra:1},{rail:'on'},{speed:NaN},{A:40},{wingMax:13},{diffMax:3.5},{aLimit:9},{F:0}])assert.throws(()=>Craft.run(o));
for(const o of [{case:'X'},{case:'F',mass:41.7},{case:'F',rad:4}])assert.throws(()=>Study.run(o));
log.result='PASS';
if(process.argv.includes('--json'))console.log(JSON.stringify(log,null,2));
else console.log('PASS research | 16 dynamic cases, mirrors, 12 tangent-roll + 12 exact-pitch checks, 4 refinements, asynchronous control/filter/actuator scans, explicit midpoint vs RK4, rejected invalid configs');
