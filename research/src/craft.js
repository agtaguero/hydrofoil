/* FoilLab 2 • constrained straight-run model, still water only.
   Independent clocks, explicit force quadrature. docs/动力学.md is part of the specification.
   No fitted polars, pod curves or measured time histories are assumed. */
(() => {
'use strict';
const {sin,cos,atan2,abs,max,min,hypot,sqrt}=Math, deg=180/Math.PI;
const clip=(x,l,h)=>min(h,max(l,x)), sym=(x,h)=>clip(x,-h,h);
const smooth=x=>{const a=clip(x,0,1);return a*a*(3-2*a)};
const defaults=Object.freeze({
  H:480,C:10,Z:10,F:10,A:120,duration:40,scheme:'rk4',mass:41.7,rho:1000,g:9.81,
  frontArea:2*.279*.093,rearArea:2*.536*.134,frontArm:.60,rearArm:.45,
  controlFrontArm:null,controlRearArm:null,halfTrack:.30, draft:.15,depth:.45,cg:.15,podAbove:.10,
  ix:1.65,iy:6.2,added:0.2,waterX:.425,waterY:.14,
  hullD:5.0,contactC:55,rollD:.95,pitchD:3.0,strut:.0016,
  cd0:.016,k:.052,slope:4.9,cap:.97,fadeDepth:.16,
  railMass:2.2,railH:.045,rail:true,stroke:.15,vLimit:.6,aLimit:8,
  diffMax:3.4,wingMin:0,wingMax:12,tauWing:.060,slew:80,
  speed:2.6,clearance:.1,ramp:.18,thrust0:160,cutoff:5.0,bias:.35,allocation:'moment',
  filterTau:.065,initRoll:0,initPitch:0,mode:'auto'
});
function settings(input={}){
  const a={...defaults,...input};
  for(const k in a){
    if(!Object.hasOwn(defaults,k))throw Error('未知参数 '+k);
    if(typeof defaults[k]==='number'&&!Number.isFinite(a[k]))throw Error('须为有限数 '+k);
  }
  for(const k of ['H','C','Z','A','F','duration'])if(!Number.isSafeInteger(a[k])||a[k]<1)throw Error('整数时钟与时长必需');
  if([120,a.C,a.Z,a.A,a.F].some(h=>a.H%h)||a.H*a.duration>3000000||a.duration<5||a.duration>120||
     a.A%a.C||a.A%a.Z||a.A<120)throw Error('要求 H 含整步的 120/C/Z/A/F Hz 事件、A 可整除 C 和 Z 且 ≥120，5–120 s，≤300 万步');
  if(!['moment','independent'].includes(a.allocation)||!['rk4','midpoint','euler'].includes(a.scheme)||!['auto','free'].includes(a.mode)||typeof a.rail!=='boolean')throw Error('检查模型模式');
  for(const k of ['mass','rho','g','draft','depth','frontArea','rearArea','frontArm','rearArm','halfTrack','ix','iy','waterX','waterY','fadeDepth','cap','vLimit','aLimit','stroke','cutoff','tauWing','slew','ramp','speed','clearance'])
    if(!(a[k]>0))throw Error('须为正数 '+k);
  for(const k of ['railMass','contactC','added','k','cd0','strut','rollD','pitchD','hullD','thrust0','filterTau','diffMax'])
    if(a[k]<0)throw Error('不可为负 '+k);
  for(const k of ['controlFrontArm','controlRearArm'])if(a[k]!==null&&(!Number.isFinite(a[k])||a[k]<=0))throw Error('估计力臂必须为正或 null');
  if(a.slope<0||(a.slope===0&&a.mode!=='free'))throw Error('零升力斜率仅支持自由响应基准');
  if(a.railMass>=a.mass||a.wingMax<=a.wingMin||a.wingMin!==0||a.wingMax>12||a.diffMax>3.4||
    a.thrust0>300||a.stroke>.15||a.aLimit>8||a.vLimit>.6||a.clearance>=a.depth||
    abs(a.initRoll)>=20||abs(a.initPitch)>=12)throw Error('配置超出模型范围');
  return Object.freeze(a);
}
// State x = [forward, keel, roll, pitch, surge, heave, roll-rate, pitch-rate, net work, prop work, rail work, dissipated].
function initial(c){return [0,-c.draft,c.initRoll/deg,c.initPitch/deg,0,0,0,0,0,0,0,0]}
function geometry(c){
  // x forward of nominal CG; b starboard. Foil aerodynamic centres are assumed at drawing stations.
  return [[c.frontArm,-c.halfTrack,c.frontArea*.5,0],[c.frontArm,c.halfTrack,c.frontArea*.5,0],
    [-c.rearArm,-c.halfTrack,c.rearArea*.5,1],[-c.rearArm,c.halfTrack,c.rearArea*.5,2]];
}
function controls(c){
  return {b:0,v:0,a:0,angles:[0,0,0],rates:[0,0,0],cmd:[0,0,0],goal:0,thrust:0,
    m:initial(c).slice(0,8),iSpeed:0,iRoll:0,saturated:false};
}
// Discrete braking distance for ramped acceleration with one partial final tick.
function stop(v,h,a){
  if(v<=0)return 0;
  const n=Math.floor(v/(a*h)),r=v-n*a*h;
  return h*(n*(v+r)+r)/2;
}
function actuator(c,a){
  const h=1/c.A,gain=1-Math.exp(-h/c.tauWing);
  // A common step length keeps each angle AND pairwise difference in a convex feasible set.
  let scale=gain;
  for(let i=0;i<3;i++){
    const e=abs(a.cmd[i]-a.angles[i]);
    if(e>0)scale=min(scale,h*c.slew/e);
  }
  for(let i=0;i<3;i++)a.rates[i]=(a.cmd[i]-a.angles[i])*scale/h;
  const vmax=c.vLimit, step=c.aLimit*h;
  let lo=max(-vmax,a.v-step),hi=min(vmax,a.v+step);
  const target=clip(a.v+h*(90*(a.goal-a.b)-19*a.v),lo,hi);
  function margin(v,side){
    return side*(a.b+h*(v+a.v)/2)+stop(side*v,h,c.aLimit)-c.stroke;
  }
  if(margin(lo,1)>1e-10||margin(hi,-1)>1e-10)throw Error('配重无可行制动路径');
  let next=target;
  for(const sign of [1,-1])if(margin(next,sign)>0) {
    let good=sign===1?lo:hi,bad=next;
    for(let j=0;j<44;j++){
      const m=(good+bad)/2;if(margin(m,sign)<=0)good=m;else bad=m;
    }
    next=good;
  }
  a.a=(next-a.v)/h;
}
function sense(c,a,x){
  const gain=c.filterTau>0?1-Math.exp(-1/(c.F*c.filterTau)):1;
  for(let i=1;i<=7;i++)a.m[i]+=gain*(x[i]-a.m[i]);
}
function command(c,a,t,roll,vertical){
  const [,z,phi,theta,u,w,p,q]=a.m;
  if(c.mode==='free')return;
  if(roll){
    const raw=1.55*phi+.49*p+.20*a.iRoll;
    // Positive roll lowers starboard. More starboard lift supplies restoring torque.
    const maxDiff=c.diffMax/deg;
    if(abs(raw)<maxDiff||phi*raw<0)a.iRoll=sym(a.iRoll+phi/c.C,.20);
    const desired=(1.55*phi+.49*p+.20*a.iRoll)*deg;
    a.demand=sym(desired,c.diffMax);a.limitedDiff=abs(desired)>c.diffMax;
    a.goal=c.rail?sym(-.85*phi-.075*p,c.stroke):0;
  }
  if(vertical){
    const ref=min(c.speed,c.ramp*t),e=ref-u;
    const throttleLimit=c.thrust0*clip(1-u/c.cutoff,0,1);
    const pushed=55*e+13*a.iSpeed;
    if((pushed>0&&pushed<throttleLimit)||(pushed>=throttleLimit&&e<0)||(pushed<=0&&e>0))
      a.iSpeed=clip(a.iSpeed+e/c.Z,0,12);
    a.thrust=clip(55*e+13*a.iSpeed,0,throttleLimit);
    const W=c.mass*c.g,Q=.5*c.rho*max(.5,u)**2;
    let net=W*clip(1+(8*(c.clearance-z)-4.4*w)/c.g,.1,1.38);
    // Approximate external pitch moment from the commanded thrust, a level polar and hull drag.
    const cf=c.controlFrontArm??c.frontArm,cr=c.controlRearArm??c.rearArm;
    const U=max(.7,u), d=cf+cr;
    const clGuess=min(c.cap,W/(Q*(c.frontArea+c.rearArea)));
    const wingDrag=Q*(c.frontArea+c.rearArea)*(c.cd0+c.k*clGuess**2);
    const dragHull=c.hullD*clip(-z/c.draft,0,1.5)*u*abs(u);
    const est=(c.depth+c.cg-c.podAbove)*a.thrust-(c.depth+c.cg)*wingDrag-c.cg*dragHull-
      (c.cg+c.depth/2)*Q*c.strut*clip((c.depth-z)/c.depth,0,1);
    a.requested=net;
    const moment=-c.iy*(24*theta+7*q)-(c.allocation==='moment'?est:0);
    if(c.allocation==='moment'){
      // Given predicted foil capacities, prefer the pitch moment before total lift.
      const liftMax=(S,X)=>Q*S*clip(c.slope*(c.wingMax/deg+theta-.87*atan2(w+X*q,U)),-.85,c.cap);
      const maxNet=min((d*liftMax(c.frontArea,cf)-moment)/cr,
        (d*liftMax(c.rearArea,-cr)+moment)/cf);
      net=max(0,min(net,maxNet));
    }
    a.limited=net<a.requested-1e-9;
    const front=clip((net*cr+moment)/(cf+cr),0,net);
    const alpha=(L,S,arm)=>deg*(L/(Q*S*c.slope)-theta+
       .87*atan2(w+arm*q,max(.7,u)));
    a.front=alpha(front,c.frontArea,cf);
    a.rear=alpha(net-front,c.rearArea,-cr);
  }
  // Preserve mean authority, give differential only the remaining angle budget.
  const f=clip(a.front,c.wingMin,c.wingMax),r=clip(a.rear,c.wingMin,c.wingMax);
  const d=sym(a.demand,2*min(r-c.wingMin,c.wingMax-r));
  a.saturated=f!==a.front||r!==a.rear||abs(d-a.demand)>1e-10;
  a.cmd=[f,r-d/2,r+d/2];
}
// Exact motion of the slider within this actuator interval. Values are continuous at ticks.
function at(a,s){
  return {b:a.b+s*(a.v+.5*a.a*s),v:a.v+a.a*s,a:a.a,
    angles:a.angles.map((v,i)=>v+a.rates[i]*s),thrust:a.thrust};
}
function closeTick(a,h){
  const g=at(a,h);a.b=g.b;a.v=g.v;a.angles=g.angles;
}
// Constrained lateral/yaw motion. Body force projections use the Jacobian of the affine point kinematics.
// Slider's roll kinematics are exact in the transverse plane, independent of pitch.
function evaluate(c,x,a,geo,detail=false){
  const [,z,r,t,u,w,p,q]=x, M=c.mass,m=c.railMass,G=c.g;
  const sr=sin(r),cr=cos(r),Y=a.b*cr+c.railH*sr,Z=c.railH*cr-a.b*sr;
  const kz=-c.cg-c.depth, kp=kz+c.podAbove,kh=-c.cg;
  const K=M*G/(4*c.draft);
  let B=0,Bs=0,wet=0,Vh=0,clear=Infinity, diss=c.rollD*p*p+c.pitchD*q*q;
  let R=c.bias-c.rollD*p,T=-c.pitchD*q;
  for(const X of [-c.waterX,c.waterX])for(const b of [-c.waterY,c.waterY]){
    const y=z+X*t-b*r,vy=w+X*q-b*p;
    clear=min(clear,y);
    if(y>=0)continue;
    const steady=-K*y,force=max(0,steady-c.contactC*smooth(-y/.03)*vy);
    Vh+=.5*K*y*y;Bs+=steady;B+=force;T+=X*force;R-=b*force;
    diss-=(force-steady)*vy;
  }
  wet=clip(Bs/(M*G),0,1.5);
  const uh=u-kh*q, Dh=c.hullD*wet*uh*abs(uh);
  const up=u-kp*q,pod=clip(a.thrust,0,c.thrust0*clip(1-up/c.cutoff,0,1));
  diss+=Dh*uh;
  let Fx=pod-Dh,Fz=B-M*G,wing=0,profile=0,strut=0,maxAlpha=0,capCount=0,emerged=0,reverseCount=0;
  T+=kh*Dh-kp*pod;
  const each=detail?[]:null;
  for(const [X,b,S,j] of geo){
    const immersion=c.depth-z-X*t+b*r,fade=smooth(immersion/c.fadeDepth);
    const U=u-kz*q,V=w+X*q-b*p,Lspeed=hypot(U,V);
    const flow=atan2(V,U),alpha=a.angles[j]/deg+t-flow;
    const cl=clip(c.slope*alpha,-.85,c.cap),cd=c.cd0+c.k*cl*cl;
    const Q=.5*c.rho*Lspeed*S*fade;
    // Rotate lift and drag into the horizontal/vertical frame; -F·velocity = D |velocity|.
    const fx=-Q*(cl*V+cd*U),fz=Q*(cl*U-cd*V);
    if(fade>0&&Lspeed>1e-10){
      if(Lspeed>1)maxAlpha=max(maxAlpha,abs(alpha)*deg);
      if(cl!==c.slope*alpha)capCount++;
      if(U<0)reverseCount++;
    }
    if(immersion<=0)emerged++;
    const ks=(kz+kh)/2,us=u-ks*q;
    const D=.5*c.rho*c.strut*.25*clip(immersion/c.depth,0,1)*us*abs(us);
    Fx+=fx-D;Fz+=fz;T+=X*fz-kz*fx+ks*D;R-=b*fz;
    diss+=Q*cd*Lspeed**2+D*us;
    wing+=fz;profile+=Q*cd*Lspeed;strut+=D;
    if(detail)each.push({X,b,S,cl,cd,alpha:alpha*deg,immersion,fx,fz});
  }
  // Lagrange equations for heave and roll with prescribed rail acceleration.
  const ay0=cr*a.a-2*sr*a.v*p-Y*p*p,az0=-sr*a.a-2*cr*a.v*p-Z*p*p;
  const A=M*(1+c.added),E=-m*Y,I=c.ix+m*(Y*Y+Z*Z),det=A*I-E*E;
  const rhsZ=Fz-m*az0,rhsR=R+m*G*Y-m*(Z*ay0-Y*az0);
  const aw=(I*rhsZ-E*rhsR)/det,ar=(A*rhsR-E*rhsZ)/det;
  const railForce=m*(cr*(ay0+Z*ar)-sr*(az0+aw-Y*ar+G));
  const Ppod=pod*up,Prail=railForce*a.v,net=Ppod+Prail+c.bias*p-diss;
  const dx=[u,w,p,q,Fx/M,aw,ar,T/c.iy,net,Ppod,Prail,diss];
  if(!detail)return dx;
  const energy=.5*(M*u*u+(A-m)*w*w+c.ix*p*p+c.iy*q*q+
    m*((cr*a.v+Z*p)**2+(w-sr*a.v-Y*p)**2))+M*G*z+m*G*Z+Vh;
  return {dx,energy,diss,net,Ppod,Prail,railForce,pod,profile,strut,Dh,wing,B,clear,R,T,det,
    balanceZ:A*aw+E*ar-rhsZ,balanceR:E*aw+I*ar-rhsR,maxAlpha,capCount,emerged,reverseCount,each};
}
function plus(x,k,d){const y=[];for(let j=0;j<x.length;j++)y.push(x[j]+k[j]*d);return y}
function step(c,x,a,geo,s,h){
  const k1=evaluate(c,x,at(a,s),geo);
  if(c.scheme==='euler')return plus(x,k1,h);
  const mid=at(a,s+.5*h);
  const k2=evaluate(c,plus(x,k1,h/2),mid,geo);
  if(c.scheme==='midpoint')return plus(x,k2,h);
  const k3=evaluate(c,plus(x,k2,h/2),mid,geo),k4=evaluate(c,plus(x,k3,h),at(a,s+h),geo);
  return x.map((v,i)=>v+h*(k1[i]+2*(k2[i]+k3[i])+k4[i])/6);
}
function run(options={},onStep){
 const c=settings(options),H=c.H,h=1/H,n=c.duration*H,N=H/c.A;
 const a=controls(c),geo=geometry(c),samples=[],counts={C:0,Z:0,A:0,F:0};
 let x=initial(c);
 const E0=evaluate(c,x,at(a,0),geo,true).energy;
 let peak=abs(c.initRoll),tpeak=0,over=null,first=null,firstDry=null,recontact=null,limitCause=null,priorDry=false,consecutive=0,tail=0,ss=0,su=0,sh=0;
 let maxWorkError=0,maxAngle=0,minAngle=0,maxSpeed=0,maxAcc=0,maxB=0,maxDiff=0,maxSlew=0,maxPitch=abs(c.initPitch),
   minDiss=Infinity,minDet=Infinity,maxResidualZ=0,maxResidualR=0,wetSteps=0,netSteps=0,diffSteps=0,reverseSteps=0,maxIncidence=0,satSteps=0,clipSteps=0,outSteps=0;
 function record(k,act,force){
   const t=k/H,roll=x[2]*deg,pitch=x[3]*deg,y=x[1],dry=force.clear>0;
   if(over===null&&(abs(roll)>20||abs(pitch)>12)){
     over=t;limitCause=abs(roll)>20?'横摇超过 20°':'纵摇超过 12°';
   }
   const valid=over===null;
   const flight=valid&&dry&&y>min(.06,.6*c.clearance)&&force.wing>.8*c.mass*c.g&&abs(roll)<20;
   if(k>0){
    if(abs(roll)>peak){peak=abs(roll);tpeak=t}
    maxPitch=max(maxPitch,abs(pitch));
    if(valid&&dry&&firstDry===null)firstDry=t;
    if(valid&&priorDry&&!dry&&recontact===null)recontact=t;
    priorDry=dry;
    consecutive=flight?consecutive+1:0;
    if(consecutive===H&&first===null)first=(k-H+1)/H;
    if(k>n-5*H){ss+=roll*roll;su+=x[4];sh+=y;tail+=+flight;wetSteps+=+!dry}
    netSteps+=+!!a.limited;diffSteps+=+!!a.limitedDiff;reverseSteps+=+(force.reverseCount>0);maxIncidence=max(maxIncidence,force.maxAlpha);
    satSteps+=+a.saturated;clipSteps+=+(force.capCount>0);outSteps+=+(force.emerged>0);
    maxAngle=max(maxAngle,...act.angles);minAngle=min(minAngle,...act.angles);
    maxB=max(maxB,abs(act.b));maxSpeed=max(maxSpeed,abs(act.v));maxAcc=max(maxAcc,abs(act.a));
    maxDiff=max(maxDiff,abs(act.angles[1]-act.angles[2]));maxSlew=max(maxSlew,...a.rates.map(abs));

    maxResidualZ=max(maxResidualZ,abs(force.balanceZ));maxResidualR=max(maxResidualR,abs(force.balanceR));
   }
   minDiss=min(minDiss,force.diss);minDet=min(minDet,force.det);
   const error=force.energy-E0-x[8];maxWorkError=max(maxWorkError,abs(error));
   if(k%(H/120)===0||onStep){
    const [front,aftL,aftR]=act.angles;
    const row={t,roll,height:y,u:x[4],rate:x[6]*deg,pitch,lift:force.wing,buoy:force.B,diff:aftR-aftL,ballast:act.b,
      front,aftL,aftR,flight,valid,dry,minGap:force.clear,thrust:force.pod,railSpeed:act.v,railAcc:act.a,
      pitchRate:x[7]*deg,w:x[5],travel:x[0],capCount:force.capCount,podPower:force.Ppod,railPower:force.Prail,
      energy:force.energy,work:x[8],workError:error,loss:force.diss,rollAccel:force.dx[6]*deg,
      frontForce:force.each[0].fz+force.each[1].fz,aftForce:force.each[2].fz+force.each[3].fz};
    if(k%(H/120)===0)samples.push(row);
    if(onStep)onStep(row);
   }
 }
 record(0,at(a,0),evaluate(c,x,at(a,0),geo,true));
 for(let i=0;i<n;i++){
   if(i%(H/c.F)===0){sense(c,a,x);counts.F++}
   const r=i%(H/c.C)===0,z=i%(H/c.Z)===0;
   if(r||z){command(c,a,i/H,r,z);counts.C+=+r;counts.Z+=+z}
   if(i%N===0){
     actuator(c,a);counts.A++;
     const extremum=-a.v/a.a;
     if(extremum>0&&extremum<1/c.A)maxB=max(maxB,abs(at(a,extremum).b));
   }
   const j=i%N;
   x=step(c,x,a,geo,j*h,h);
   if(!x.every(Number.isFinite)||abs(x[2])>3||abs(x[3])>2)throw Error('计算发散或超出姿态域，步号 '+(i+1));
   const applied=at(a,(j+1)*h);
   record(i+1,applied,evaluate(c,x,applied,geo,true));
   if(j+1===N)closeTick(a,1/c.A);
 }
 const t=5*H;
 const invalid=over!==null;
 const metrics={peak,tpeak,maxPitch,firstDry,recontact,first,over,limitCause,invalid,occupancy:tail/t,
   rms:invalid?null:sqrt(ss/t),meanU:invalid?null:su/t,meanHeight:invalid?null:sh/t,wetFraction:wetSteps/t,
   maxWorkError,workError:samples.at(-1).workError,propWork:x[9],railWork:x[10],dissipated:x[11],minDiss,minDet,maxResidualZ,maxResidualR,
   minAngle,maxAngle,maxDiff,maxSlew,maxB,maxSpeed,maxAcc,diffLimitFraction:diffSteps/n,netLimitFraction:netSteps/n,reverseFraction:reverseSteps/n,maxIncidence,satFraction:satSteps/n,capFraction:clipSteps/n,emergedFraction:outSteps/n};
 return {config:{...c,case:'R',load_id:'nominal'+c.mass,validated:false},metrics,counts,samples,mode:'research'};
}
function probe(options={},state={},act={}){
 const c=settings(options),x=initial(c),keys=['X','z','roll','pitch','u','w','p','q'];
 for(const [k,v] of Object.entries(state)){
  if(!keys.includes(k)||!Number.isFinite(v))throw Error('请检查状态字段 '+k);
  x[keys.indexOf(k)]=v;
 }
 const a={b:0,v:0,a:0,angles:[0,0,0],thrust:0,...act};
 if(Object.keys(act).some(k=>!['b','v','a','angles','thrust'].includes(k)))throw Error('未知探针量');
 if(!Array.isArray(a.angles)||a.angles.length!==3||![a.b,a.v,a.a,...a.angles,a.thrust].every(Number.isFinite))throw Error('请检查指定执行器状态');
 return evaluate(c,x,a,geometry(c),true);
}
globalThis.Craft=Object.freeze({defaults,run,probe});
})();
