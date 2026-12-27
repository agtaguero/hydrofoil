// Numerical regression of the R scenario transformation. No observed vessel data.
'use strict';
const assert=require('node:assert/strict'),vm=require('node:vm');
const F=require('../tools/load-study.cjs');
const variant=require('../tools/variant.cjs')();
const {abs,max,min,PI}=Math,rad=PI/180;
const bounds={};
function near(name,x,y,tol){
 const error=abs(x-y);
 assert(Number.isFinite(error)&&error<=tol,name+': '+x+' versus '+y);
 bounds[name]=max(bounds[name]??0,error);
}
const rows=F.design();
assert.equal(rows.length,109);
assert.equal(new Set(rows.map(r=>r.id)).size,109);
assert.equal(new Set(rows.map(r=>JSON.stringify(r.p))).size,109);
for(const {p} of rows){
 const trim=[];
 for(const mode of ['fixed','matched']){
  const c=F.config(p,mode,480);
  assert.equal(c.matched,mode==='matched');
  near('forwardCP_m',c.frontArm+c.cgX,.60+p.xf/1000,2e-15);
  near('aftCP_m',-c.rearArm+c.cgX,-.45+p.xr/1000,2e-15);
  near('cgX_m',c.cgX,p.xg/1000,2e-15);
  near('cgZ_m',c.cg,.15+p.zg/1000,2e-15);
  near('railHeight_m',c.cg+c.railH,.195,2e-15);
  const r=ScenarioCraft.probe(c);
  const theta=-c.draft*c.cgX/c.waterX**2;
  near('staticPitch_rad',c.initPitch*rad,theta,2e-15);
  near('staticSupport_N',r.B,c.mass*c.g,1e-10);
  near('staticPitchMoment_Nm',r.T,0,1e-10);
  near('staticGap_m',r.clear,-c.draft-c.waterX*abs(theta),2e-15);
  // The persistent roll bias is not cancelled by the pitch/heave equilibrium.
  near('bias_Nm',r.R,.35,1e-12);
  trim.push(DryTrim.solve(c));

  // Synthetic state near the immersion transition, where a CP/geometry mix-up
  // would affect the force. Compare in original station coordinates.
  const z0=.375,w0=.08,pitch=.032,roll=.035,P=.033,Q=.16,U=2.6;
  const z=z0+c.cgX*pitch,w=w0+c.cgX*Q;
  const v=ScenarioCraft.probe(c,{z,roll,pitch,u:U,w,p:P,q:Q},{angles:[6,7,8],thrust:20});
  near('movingGap_m',v.clear,z0-.425*abs(pitch)-.14*abs(roll),2e-15);
  for(const [i,f] of v.each.entries()){
   const front=i<2,X=front ? .60 : -.45,b=i%2 ? .30 : -.30;
   const Xcp=X+(front?p.xf:p.xr)/1000;
   const angle=[6,6,7,8][i]*rad;
   const V=w0+Xcp*Q-b*P,localU=U+(.45+c.cg)*Q;
   const immersion=.45-z0-X*pitch+b*roll,ratio=min(1,max(0,immersion/.16));
   assert(ratio>0&&ratio<1);
   const fade=ratio**2*(3-2*ratio);
   const cl=max(-.85,min(c.cap,c.slope*(angle+pitch-Math.atan2(V,localU))));
   const cd=c.cd0+c.k*cl**2;
   const area=front ? .279*.093 : .536*.134;
   const scale=.5*c.rho*area*fade*Math.hypot(localU,V);
   near('immersion_m',f.immersion,immersion,2e-15);
   near('CP_arm_m',f.X,Xcp-c.cgX,2e-15);
   near('wingFx_N',f.fx,-scale*(cl*V+cd*localU),1e-11);
   near('wingFz_N',f.fz,scale*(cl*localU-cd*V),1e-11);
  }
 }
 // Command-model knowledge must not leak into physical steady trim.
 assert.deepEqual(trim[0],trim[1]);
}
for(const dz of [-30,30]){
 const a=DryTrim.solve(F.config(F.nominal,'fixed',480));
 const b=DryTrim.solve(F.config({...F.nominal,zg:dz},'matched',480));
 for(const k of ['frontLift','rearLift','thrust','frontMargin'])near('trimHeightShift_N',a[k],b[k],1e-11);
}
const expected=Craft.run();
for(const mode of ['fixed','matched']){
 const r=F.simulate(F.nominal,mode,480);
 assert.deepEqual(r.metrics,expected.metrics);
 assert.deepEqual(r.counts,expected.counts);
 assert.equal(r.samples.length,4801);
 for(const [i,row] of r.samples.entries()){
  const {heightAtG,wAtG,...common}=row;
  assert.deepEqual(common,expected.samples[i]);
  assert.equal(heightAtG,common.height);
  assert.equal(wAtG,common.w);
 }
}

// Observe the real controller's four flow-angle arguments per vertical update
// in an unmodified in-memory copy. At low speed its estimate uses U=0.7 m/s.
// The continuous force evaluator uses the local speed without that clamp.
// Count all clamped arguments and reconstruct the filtered sensor values
// independently from the public rows, without reading private controller state.
let flowSamples=0;
for(const mode of ['fixed','matched'])for(const sign of [-1,1]){
 const p={...F.nominal,xg:15*sign,zg:30,xf:23.25,xr:-33.5};
 const c={...F.config(p,mode,480),duration:5};
 const args=[],math=Object.create(Math);
 math.atan2=(v,u)=>{if(u===.7)args.push(v);return Math.atan2(v,u)};
 const ctx={Math:math};
 vm.runInNewContext(variant,ctx,{filename:'geometry22-observer.js'});
 const s=ctx.ScenarioCraft.run(c);
 assert.equal(s.counts.Z,50);
 for(const row of s.samples){
  near('reportedZ_m',row.height,row.heightAtG-c.cgX*row.pitch*rad,2e-15);
  near('reportedW_mps',row.w,row.wAtG-c.cgX*row.pitchRate*rad,2e-15);
 }
 const gain=1-Math.exp(-1/(c.F*c.filterTau));
 let w=0,q=0,u=0,index=0,detectable=0;
 for(let j=0;j<s.counts.Z;j++){
  const v=s.samples[12*j];
  w+=gain*(v.w-w);q+=gain*(v.pitchRate*rad-q);u+=gain*(v.u-u);
  if(u>.7)continue;
  // X below is relative to the keel sensor, not the shifted CG. This
  // expression is independent of how the program reconstructs w at G.
  const fore=.60+(mode==='matched'?p.xf/1000:0);
  const aft=-.45+(mode==='matched'?p.xr/1000:0);
  for(const X of [fore,aft,fore,aft]){
   near('controllerFlow_mps',args[index++],w+X*q,2e-14);
   flowSamples++;
  }
  detectable=max(detectable,abs(c.cgX*q));
 }
 assert(index>=120);
 assert.equal(index,args.length);
 assert(detectable>1e-5,'test must exercise a measurable CG velocity correction');
}
console.log('PASS R geometry | 109 designs x 2 strategies, static and moving probes, identical physical trim, nominal 4801 rows x 2, '+flowSamples+' control flow arguments. Model checks only.');
console.log(JSON.stringify({maxAbsDifference:bounds}));
