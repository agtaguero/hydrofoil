/*
 * RC2.1 frozen nominal R, dimensional mechanical audit. No change to the plant.
 * Rebuild loads from public states and geometry; probe provides accelerations for
 * the local inverse check only. The trajectory integrals do not use probe.
 * Usage: node tools/balance.cjs NEW_DIRECTORY [--native]
 */
'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),crypto=require('node:crypto');
const engine=require.resolve('../research/src/craft.js');
const engineSHA256=crypto.createHash('sha256').update(fs.readFileSync(engine)).digest('hex');
assert.equal(engineSHA256,'c8d62fec85d74fd91deb5038909f097b82010499a579da54567858d20a5e54b8');
require(engine);
const {defaults,run,probe}=globalThis.Craft;
const rad=Math.PI/180,clamp=(x,l,h)=>Math.max(l,Math.min(x,h));
const wet=x=>x<=0?0:x>=1?1:x*x*(3-2*x);
const cap=(c,u)=>c.thrust0*clamp(1-u/c.cutoff,0,1);
const add=(a,b)=>a+b;

// Meter the controller separately to reconstruct held thrust across jumps and
// distinguish the two foil-pair load constraints in the nominal moment allocator.
function control(c){
 let f={height:-c.draft,u:0,w:0,pitch:0,pitchRate:0},I=0;
 return (k,s)=>{
  if(k%(c.H/c.F)===0){
   const r=Math.exp(-1/c.F/c.filterTau);
   for(const name in f)f[name]=r*f[name]+(1-r)*s[name];
  }
  if(k%(c.H/c.Z))return null;
  const u=f.u,z=f.height,w=f.w,theta=f.pitch*rad,q=f.pitchRate*rad;
  const e=Math.min(c.ramp*s.t,c.speed)-u,open=55*e+13*I;
  if(open>0&&open<cap(c,u)||open<=0&&e>0||open>=cap(c,u)&&e<0)I=clamp(I+e/c.Z,0,12);
  const command=clamp(55*e+13*I,0,cap(c,u)),W=c.mass*c.g,Q=c.rho/2*Math.max(.5,u)**2;
  const demand=clamp(W+c.mass*(8*(c.clearance-z)-4.4*w),.1*W,1.38*W);
  const S=c.frontArea+c.rearArea,cl=Math.min(c.cap,W/(Q*S));
  const Dfoil=Q*S*(c.cd0+c.k*cl*cl),Dhull=c.hullD*clamp(-z/c.draft,0,1.5)*u*Math.abs(u);
  const Dstrut=Q*c.strut*clamp(1-z/c.depth,0,1),d=c.depth+c.cg;
  const predicted=(d-c.podAbove)*command-d*Dfoil-c.cg*Dhull-(c.cg+c.depth/2)*Dstrut;
  const moment=-c.iy*(24*theta+7*q)-predicted;
  const limit=(X,S)=>Q*S*clamp(c.slope*(c.wingMax*rad+theta-.87*Math.atan2(w+X*q,Math.max(.7,u))),-.85,c.cap);
  const a=c.frontArm,b=c.rearArm;
  const frontLimit=((a+b)*limit(a,c.frontArea)-moment)/b;
  const rearLimit=((a+b)*limit(-b,c.rearArea)+moment)/a;
  const accepted=Math.max(0,Math.min(demand,frontLimit,rearLimit));
  return {t:s.t,command,demand,predicted,moment,frontLimit,rearLimit,accepted,
   reduced:Number(accepted<demand-1e-9),frontControls:Number(frontLimit<rearLimit&&frontLimit<demand-1e-9)};
 };
}

// r in degrees at the public boundary. Downward motion of starboard is +roll.
function rebuild(c,r,cmd){
 const M=c.mass,m=c.railMass,g=c.g,W=M*g,A=M*(1+c.added),h=c.railH;
 const t=r.pitch*rad,f=r.roll*rad,p=r.rate*rad,q=r.pitchRate*rad,C=Math.cos(f),S=Math.sin(f);
 const {height:z,u,w,ballast:b,railSpeed:v}=r;
 const Y=b*C+h*S,Z=h*C-b*S,VY=C*v+Z*p,VZ=w-S*v-Y*p;
 const hull=c.cg,foil=hull+c.depth,post=hull+c.depth/2,pod=foil-c.podAbove; // positive down
 const up=u+pod*q,uh=u+hull*q,us=u+post*q,uf=u+foil*q;
 const force={t:r.t,thrust:clamp(cmd,0,cap(c,up)),available:cap(c,up),gravity:-W};
 let buoy=0,staticSupport=0,hydrostaticE=0,lossContact=0,pitchBuoy=0,rollBuoy=0;
 for(const x of [-c.waterX,c.waterX])for(const y of [-c.waterY,c.waterY]){
  const d=Math.max(0,-z-x*t+y*f),vz=w+x*q-y*p,B=W*d/(4*c.draft);
  const L=Math.max(0,B-c.contactC*vz*wet(d/.03));
  staticSupport+=B;buoy+=L;pitchBuoy+=x*L;rollBuoy-=y*L;
  hydrostaticE+=B*d/2;lossContact+=(B-L)*vz;
 }
 const hullX=-c.hullD*clamp(staticSupport/W,0,1.5)*Math.abs(uh)*uh;
 let postX=0,lossFront=0,lossAft=0;
 const end=(x,area,angles)=>{
  let fx=0,fz=0,roll=0,power=0,dragPower=0,active=0;
  for(const [i,y] of [-c.halfTrack,c.halfTrack].entries()){
   const depth=c.depth-z-x*t+y*f,vz=w+x*q-y*p,angle=Math.atan2(vz,uf),speed=Math.hypot(vz,uf);
   const raw=c.slope*(angles[i]*rad+t-angle),CL=clamp(raw,-.85,c.cap),CD=c.cd0+c.k*CL**2;
   const scale=c.rho/2*(area/2)*speed**2*wet(depth/c.fadeDepth),L=scale*CL,D=scale*CD;
   const H=-L*Math.sin(angle)-D*Math.cos(angle),V=L*Math.cos(angle)-D*Math.sin(angle);
   fx+=H;fz+=V;roll-=y*V;power+=H*uf+V*vz;dragPower+=D*speed;
   postX-=c.rho/2*c.strut/4*clamp(depth/c.depth,0,1)*us*Math.abs(us);
   if(depth>0&&speed>1e-10&&raw>c.cap)active++;
  }
  return {fx,fz,roll,power,dragPower,active};
 };
 const F=end(c.frontArm,c.frontArea,[r.front,r.front]),R=end(-c.rearArm,c.rearArea,[r.aftL,r.aftR]);
 lossFront=F.dragPower;lossAft=R.dragPower;
 const fx=force.thrust+hullX+postX+F.fx+R.fx,fz=buoy-W+F.fz+R.fz;
 const pitchPod=pod*force.thrust,pitchHull=hull*hullX,pitchPost=post*postX,
  pitchFrontX=foil*F.fx,pitchAftX=foil*R.fx,pitchFrontZ=c.frontArm*F.fz,pitchAftZ=-c.rearArm*R.fz;
 const pitchHorizontal=pitchPod+pitchHull+pitchPost+pitchFrontX+pitchAftX;
 const pitchDamping=-c.pitchD*q,rollDamping=-c.rollD*p,rollWeight=m*g*Y;
 const pitchNet=pitchHorizontal+pitchFrontZ+pitchAftZ+pitchBuoy+pitchDamping;
 const rollNet=c.bias+rollDamping+rollBuoy+F.roll+R.roll+rollWeight;
 const Pprop=force.thrust*up,Pbias=c.bias*p,lossHull=-hullX*uh,lossPost=-postX*us;
 const lossRoll=-rollDamping*p,lossPitch=-pitchDamping*q;
 const loss=lossFront+lossAft+lossContact+lossHull+lossPost+lossRoll+lossPitch;
 const kineticX=M*u*u/2,kineticZ=(A-m)*w*w/2,kineticRoll=c.ix*p*p/2,kineticPitch=c.iy*q*q/2,kineticCartYZ=m*(VY**2+VZ**2)/2;
 const gravityE=(M-m)*g*z+m*g*(z+Z);
 const energy=kineticX+kineticZ+kineticRoll+kineticPitch+kineticCartYZ+gravityE+hydrostaticE;
 const ledger={...force,hullX,postX,frontX:F.fx,aftX:R.fx,fx,buoy,staticSupport,frontZ:F.fz,aftZ:R.fz,fz,
  pitchPod,pitchHull,pitchPost,pitchFrontX,pitchAftX,pitchHorizontal,pitchFrontZ,pitchAftZ,pitchBuoy,pitchDamping,pitchNet,
  rollBias:c.bias,rollDamping,rollBuoy,rollFront:F.roll,rollAft:R.roll,rollWeight,rollNet,
  kineticX,kineticZ,kineticRoll,kineticPitch,kineticCartYZ,gravityE,hydrostaticE,energy,
  Pprop,Pbias,lossFront,lossAft,lossContact,lossHull,lossPost,lossRoll,lossPitch,loss,
  frontAboveCap:F.active,aftAboveCap:R.active};
 // Conjugate momenta and time derivatives. The rolling frame moves vertically.
 const momentum=[M*u,(A-m)*w+m*VZ,c.ix*p+m*(Z*VY-Y*VZ),c.iy*q];
 const rate=[fx,fz,rollNet-m*w*VY,pitchNet];
 // Work of prescribed carriage motion after integration by parts.
 const cartEdge=m*(.5*v*v+v*(h*p-S*w));
 const cartRate=a=>m*(-a*(h*p-S*w)+v*(C*p*w-b*p*p-S*g));
 return {ledger,rate,momentum,cartEdge,cartRate,Y,Z,VY,VZ,S,C,p,q,t,f,b,v,z,u,w,A,up,pod,
  contactLoss:lossContact,frontPowerError:F.power+lossFront,aftPowerError:R.power+lossAft};
}

// Inverse dynamics with the accelerations returned by the frozen public probe.
// No use of its solved 2x2 balance residuals. Forward and vertical forces, moments,
// and energies are reconstructed before calling probe.
function local(c,r,cmd,B){
 const {ledger:d,Y,Z,VY,VZ,S,C,p,q,t,f,b,v,z,u,w,A}=B;
 const {railMass:m,mass:M,g}=c;
 const a=r.railAcc,act={b,v,a,angles:[r.front,r.aftL,r.aftR],thrust:cmd};
 const out=probe(c,{X:r.travel,z,u,w,roll:f,pitch:t,p,q},act);
 const [du,dw,dp,dq]=out.dx.slice(4,8);
 // Differentiate VY and VZ directly along the observed motion.
 const aY=C*a-S*p*v+(VZ-w)*p+Z*dp,aZ=dw-S*a-C*p*v-VY*p-Y*dp;
 const cartAlong=m*(C*aY-S*(aZ+g));
 const railP=cartAlong*v;
 const cartReactionZ=-m*(aZ-dw),cartReactionRoll=-m*(Z*aY-Y*aZ);
 const passive=d.loss,net=d.Pprop+d.Pbias+railP-passive;
 // Kinetic and potential energy derivatives from rates, including the spring.
 let springDot=0;
 for(const x of [-c.waterX,c.waterX])for(const y of [-c.waterY,c.waterY])
   springDot+=Math.min(0,z+x*t-y*f)*M*g/(4*c.draft)*(w+x*q-y*p);
 const dEdt=M*u*du+(A-m)*w*dw+c.ix*p*dp+c.iy*q*dq+m*(VY*aY+VZ*aZ)+
  (M-m)*g*w+m*g*VZ+springDot;
 return {detail:{cartReactionZ,cartReactionRoll,railForce:cartAlong,Prail:railP,Pnet:net,dEdt},
  residual:{surge_N:d.fx-M*du,heave_N:d.fz+cartReactionZ-A*dw,roll_Nm:d.rollNet+cartReactionRoll-c.ix*dp,
   pitch_Nm:d.pitchNet-c.iy*dq,rail_N:cartAlong-out.railForce,observedRollAccel_rad_s2:dp-r.rollAccel*rad,
   buoy_N:d.buoy-r.buoy,thrust_N:d.thrust-r.thrust,front_N:d.frontZ-r.frontForce,aft_N:d.aftZ-r.aftForce,
   wings_N:d.frontZ+d.aftZ-r.lift,energy_J:d.energy-r.energy,rail_W:railP-r.railPower,prop_W:d.Pprop-r.podPower,
   dissipation_W:passive-r.loss,power_W:dEdt-net,net_W:out.net-net,frontPower_W:B.frontPowerError,aftPower_W:B.aftPowerError}};
}

function updateMax(obj,row){
 for(const k in row){
  if(!Number.isFinite(row[k]))throw Error('Nonfinite '+k);
  obj[k]=Math.max(obj[k]||0,Math.abs(row[k]));
 }
}
function tally(obj,row){
 for(const k in row)obj[k]=(obj[k]||0)+row[k];
}
function mean(obj,n){return Object.fromEntries(Object.entries(obj).map(([k,v])=>[k,v/n]))}
function sweep(H,{save,detail=false}={}){
 const c={...defaults,H},nextControl=control(c);
 assert(Number.isSafeInteger(H)&&H>=120&&H%120===0&&H<=75000);
 const controlTicks=[],increments=[0,0,0,0],tail={},maxLocal={},maxPath={},maxPathAt={};
 let i=-1,ticks=0,tailCount=0,held=0,first,last,prev,initial,defects,minLoss=Infinity,minThrustMargin=Infinity;
 const integral={},dt=1/H;
 const result=run(c,r=>{
  ++i;assert.equal(r.t,i/H);
  if(i){
   const update=nextControl(i-1,last);
   if(update){controlTicks.push(update);held=update.command}
  }
  const now=rebuild(c,r,held),d=now.ledger,point=local(c,r,held,now);
  updateMax(maxLocal,point.residual);
  minLoss=Math.min(minLoss,d.loss);
  minThrustMargin=Math.min(minThrustMargin,d.available-d.thrust);
  if(!i){
   first=now;initial=r;
  }else{
   // Left endpoint of each integration interval uses the NEW command.
   // FK coordinates and foil angle are continuous. The actuator acceleration
   // is constant within each interval and can be recovered from velocity.
   const a=(r.railSpeed-last.railSpeed)*H;
   updateMax(maxLocal,{heldAcceleration_m_s2:a-r.railAcc});
   const thrustJump=clamp(held,0,cap(c,prev.up))-prev.ledger.thrust;
   const corrected=[thrustJump,0,0,prev.pod*thrustJump];
   for(let j=0;j<4;j++)increments[j]+=dt/2*(prev.rate[j]+corrected[j]+now.rate[j]);
   for(const k of ['Pprop','Pbias','lossFront','lossAft','lossContact','lossHull','lossPost','lossRoll','lossPitch','loss'])
    integral[k]=(integral[k]||0)+dt/2*(prev.ledger[k]+d[k]+(k==='Pprop'?thrustJump*prev.up:0));
   integral.cartRate=(integral.cartRate||0)+dt/2*(prev.cartRate(a)+now.cartRate(a));
  }
  const workRail=(integral.cartRate||0)+now.cartEdge-first.cartEdge;
  const workNet=(integral.Pprop||0)+(integral.Pbias||0)+workRail-(integral.loss||0);
  const diff=now.momentum.map((v,j)=>v-first.momentum[j]-increments[j]);
  defects={surge_Ns:diff[0],heave_Ns:diff[1],roll_Nms:diff[2],pitch_Nms:diff[3],
    energy_J:d.energy-first.ledger.energy-workNet,integratedWork_J:r.work-workNet,rkEnergy_J:r.workError};
  for(const [k,v] of Object.entries(defects))if(Math.abs(v)>(maxPath[k]??-1))maxPathAt[k]=r.t;
  updateMax(maxPath,defects);
  const summary={...d,...point.detail,u:r.u,z:r.height,minGap:r.minGap,roll_deg:r.roll,pitch_deg:r.pitch,
   front_deg:r.front,aftL_deg:r.aftL,aftR_deg:r.aftR,heaveEffective_N:d.fz+point.detail.cartReactionZ,
   rollEffective_Nm:d.rollNet+point.detail.cartReactionRoll};
  if(i>(c.duration-5)*H){tally(tail,summary);tailCount++}
  if(save&&(detail||i%(H/120)===0)){
   const row={...summary,Wprop:integral.Pprop||0,Wbias:integral.Pbias||0,Wrail:workRail,Wloss:integral.loss||0,Wnet:workNet};
   for(const k in defects)row['defect_'+k]=defects[k];
   for(const k in point.residual)row['local_'+k]=point.residual[k];
   save(row);
  }
  prev=now;last=r;ticks++;
 });
 assert.equal(ticks,H*c.duration+1);assert.equal(tailCount,5*H);
 assert.equal(controlTicks.length,c.duration*c.Z);
 const m=result.metrics,tailMean=mean(tail,tailCount),ctrlTail=controlTicks.filter(k=>k.t>=c.duration-5);
 const controller={};
 for(const k of ctrlTail)tally(controller,k);
 assert.equal(m.invalid,false);
 const workRail=integral.cartRate+prev.cartEdge-first.cartEdge;
 const dE=prev.ledger.energy-first.ledger.energy;
 const work={deltaEnergy:dE,propellerRK:m.propWork,cartRK:m.railWork,lossRK:m.dissipated,biasExact:c.bias*((last.roll-initial.roll)*rad),
  netRK:last.work,energyMinusNetRK:dE-last.work,propellerTrap:integral.Pprop,cartTrap:workRail,biasTrap:integral.Pbias,
  lossTrap:integral.loss,lossBreakdownTrap:Object.fromEntries(Object.entries(integral).filter(([k])=>k.startsWith('loss')&&k!=='loss')),
  energyMinusNetTrap:defects.energy_J};
 work.rkComponentsMinusNet=work.propellerRK+work.cartRK+work.biasExact-work.lossRK-work.netRK;
 const observedFraction=controlTicks.map(x=>x.reduced).reduce(add)/controlTicks.length;
 assert.equal(m.netLimitFraction,observedFraction);
 return {H,metrics:m,ticks,counts:result.counts,tailMean,controlTailMean:mean(controller,ctrlTail.length),
  work,minLoss,minThrustMargin,maxLocal,maxPath,maxPathAt,defects,controlTicks};
}

// Only the frozen nominal level, dry, symmetric case. This bisection is separate
// from the user-facing quadratic trim solver. Not a general trim routine.
function dryNominal(){
 const c=defaults,W=c.mass*c.g,Q=c.rho*c.speed**2/2,a=c.frontArm,b=c.rearArm;
 const immersion=c.depth-c.clearance;
 assert(immersion>=c.fadeDepth&&immersion<=c.depth&&c.wingMax*rad*c.slope>=c.cap);
 const front=Q*c.frontArea,rear=Q*c.rearArea,frontMax=front*c.cap,rearMax=rear*c.cap;
 const postDrag=Q*c.strut*immersion/c.depth,frontZero=b*W/(a+b);
 const test=L=>{
  const frontZ=L,aftZ=W-L,DF=front*c.cd0+c.k*L*L/front,DA=rear*c.cd0+c.k*aftZ**2/rear;
  const thrust=DF+DA+postDrag,pitchPod=(c.cg+c.depth-c.podAbove)*thrust;
  const pitchFoil=-(c.cg+c.depth)*(DF+DA),pitchPost=-(c.cg+c.depth/2)*postDrag;
  const horizontal=pitchPod+pitchFoil+pitchPost;
  const moment=a*frontZ-b*aftZ+horizontal;
  return {frontZ,aftZ,DF,DA,thrust,pitchPod,pitchFoil,pitchPost,horizontal,moment};
 };
 const minSlope=a+b-2*c.podAbove*c.k*W/front;
 assert(minSlope>0&&test(0).moment<0&&test(W).moment>0);
 let lo=0,hi=W;
 for(let i=0;i<64;i++){
  const mid=(lo+hi)/2;
  if(test(mid).moment>0)hi=mid;else lo=mid;
 }
 const atLimit=test(frontMax),extrapolated=test((lo+hi)/2);
 assert(atLimit.aftZ<=rearMax&&atLimit.thrust<=cap(c,c.speed));
 return {speed:c.speed,height:c.clearance,W,Q,frontMax,rearMax,postDrag,thrustMax:cap(c,c.speed),
   zeroHorizontalMoment:{frontNeed:frontZero,deficit:frontZero-frontMax,extraMoment:b*W-(a+b)*frontMax},
   explicitArms:{atLimit,extrapolated,deficit:extrapolated.frontZ-frontMax,extraMoment:-atLimit.moment,minSlope}};
}

function exportAudit(dest,native){
 if(!dest||fs.existsSync(dest))throw Error('Specify a new destination directory');
 fs.mkdirSync(dest,{recursive:true});
 const output=(name,value)=>fs.writeFileSync(path.join(dest,name),value,{flag:'wx'});
 function writer(name){
  const fd=fs.openSync(path.join(dest,name),'wx');
  let keys=null,chunk='';
  const flush=()=>{if(chunk){fs.writeFileSync(fd,chunk);chunk=''}};
  return {put(row){
   if(!keys){keys=Object.keys(row);chunk=keys.join(',')+'\n'}
   chunk+=keys.map(k=>{
    if(!Number.isFinite(row[k]))throw Error('Nonfinite CSV '+k);return String(row[k]);
   }).join(',')+'\n';
   if(chunk.length>200000)flush();
  },close(){flush();fs.closeSync(fd)}};
 }
 const rows=[];
 for(const H of [480,960,1920,3840]){
  const csv=H===480||native?writer('R260_H'+H+'_'+(native?'native':'120Hz')+'.csv'):null;
  let result;
  try{result=sweep(H,{save:csv?.put,detail:native})}finally{csv?.close()}
  const {controlTicks,...summary}=result;
  if(H===480||native){
   const log=writer('command_H'+H+'.csv');controlTicks.forEach(log.put);log.close();
  }
  rows.push(summary);
  console.log(H,'max cumulative defects',summary.maxPath);
 }
 output('summary.json',JSON.stringify({engineSHA256,dryNominal:dryNominal(),config:{...defaults,case:'R',validated:false},
  units:'SI, degrees only for fields ending in _deg. H overrides grid frequency in config. Native tail (35,40], command tail [35,40).',
  rows},null,2)+'\n');
}
module.exports={rebuild,local,sweep,control,exportAudit,dryNominal};
if(require.main===module){
 if(process.argv.length>4||process.argv[3]&&process.argv[3]!=='--native')throw Error('node tools/balance.cjs NEW_DIRECTORY [--native]');
 exportAudit(process.argv[2],process.argv[3]==='--native');
}
