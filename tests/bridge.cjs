'use strict';
const assert=require('node:assert/strict'),vm=require('node:vm'),extract=require('../tools/extract.cjs'),{performance}=require('node:perf_hooks');
const v1=extract.classic(),v2=extract.scripts('research');
const box=vm.createContext({});
for(const n of ['dynamics.js','experiments.js'])vm.runInContext(v1[n],box);
const {Hydro,Trials}=box;
for(const n of ['baseline.js','craft.js','study.js','accuracy.js','bridge.js','batch.js'])vm.runInThisContext(v2[n],{filename:n});
const log={runtime:process.version,verifiedOnBoat:false,defaultClock:120,matched:[],rejected:0,frames:0,unitErrors:{},eventSnaps:[],cases:[]};
function near(k,x,y,eps=1e-9){
 const e=Math.abs(x-y);assert(Number.isFinite(e)&&e<=eps,k+' '+x+' ≠ '+y);log.unitErrors[k]=Math.max(e,log.unitErrors[k]||0)
}
const def=Hydro.defaults,toDeg=180/Math.PI;
for(const k of Object.keys(def)){
 let p={...def};delete p[k];
 assert(!FoilBridge.offer(p).ok);log.rejected++;
}
for(const o of [null,{control:'manual'},{control:'lqr'},{rudder:1e-6},{offset:-.0351},{offset:Infinity},{throttle:1.1},{throttle:NaN},{throttle:-.01},{heading:36},{mass:41.7},{extra:true},{wave:.0120001},{kp:1.501},{cd0:.0161}]){
 assert(!FoilBridge.offer(o&&{...def,...o}).ok);log.rejected++;
}
for(const control of ['foil','pid'])for(const [offset,throttle] of [[0,.72],[.001,.7],[.008,.72],[-.002,.76],[.035,0],[-.035,1]]){
 const p={...def,control,offset,throttle},offer=FoilBridge.offer(p);assert(offer.ok);
 const config=offer.config;
 const trial=Trials.compare(p).find(x=>x.control===control);
 const a=Hydro.initial(p);let j=0;
 const out=Study.run(config,b=>{
  Hydro.step(a,p,1/120);j++;
  near('time_s',b.t,a.t,1e-11);
  for(const [key,x] of Object.entries({roll:a.phi*toDeg,rate:a.rollRate*toDeg,pitch:a.theta*toDeg,u:a.u,height:a.height,
   diff:a.diff,front:a.incidence,rear:a.aftIncidence,ballast:a.ballast,liftStart:a.lift,buoyStart:a.buoyancy})){
    near(key,b[key],x);
   }
 });
 assert.equal(j,2400);assert.equal(out.samples.length,2401);
 assert.equal(out.metrics.first,trial.takeoff);assert.equal(out.metrics.invalid,trial.limitExceeded);
 near('peak_deg',out.metrics.peak,trial.peak);
 for(let i=0;i<201;i++){
  const r=out.samples[12*i],t=trial.samples[i];near('10Hz_time_s',r.t,t.t);near('10Hz_roll_deg',r.roll,t.roll);
  near('10Hz_speed_mps',r.u,t.speed);near('10Hz_height_m',r.height,t.height);
 }
 assert.throws(()=>FoilBridge.frame(config,out.samples[0]));assert.equal(FoilBridge.eventAt(out,'firstDry'),null);
 log.matched.push({config,steps:j,first:trial.takeoff,peak:trial.peak,invalid:trial.limitExceeded});
}
const groups=[{}, {speed:2.64},{bias:5,rail:false,diffMax:0,speed:3}, {speed:2.8},{speed:2.8,initRoll:3,bias:2},{H:960,speed:2.8,initPitch:4,C:120,Z:10,F:30,A:240},
 {frontArm:.62325,rearArm:.4165,controlFrontArm:.6,controlRearArm:.45},{rail:false,bias:4,speed:2.8,initRoll:-6},
 {H:120,bias:5,speed:3.2,allocation:'independent',rail:false},{H:480,speed:2.8,bias:0,initRoll:19.9}];
let test,peakLag=0,over=0;
for(const opts of groups){
 const p={case:'R',...opts},sim=Study.run(p),c=sim.config,rows=sim.samples;
 test=sim;const before=JSON.stringify(sim);
 for(const key of ['A','C','Z','F'])assert.equal(sim.counts[key],c[key]*c.duration);
 assert.equal(rows.length,1+c.duration*120);
 for(const [i,r] of rows.entries()){
  const f=FoilBridge.frame(c,r),s=f.s;
  near('t_display',s.t,i/120);near('keel_m',s.y,r.height);near('forward_m',s.z,r.travel);
  assert(s.x===0&&s.psi===0&&Object.isFrozen(f.s)&&Object.isFrozen(f.sample)&&Object.isFrozen(f.c));
  near('roll_deg',s.phi*toDeg,r.roll);near('pitch_deg',s.theta*toDeg,r.pitch);
  near('front_deg',s.incidence,r.front);near('aftL_deg',s.aftIncidence-s.diff/2,r.aftL);near('aftR_deg',s.aftIncidence+s.diff/2,r.aftR);
  near('slider_mm',s.ballast*1000,r.ballast*1000);near('minGap_m',s.y-c.waterX*Math.abs(s.theta)-c.waterY*Math.abs(s.phi),r.minGap);
  assert.equal(r.dry,r.minGap>0);
  if(!r.valid){assert(!r.flight);over++}
  log.frames++;
 }
 const events={};
 for(const k of ['firstDry','recontact','first','tpeak','over']){
  const e=FoilBridge.eventAt(sim,k);events[k]=e;
  if(e){assert(e.lag>=-1e-10&&e.lag<1/120);peakLag=Math.max(peakLag,e.lag);
   assert(e.index===0||rows[e.index-1].t<e.tNative);assert.equal(e.tNative,sim.metrics[k])}
 }
 assert.equal(before,JSON.stringify(sim));log.eventSnaps.push({opts,events});
 log.cases.push({opts,metric:Study.type(sim.metrics),counts:sim.counts,flight:sim.metrics.occupancy});
}
for(const change of [{diff:1},{u:NaN},{pitch:undefined},{t:.001},{t:-1},{ballast:.16},{front:12.1},{dry:true},{flight:true}]){
 assert.throws(()=>FoilBridge.frame(test.config,{...test.samples[0],...change}));
}
for(const H of [120,240,480,960,1920,3840,7680,15360]){
 const r={config:{case:'R',H,duration:1},metrics:{},samples:Array.from({length:121},(_,i)=>({t:i/120}))};
 for(let k=0;k<=H;k++){
  r.metrics.recontact=k/H;
  const ev=FoilBridge.eventAt(r,'recontact');
  assert.equal(ev.index,Math.ceil(k/(H/120)));assert(ev.lag>=0&&ev.lag<1/120);
 }
}
assert(over>0);assert(log.eventSnaps.some(s=>s.events.recontact));
log.maxObservedLag_s=peakLag;log.invalidSamples=over;
const costs=[];
for(let k=0;k<16;k++){
 const t=performance.now();
 for(const r of test.samples)FoilBridge.frame(test.config,r);
 costs.push((performance.now()-t)*1000/test.samples.length);
}
log.adapter_us_per_sample=costs.slice(1).sort((a,b)=>a-b)[7];log.result='PASS';
if(process.argv.includes('--json'))console.log(JSON.stringify(log,null,2));
else console.log('PASS bridge | '+log.matched.length+' runs × 2400 steps; '+log.rejected+' rejected configurations; '+log.frames+' pose checks; '+over+' invalid rows; max observed event lag '+peakLag+' s');
