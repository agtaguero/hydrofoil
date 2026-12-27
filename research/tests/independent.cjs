/*
 * Independent checks of the *declared constrained model*, not trial validation.
 * No private helper from craft.js is imported. Uses the public probe and run APIs.
 * node tests/independent.cjs
 */
'use strict';
const assert=require('node:assert/strict');
require('../src/craft.js');
const {probe,run,defaults}=globalThis.Craft;
const deg=180/Math.PI;
const {abs,sin,cos,atan2,max,min,hypot}=Math;
const clamp=(x,l,h)=>min(h,max(l,x));
const stats={};
function close(id,a,b,tol=1e-9){
  const err=abs(a-b);
  assert.ok(Number.isFinite(err)&&err<=tol,id+' / '+a+' vs '+b+' / tol '+tol);
  stats[id]=max(stats[id]||0,err);
}
// Five-point stencils. Arguments of map are continuous, unwrapped coordinates.
function derivative(map,h=1e-4){
  const lo=map(-2*h),l=map(-h),r=map(h),hi=map(2*h);
  return l.map((_,j)=>(8*(r[j]-l[j])-(hi[j]-lo[j]))/(12*h));
}
function acceleration(map,h=4e-4){
  const lo=map(-2*h),l=map(-h),m=map(0),r=map(h),hi=map(2*h);
  return m.map((v,j)=>(16*((l[j]-v)+(r[j]-v))-((hi[j]-v)+(lo[j]-v)))/(12*h*h));
}
function dot(a,b){return a.reduce((s,v,i)=>s+v*b[i],0)}
function weight(x){return x<=0?0:x>=1?1:x*x*(3-2*x)}
let seed=48183;
function uniform(l,h){
  seed=(Math.imul(1664525,seed)+1013904223)>>>0;
  return l+(h-l)*(seed/4294967296);
}
function checkState(c,s,a){
  const output=probe(c,s,a),dx=output.dx;
  const q=[s.X,s.z,s.roll,s.pitch,a.b];
  const v=[s.u,s.w,s.p,s.q,a.v],acc=[...dx.slice(4,8),a.a];
  const position=t=>q.map((x,j)=>x+t*v[j]+.5*t*t*acc[j]);
  const velocity=t=>v.map((x,j)=>x+t*acc[j]);
  // Body stations have affine vertical coordinates. The carriage has a
  // circular roll path relative to the hull, with prescribed transverse slide.
  const body=(X,b,H)=>g=>[g[0]+X-H*g[3],g[1]+c.cg+H+X*g[3]-b*g[2]];
  const slider=([,z,r,,b])=>[b*cos(r)+c.railH*sin(r),z+c.railH*cos(r)-b*sin(r)];
  const speed=map=>derivative(t=>map(position(t)));
  const grad=(map,j)=>derivative(d=>map(q.map((x,i)=>i===j?x+d:x)));
  const general=[0,0,c.bias-c.rollD*s.p,-c.pitchD*s.q,output.railForce];
  function apply(map,force){
    for(let j=0;j<5;j++)general[j]+=dot(grad(map,j),force);
  }
  const H=-c.cg-c.depth;
  const foils=[[c.frontArm,-1,c.frontArea,0],[c.frontArm,1,c.frontArea,0],
               [-c.rearArm,-1,c.rearArea,1],[-c.rearArm,1,c.rearArea,2]];
  const dragPoints=[body(0,0,-c.cg),body(0,0,H+c.podAbove)];
  let hullV=0,hydrostatic=0,clips=0,reversed=0,peakAlpha=0;
  let diss=c.rollD*s.p*s.p+c.pitchD*s.q*s.q;
  for(const X of [-c.waterX,c.waterX])for(const b of [-c.waterY,c.waterY]){
    const patch=body(X,b,-c.cg),depth=max(0,-patch(q)[1]),w=speed(patch)[1];
    const B=(c.mass*c.g/4)*(depth/c.draft);
    const force=max(0,B-c.contactC*w*weight(depth/.03));
    apply(patch,[0,force]);
    hullV+=depth*B/2;
    hydrostatic+=B;
    diss+=w*(B-force);
  }
  const U=speed(dragPoints[0])[0],V=speed(dragPoints[1])[0];
  const Dh=c.hullD*min(1.5,hydrostatic/(c.mass*c.g))*abs(U)*U;
  const pod=clamp(a.thrust,0,c.thrust0*clamp(1-V/c.cutoff,0,1));
  apply(dragPoints[0],[-Dh,0]); apply(dragPoints[1],[pod,0]);
  diss+=Dh*U;
  for(let i=0;i<4;i++){
    const [X,side,S,j]=foils[i],b=c.halfTrack*side;
    const map=body(X,b,H),depth=-map(q)[1],vel=speed(map);
    const length=hypot(...vel),gamma=atan2(vel[1],vel[0]);
    const attack=a.angles[j]/deg+s.pitch-gamma;
    const cl=clamp(c.slope*attack,-.85,c.cap),cd=c.cd0+c.k*cl*cl;
    const ref=.5*c.rho*(S/2)*length*length*weight(depth/c.fadeDepth);
    const L=ref*cl,D=ref*cd;
    const load=[-L*sin(gamma)-D*cos(gamma),L*cos(gamma)-D*sin(gamma)];
    const f=output.each[i];
    close('wing_force_N',f.fx,load[0],2e-7);
    close('wing_force_N',f.fz,load[1],2e-7);
    close('foil_power_W',dot([f.fx,f.fz],vel),-D*length,2e-7);
    if(depth>0&&length>1e-10){
      if(cl!==c.slope*attack)clips++;
      if(vel[0]<0)reversed++;
      if(length>1)peakAlpha=max(peakAlpha,abs(attack)*deg);
    }
    apply(map,load);
    const strut=body(X,b,-c.cg-c.depth/2),us=speed(strut)[0];
    const Ds=.5*c.rho*(c.strut/4)*clamp(depth/c.depth,0,1)*us*abs(us);
    apply(strut,[-Ds,0]);
    diss+=D*length+Ds*us;
  }
  assert.equal(output.capCount,clips);
  assert.equal(output.reverseCount,reversed);
  close('incidence_deg',output.maxAlpha,peakAlpha,2e-7);
  // Project inertial force + gravity of the slider onto generalized displacement.
  // This avoids implementing or inverting the solver's 2×2 mass matrix.
  const aRail=acceleration(t=>slider(position(t)));
  const m=c.railMass,heaveMass=c.mass*(1+c.added)-m;
  const railLoad=[m*aRail[0],m*(aRail[1]+c.g)];
  const base=[c.mass*acc[0],heaveMass*acc[1]+(c.mass-m)*c.g,
              c.ix*acc[2],c.iy*acc[3],0];
  for(let j=0;j<5;j++){
    const need=base[j]+dot(grad(slider,j),railLoad);
    close(['surge_N','heave_N','roll_Nm','pitch_Nm','rail_N'][j],general[j],need,3e-6);
  }
  const railVel=speed(slider);
  const E=.5*(c.mass*s.u**2+heaveMass*s.w**2+c.ix*s.p**2+c.iy*s.q**2+
              m*dot(railVel,railVel))+c.g*((c.mass-m)*s.z+m*slider(q)[1])+hullV;
  close('mechanical_J',output.energy,E,2e-7);
  close('passive_W',output.diss,diss,3e-7);
  assert(output.diss>=-1e-10);
  const dE=derivative(t=>{
    const [X,z,roll,pitch,b]=position(t),[u,w,p,q,v]=velocity(t);
    return [probe(c,{X,z,roll,pitch,u,w,p,q},{...a,b,v}).energy];
  },1e-5)[0];
  const injected=dot(grad(slider,4),railLoad)*a.v+V*pod+c.bias*s.p;
  close('dEdt_W',dE,injected-diss,4e-6);
  close('net_W',output.net,injected-diss,4e-6);
  assert(output.det>0);
}
for(let i=0;i<128;i++){
  const c={...defaults,railH:uniform(-.09,.12),bias:uniform(-1,1),added:uniform(0,.6),
    contactC:uniform(0,230),railMass:i%8===0?0:uniform(.1,5)};
  const s={X:uniform(-.2,.2),z:uniform(-.24,.49),roll:uniform(-.23,.23),
    pitch:uniform(-.14,.14),u:uniform(-.6,4.2),w:uniform(-.55,.55),
    p:uniform(-1.3,1.3),q:uniform(-.45,.45)};
  const mean=uniform(2,10),d=uniform(-1.7,1.7);
  const a={b:uniform(-.13,.13),v:uniform(-.36,.36),a:uniform(-7,7),
    angles:[uniform(0,12),mean-d,mean+d],thrust:uniform(0,130)};
  checkState(c,s,a);
}

// Independent exact force and pitch equilibrium. Coincident propulsor and
// foil heights cancel the moments of horizontal loads in uniform flow.
{
  const c={...defaults,podAbove:0,bias:0,strut:0};
  const U=3.4,W=c.mass*c.g,Q=.5*c.rho*U**2;
  const f=W*c.rearArm/(c.frontArm+c.rearArm),r=W-f;
  const clF=f/(Q*c.frontArea),clR=r/(Q*c.rearArea);
  const angles=[clF,clR,clR].map(x=>x*deg/c.slope);
  assert(angles.every(v=>v>=0&&v<=12));
  const thrust=Q*(c.frontArea*(c.cd0+c.k*clF**2)+c.rearArea*(c.cd0+c.k*clR**2));
  const result=probe(c,{u:U,z:.10},{angles,thrust});
  for(const a of result.dx.slice(4,8))close('equilibrium_accel_SI',a,0);
  close('equilibrium_net_W',result.net,0);
}

// Actual public clock events reconstructed using direct FIR sums of the
// exponential kernel at F, not the state's internal IIR recursion.
const timedConfig={H:480,C:15,Z:24,F:16,A:120,initRoll:2,duration:5};
const trace=[],timed=run(timedConfig,row=>trace.push(row)),c=timed.config;
for(const k of ['C','Z','A','F'])assert.equal(timed.counts[k],c[k]*c.duration);
assert.equal(trace.length,1+c.H*c.duration);
assert.equal(timed.samples.length,1+120*c.duration);
const λ=Math.exp(-1/(c.F*c.filterTau));
function filtered(k,key){
  const j=c.H/c.F,N=Math.floor(k/j);
  let value=trace[0][key]*λ**N;
  for(let l=1;l<=N;l++)value+=trace[l*j][key]*(1-λ)*λ**(N-l);
  return value;
}
let target=0,integral=0,requested=0;
for(let k=0;k<trace.length-1;k++){
  const x=trace[k],y=trace[k+1],h=1/c.H;
  if(k%(c.H/c.C)===0)target=clamp(-(.85*filtered(k,'roll')+.075*filtered(k,'rate'))/deg,-c.stroke,c.stroke);
  if(k%(c.H/c.Z)===0){
    // Deliberately low-speed at t ≤ 5 s. The commanded thrust never saturates.
    const err=c.ramp*(k/c.H)-filtered(k,'u');
    assert(err>=0);
    integral+=err/c.Z;
    requested=55*err+13*integral;
  }
  close('clock_thrust_N',y.thrust,requested,1e-8);
  if(k%(c.H/c.A)===0){
    // The trajectory remains far enough from the end stop for ordinary feedback.
    assert(abs(x.ballast)<.07&&abs(x.railSpeed)<.45);
    const acc=clamp(90*(target-x.ballast)-19*x.railSpeed,-c.aLimit,c.aLimit);
    close('clock_accel_m_s2',y.railAcc,acc,1e-9);
  }else{
    close('rail_hold_m_s2',y.railAcc,x.railAcc);
    for(const key of ['front','aftL','aftR'])
      close('angle_linear_deg',y[key]-x[key],x[key]-trace[k-1][key]);
  }
  close('rail_speed_m_s',y.railSpeed,x.railSpeed+h*y.railAcc);
  close('rail_position_m',y.ballast,x.ballast+h*(x.railSpeed+y.railSpeed)*.5);
  for(const key of ['front','aftL','aftR']){
    assert(y[key]>=-1e-10&&y[key]<=c.wingMax+1e-10);
    assert(abs(y[key]-x[key])<=c.slew*h+1e-10);
  }
  assert(abs(y.diff)<=c.diffMax+1e-10);
}
const end=trace.at(-1),m=timed.metrics;
close('work_identity_J',end.work,m.propWork+m.railWork-m.dissipated+c.bias*(end.roll-c.initRoll)/deg);
assert.equal(m.minAngle,0);
assert.equal(m.minDiss,0);
const passive=run({mode:'free',H:120,bias:0,initRoll:5,initPitch:4,duration:5});
close('initial_roll_deg',passive.metrics.peak,5);
close('initial_pitch_deg',passive.metrics.maxPitch,4);
assert.equal(passive.metrics.tpeak,0);
console.log('PASS independent | 128 virtual-work probes, level trim, asynchronous clocks, actuator kinematics, initial extrema');
console.log(JSON.stringify({maxAbsoluteDifferences:stats}));
