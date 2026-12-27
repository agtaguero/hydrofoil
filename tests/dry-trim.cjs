// Run with node tests/dry-trim.cjs. No DOM or data files. Synthetic and numerical checks only.
'use strict';
const assert=require('node:assert/strict');
require('../research/src/craft.js');
require('../research/src/trim.js');
require('../src/dry-trim.js');
const d=Craft.defaults,{solve}=DryTrim;
const near=(v,w,t=1e-9)=>assert(Number.isFinite(v)&&Number.isFinite(w)&&Math.abs(v-w)<=t,
  'expected '+w+' +/- '+t+', got '+v);
const nom=solve(d),touch=solve({...d,speed:2.64}),fast=solve({...d,speed:2.8});
assert(!nom.ok&&nom.extrapolated&&!nom.frontOK&&nom.rearOK&&nom.thrustOK&&nom.totalOK);
assert.equal(nom.status,'lift-distribution');assert.equal(nom.rootCount,0);assert.equal(nom.candidateCount,1);
near(nom.weight,409.077);near(nom.q,3380);
near(nom.frontLift,177.26040555537418);near(nom.frontMax,170.1396684);
near(nom.frontMargin,-7.120737155374144);near(nom.minMoment,7.439337759615404);
near(nom.frontCL,1.0105967350569547);near(nom.frontAngle,11.81692402213554);
assert(nom.frontCapMargin<0&&nom.frontAngleMargin>0);
near(nom.strutDrag,4.206222222222222);near(nom.thrust,29.85175833142865);
near(nom.thrustMax,76.8);near(nom.thrustMargin,46.94824166857135);near(nom.power,77.61457166171449);
near(touch.frontMargin,-1.8177961655242143);assert(!touch.ok);
near(fast.frontMargin,20.178690348316252);assert(fast.ok&&!fast.extrapolated);
assert.deepEqual(solve({...d,matched:true,cgX:.025,controlFrontArm:.46,controlRearArm:.49,bias:2}),nom);
near(solve({...d,cg:.22}).frontMargin,nom.frontMargin);
const checkProbe=(c,frontLift,rearLift,expectedMoment,thrust=null)=>{
 const q=.5*c.rho*c.speed**2,s=Math.min(1,(c.depth-c.clearance)/c.fadeDepth);
 const F=q*c.frontArea*s*s*(3-2*s),R=q*c.rearArea*s*s*(3-2*s);
 const strut=q*c.strut*(c.depth-c.clearance)/c.depth;
 const f=frontLift/F,r=rearLift/R;
 const pod=thrust??(strut+c.cd0*(F+R)+c.k*(F*f*f+R*r*r)),toAngle=180/(Math.PI*c.slope);
 const state=Craft.probe(c,{u:c.speed,z:c.clearance},{angles:[f*toAngle,r*toAngle,r*toAngle],thrust:pod});
 near(state.B,0);near(state.wing,c.mass*c.g);near(state.strut,strut);near(state.pod,pod);
 near(state.dx[4],0);near(state.dx[5],0);near(state.dx[7],expectedMoment/c.iy);
 near(state.Ppod,state.diss);
 return state;
};
// At the largest allowed front lift, set rear lift to W-Lf and use only the thrust
// required by *those* loads. Net vertical and horizontal forces vanish but pitch does not.
const held=checkProbe(d,nom.frontMax,nom.weight-nom.frontMax,-nom.minMoment);
near(held.T,-7.439337759615404);assert(held.dx[6]>0);
const linear=solve({...d,podAbove:0,strut:0});
near(linear.frontLift,nom.weight*3/7);near(linear.minMoment,5.43799818);
near(solve({...d,k:0,cd0:0,strut:0}).frontLift,nom.weight*3/7);
// Within-range one-at-a-time and crossed perturbations, all at u=2.60 m/s.
for(const [change,margin,lower] of [
 [{frontArm:.62325},-3.261335679778796,3.4835904693154216],
 [{rearArm:.4165},.5586094835607014,-.5650628489845756],
 [{frontArm:.62325,rearArm:.4165},4.3681169767664585,-4.520810139284571],
 [{frontArm:.615,rearArm:.435},-1.247089089581607,1.303182759615416],
 [{cap:1.05},2.746241071103725,-2.868021621141871],
 [{cap:1.05,slope:4.41},-15.254423591544082,15.941954008486038],
 [{cap:1.05,slope:5.39},6.911400444625855,-7.2167209599781295]]){
 const x=solve({...d,...change});
 near(x.frontMargin,margin);near(x.minMoment,lower);
}
const insufficient=solve({...d,cap:1.05,cutoff:4,thrust0:80});
assert.equal(insufficient.status,'insufficient-thrust');
near(insufficient.thrustMargin,-1.8517583314286483);near(insufficient.minMoment,59.93910986915341);
let uLo=2.64,uHi=2.80;
for(let k=0;k<45;k++){
 const mid=(uLo+uHi)/2;
 if(solve({...d,speed:mid}).frontMargin<0)uLo=mid;else uHi=mid;
}
near(uHi,2.653577284789476,1e-11);
const highCap=solve({...d,cap:1.1});
assert(highCap.ok&&highCap.angleCL===highCap.clMax);
const shortAngle=solve({...d,cap:1.2,wingMax:10});
assert(!shortAngle.ok&&shortAngle.frontCapMargin>0&&shortAngle.frontAngleMargin<0);
assert(solve({...d,cap:nom.frontCL}).ok);
assert(!solve({...d,cap:nom.frontCL-1e-7}).ok);
const lim=fast.thrust/(1-2.8/d.cutoff);
assert(solve({...d,speed:2.8,thrust0:lim}).ok);
assert.equal(solve({...d,speed:2.8,thrust0:lim-1e-7}).status,'insufficient-thrust');
const low=solve({...d,speed:1});assert.equal(low.status,'no-total-lift');
assert.equal(low.minMoment,null);assert.equal(low.leastThrust,null);
const atCutoff=solve({...d,speed:d.cutoff});
assert.equal(atCutoff.thrustMax,0);assert(!atCutoff.ok);assert.equal(atCutoff.minMoment,null);
const half=solve({...d,clearance:d.depth-d.fadeDepth/2});
near(half.fade,.5);near(half.frontMax,.5*nom.frontMax);
const toy={...d,rho:2,speed:1,frontArea:1,rearArea:1,frontArm:.235,rearArm:.065,podAbove:.25,
 g:1,mass:1,slope:5,k:1,cd0:0,strut:0,cap:1,railMass:0};
const twice=solve(toy);assert.equal(twice.status,'multiple');assert.equal(twice.rootCount,2);
near(twice.frontLift,.7);near(twice.minMoment,-.005);near(twice.maxMoment,.315);
const clip=solve({...toy,thrust0:.65/.8});assert.equal(clip.rootCount,1);near(clip.frontLift,.7);
const tangent=solve({...toy,frontArm:.23,rearArm:.07});
assert.equal(tangent.rootCount,1);near(tangent.frontLift,.8);near(tangent.minMoment,0);
const none=solve({...toy,frontArm:.225,rearArm:.075});
assert.equal(none.status,'no-nonnegative-root');assert.equal(none.frontLift,null);near(none.minMoment,.005);
assert.equal(solve({...toy,frontArm:.5,rearArm:.5,podAbove:0,cap:.5}).rootCount,1);
for(const op of [{speed:0},{speed:1e308},{speed:1e-300},{rho:Infinity},{slope:0},{cg:NaN},{k:-.01},
  {cap:'1.2'},{wingMax:13},{wingMin:-1},{clearance:0},{clearance:.45},{fadeDepth:0},{strut:-1},
  {frontArm:0},{rearArea:-.2},{cd0:-1},{thrust0:301},{cutoff:0}])assert.throws(()=>solve({...d,...op}));
for(const v of [null,{},[],true])assert.throws(()=>solve(v));
// Existing bounded solver uses a different interval and refuses extrapolated roots.
// Compare feasible count with thickness reduction, angle limit and strut drag added.
let seed=23001,feasible=0,unmatched=0,total=0,worstForce=0,worstTorque=0,worstLift=0;
const rand=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
for(let i=0;i<1000;i++){
 const c={...d,speed:1.5+2.6*rand(),frontArm:.50+.2*rand(),rearArm:.35+.2*rand(),cd0:.005+.03*rand(),
  k:.02+.07*rand(),cap:.78+.42*rand(),slope:4+2*rand(),clearance:.05+.32*rand(),cg:.08+.13*rand(),
  strut:.002*rand(),thrust0:30+220*rand(),podAbove:.1+.08*rand()};
 const t=solve(c),h=-c.cg-c.depth;
 const v=Math.min((c.depth-c.clearance)/c.fadeDepth,1),s=v**2*(3-2*v);
 const o=Trim.solveArms({u:c.speed,frontArm:c.frontArm,rearArm:c.rearArm,frontArea:c.frontArea*s,
  rearArea:c.rearArea*s,cap:Math.min(c.cap,c.slope*Math.PI/15),cd0:c.cd0,k:c.k,
  extraDrag:c.rho*c.speed**2*c.strut*(1-c.clearance/c.depth)/2,thrustLimit:c.thrust0*(1-c.speed/c.cutoff)},
  {frontZ:h,rearZ:h,thrustZ:h+c.podAbove,extraZ:h+c.depth/2});
 const roots=o.roots.filter(x=>x.thrustOK);
 if(t.rootCount!==roots.length)unmatched++;
 assert.equal(t.rootCount,roots.length);total++;
 if(!t.ok)continue;
 feasible++;
 const p=checkProbe(c,t.frontLift,t.rearLift,0,t.thrust);
 worstForce=Math.max(worstForce,Math.abs(p.dx[4]*c.mass),Math.abs(p.wing-c.mass*c.g));
 worstTorque=Math.max(worstTorque,Math.abs(p.T));
 worstLift=Math.max(worstLift,Math.abs(t.frontLift-roots[0].frontLift));
 near(t.frontLift,roots[0].frontLift);near(t.thrust,roots[0].thrust);
 assert(t.minMoment<=1e-9&&t.maxMoment>=-1e-9);
}
assert(feasible>10&&feasible<990);
console.log('PASS dry trim | reference, limits, degeneracy, two roots, thrust, immersion, 1000 seeded cross-checks');
console.log(JSON.stringify({total,feasible,unmatched,worstForce_N:worstForce,worstTorque_Nm:worstTorque,
 worstLift_N:worstLift,nominalCappedMoment_Nm:held.T,nominalCappedThrust_N:held.pod}));
