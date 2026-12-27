// Horizontal-equilibrium restriction of the R force model. Input is the fully
// expanded physical configuration, not controller estimates. No simulation state.
// frontArm/rearArm already include CG translation. minMoment/maxMoment are the
// required external moments over all lift- and thrust-feasible distributions:
// positive means bow-up compensation, negative means bow-down (N m).
(() => {
'use strict';
const {min,max,abs,sqrt}=Math,rad=Math.PI/180,eps=256*Number.EPSILON;
const positive=['mass','g','rho','speed','clearance','depth','fadeDepth','frontArm',
 'rearArm','frontArea','rearArea','slope','cap','wingMax','cutoff'];
const nonnegative=['strut','thrust0','cd0','k','wingMin'];
const clip=x=>max(0,min(1,x));
function checked(o){
 for(const [key,v] of Object.entries(o))if(typeof v==='number'&&!Number.isFinite(v))
  throw RangeError('定速配平数值溢出 '+key);
 return o;
}
// Roots of M(t) on 0 <= t <= 1, where t=front lift/weight.
// In the allowed geometry the quadratic cannot vanish identically:
// when A=0 the residual has slope (frontArm+rearArm)*weight > 0.
function roots(A,B,C){
 const scale=max(abs(A),abs(B),abs(C));
 if(!Number.isFinite(scale)||scale===0)throw RangeError('配平方程尺度异常');
 const a=A/scale,b=B/scale,c=C/scale;
 if(a===0)return b!==0?[-c/b]:[];
 const disc=b*b-4*a*c,tol=eps*(b*b+abs(4*a*c));
 if(disc < -tol)return [];
 if(abs(disc)<=tol)return [-b/(2*a)];
 const q=-.5*(b+(b>=0?1:-1)*sqrt(disc));
 return [q/a,c/q];
}
function solve(c){
 if(!c||typeof c!=='object'||Array.isArray(c))throw TypeError('需要完整的 R 物理参数');
 for(const k of [...positive,...nonnegative,'cg','podAbove']){
  if(!Number.isFinite(c[k])||(positive.includes(k)&&c[k]<=0)||(nonnegative.includes(k)&&c[k]<0))
   throw RangeError('定速配平输入不合规 '+k);
 }
 if(c.clearance>=c.depth||c.wingMin!==0||c.wingMax>12||c.thrust0>300)
  throw RangeError('检查离水高度、安装角或推力上限');
 const W=c.mass*c.g,u=c.speed,q=.5*c.rho*u*u,immersion=c.depth-c.clearance;
 const r=clip(immersion/c.fadeDepth),fade=r*r*(3-2*r);
 const F=q*c.frontArea*fade,R=q*c.rearArea*fade;
 const angleCL=c.slope*c.wingMax*rad,clMax=min(c.cap,angleCL);
 const frontMax=F*clMax,rearMax=R*clMax,totalMargin=frontMax+rearMax-W;
 const strutDrag=q*c.strut*clip(immersion/c.depth),thrustMax=c.thrust0*clip(1-u/c.cutoff);
 const a=c.frontArm,b=c.rearArm,hw=-c.cg-c.depth,hs=-c.cg-c.depth/2,hp=hw+c.podAbove;
 const af=-c.podAbove,as=c.depth/2-c.podAbove;
 const base=(F+R)*c.cd0,Kf=c.k*W*W/F,Kr=c.k*W*W/R;
 const A=af*(Kf+Kr),B=(a+b)*W-2*af*Kr,C=-b*W+af*(base+Kr)+as*strutDrag;
 checked({A,B,C,W,q,F,R,angleCL,frontMax,rearMax,strutDrag,thrustMax,hw,hs,hp});
 if(min(W,F,R,frontMax,rearMax)<=0)throw RangeError('配平尺度过小');
 const lt=eps*max(W,frontMax,rearMax),mt=eps*max(abs(A),abs(B),abs(C),W*(a+b));
 const drag=t=>base+Kf*t*t+Kr*(1-t)**2;
 const moment=t=>a*(W*t)-b*(W*(1-t))+af*drag(t)+as*strutDrag;
 const totalOK=totalMargin>=-lt;
 // Lift interval intersected with the quadratic thrust sublevel set.
 let lo=max(0,1-rearMax/W),hi=min(1,frontMax/W);
 if(totalOK&&lo>hi)lo=hi=(lo+hi)/2;
 const t0=F/(F+R),minDrag=drag(t0)+strutDrag;
 const closest=min(hi,max(lo,t0));
 const leastThrust=totalOK?strutDrag+drag(closest):null;
 const supportOK=totalOK&&leastThrust<=thrustMax+eps*max(leastThrust,thrustMax);
 let minMoment=null,maxMoment=null;
 if(supportOK){
  if(Kf+Kr>0){
   const half=sqrt(max(0,thrustMax-minDrag)/(Kf+Kr));
   lo=max(lo,t0-half);hi=min(hi,t0+half);
   if(lo>hi)lo=hi=closest; // interval touches within thrust roundoff
  }
  const moments=[-moment(lo),-moment(hi)];
  if(A!==0){
   const station=-B/(2*A);
   if(station>lo&&station<hi)moments.push(-moment(station));
  }
  minMoment=min(...moments);maxMoment=max(...moments);
 }
 const list=[];
 for(const t of roots(A,B,C).sort((l,h)=>l-h)){
  if(!Number.isFinite(t)||t< -eps||t>1+eps)continue;
  const y=clip(t),frontLift=y*W,rearLift=W-frontLift;
  if(list.some(x=>abs(x.frontLift-frontLift)<=eps*W))continue;
  const frontCL=frontLift/F,rearCL=rearLift/R;
  const frontAngle=frontCL/(c.slope*rad),rearAngle=rearCL/(c.slope*rad);
  const frontMargin=frontMax-frontLift,rearMargin=rearMax-rearLift;
  const frontDrag=F*(c.cd0+c.k*frontCL**2),rearDrag=R*(c.cd0+c.k*rearCL**2);
  const wingDrag=frontDrag+rearDrag,thrust=wingDrag+strutDrag,thrustMargin=thrustMax-thrust;
  const liftMoment=a*frontLift-b*rearLift,wingDragMoment=hw*wingDrag;
  const thrustMoment=-hp*thrust,strutMoment=hs*strutDrag;
  const forceResidual=frontLift+rearLift-W,horizontalResidual=thrust-wingDrag-strutDrag;
  const momentResidual=liftMoment+wingDragMoment+thrustMoment+strutMoment;
  const frontOK=frontMargin>=-lt,rearOK=rearMargin>=-lt,thrustOK=thrustMargin>=-eps*max(thrustMax,thrust);
  if(abs(forceResidual)>lt||abs(horizontalResidual)>eps*thrust||
     abs(momentResidual)>mt+eps*(abs(wingDragMoment)+abs(thrustMoment)+abs(strutMoment)))
   throw RangeError('配平根的数值代入未闭合');
  list.push(checked({frontLift,rearLift,frontMargin,rearMargin,frontCL,rearCL,frontAngle,rearAngle,
   frontAngleMargin:c.wingMax-frontAngle,rearAngleMargin:c.wingMax-rearAngle,
   frontCapMargin:c.cap-frontCL,rearCapMargin:c.cap-rearCL,
   frontDrag,rearDrag,wingDrag,thrust,thrustMargin,power:u*thrust,
   liftMoment,wingDragMoment,thrustMoment,strutMoment,forceResidual,horizontalResidual,momentResidual,
   frontOK,rearOK,thrustOK}));
 }
 const within=list.filter(x=>x.frontOK&&x.rearOK),feasible=within.filter(x=>x.thrustOK);
 const ok=feasible.length>0,chosen=feasible[0]||within[0]||list[0]||null;
 const status=ok?(feasible.length>1?'multiple':'feasible'):!totalOK?'no-total-lift':
  !list.length?'no-nonnegative-root':!within.length?'lift-distribution':'insufficient-thrust';
 const empty={frontLift:null,rearLift:null,frontMargin:null,rearMargin:null,frontCL:null,rearCL:null,
  frontAngle:null,rearAngle:null,frontAngleMargin:null,rearAngleMargin:null,frontCapMargin:null,
  rearCapMargin:null,frontDrag:null,rearDrag:null,wingDrag:null,thrust:null,thrustMargin:null,power:null,
  liftMoment:null,wingDragMoment:null,thrustMoment:null,strutMoment:null,forceResidual:null,
  horizontalResidual:null,momentResidual:null,frontOK:null,rearOK:null,thrustOK:null};
 return checked({ok,status,rootCount:feasible.length,liftRootCount:within.length,candidateCount:list.length,
  extrapolated:chosen!==null&&!ok,weight:W,q,immersion,fade,angleCL,clMax,frontMax,rearMax,totalMargin,
  totalOK,strutDrag,thrustMax,leastThrust,supportOK,minMoment,maxMoment,...(chosen||empty)});
}
globalThis.DryTrim=Object.freeze({solve});
})();
