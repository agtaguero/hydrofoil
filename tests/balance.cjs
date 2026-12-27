'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {rebuild,local,sweep,dryNominal,exportAudit}=require('../tools/balance.cjs');
const {defaults:c,probe}=globalThis.Craft;
const report=require('../results/balance/summary.json');
const rad=Math.PI/180;
const check=(x,y,tol=1e-9)=>assert(Number.isFinite(x)&&Math.abs(x-y)<=tol,x+' vs '+y);
function sample(input={},cmd=0,cfg={}){
 const conf={...c,...cfg},r={height:.1,roll:0,pitch:0,u:0,w:0,rate:0,pitchRate:0,ballast:0,
  railSpeed:0,railAcc:0,front:0,aftL:0,aftR:0,t:0,travel:0,...input};
 const b=rebuild(conf,r,cmd);
 const y=probe(conf,{z:r.height,roll:r.roll*rad,pitch:r.pitch*rad,u:r.u,w:r.w,p:r.rate*rad,q:r.pitchRate*rad},
  {thrust:cmd,b:r.ballast,v:r.railSpeed,a:r.railAcc,angles:[r.front,r.aftL,r.aftR]});
 Object.assign(r,{buoy:y.B,thrust:y.pod,frontForce:y.each[0].fz+y.each[1].fz,aftForce:y.each[2].fz+y.each[3].fz,
  lift:y.wing,energy:y.energy,railPower:y.Prail,podPower:y.Ppod,loss:y.diss,rollAccel:y.dx[6]/rad});
 const obs=local(conf,r,cmd,b);
 for(const delta of Object.values(obs.residual))check(delta,0);
 assert(b.ledger.loss>=-1e-12);
 return {...b.ledger,...obs.detail};
}
// Signs for thrust, reaction, buoyancy, restoring moments, clipped flow and drag.
const staticWet=sample({height:-c.draft},0,{bias:0});
check(staticWet.buoy,c.mass*c.g);check(staticWet.fz,0);check(staticWet.pitchNet,0);check(staticWet.rollNet,0);
assert(sample({height:-.01,roll:1}).rollBuoy<0);
assert(sample({height:-.01,pitch:1}).pitchBuoy<0);
assert.equal(sample({height:0}).buoy,0);assert.equal(sample({height:-1e-3,w:50}).buoy,0);
const zero=sample({u:2.6}),up=sample({u:2.6},1000),post=sample({u:5},1000);
check(up.thrust,76.8);check(post.thrust,0);check(up.pitchNet-zero.pitchNet,.5*up.thrust);
assert(zero.pitchFrontX<0&&zero.pitchPost<0&&zero.lossFront>0&&zero.lossPost>0);
const reverse=sample({height:-.03,u:-1,w:.5,rate:3,pitchRate:-1},25);
assert(reverse.hullX>0&&reverse.lossHull>0&&reverse.postX>0&&reverse.Pprop<0);
const port=sample({u:3,front:4,aftL:6,aftR:4}),star=sample({u:3,front:4,aftL:4,aftR:6});
check(port.rollAft,-star.rollAft);assert(star.rollAft<0&&port.pitchFrontZ>0&&port.pitchAftZ<0);
const right=sample({railAcc:2},0,{bias:0}),left=sample({railAcc:-2},0,{bias:0});
check(right.cartReactionRoll,-left.cartReactionRoll);assert(right.cartReactionRoll<0&&right.railForce>0);
assert(sample({ballast:.05}).rollWeight>0);
const special={height:-.02,roll:8,pitch:-4,u:2.3,w:-.5,rate:13,pitchRate:-6,ballast:-.12,
 railSpeed:.3,railAcc:-5,front:9,aftL:4,aftR:6};
sample(special,30);const absent=sample(special,30,{railMass:0});
check(absent.railForce,0);check(absent.cartReactionRoll,0);check(absent.cartReactionZ,0);
const lifted=sample({height:.51,u:3,w:-.12,front:12});
check(lifted.postX,0);check(lifted.lossFront,0);check(lifted.frontZ,0);
// Independent scalar bisection, with and without horizontal moments.
const dry=dryNominal();
check(dry.zeroHorizontalMoment.deficit,5.1790458857);check(dry.explicitArms.deficit,7.1207371554);
check(dry.explicitArms.extrapolated.moment,0);check(dry.explicitArms.extraMoment,7.4393377596);
assert(dry.frontMax+dry.rearMax>dry.W&&dry.explicitArms.atLimit.thrust<dry.thrustMax);
assert.throws(()=>exportAudit(path.join(__dirname,'../results/balance')),/new destination/);
for(const h of [0,1,500,Infinity,15360.1,75120])assert.throws(()=>sweep(h));
const nominal=sweep(480);
const checkSummary=r=>{
 assert.equal(r.ticks,40*r.H+1);assert.equal(r.metrics.firstDry,null);assert.equal(r.metrics.first,null);
 assert(r.tailMean.minGap<0&&r.tailMean.buoy>14&&r.minLoss>=-1e-12&&r.minThrustMargin>40);
 assert.equal(r.controlTailMean.frontControls,1);assert.equal(r.controlTailMean.reduced,1);
 for(const [name,x] of Object.entries(r.maxLocal))check(x,0,1e-9);
 check(r.maxPath.surge_Ns,0,2e-5);check(r.maxPath.heave_Ns,0,3e-4);
 check(r.maxPath.roll_Nms,0,2e-6);check(r.maxPath.pitch_Nms,0,3e-4);
 check(r.maxPath.energy_J,0,2e-5);check(r.maxPath.rkEnergy_J,0,1e-8);
 check(r.work.rkComponentsMinusNet,0,1e-8);check(r.work.cartTrap,r.work.cartRK,1e-8);
 check(Object.values(r.work.lossBreakdownTrap).reduce((a,b)=>a+b),r.work.lossTrap,1e-8);
};
checkSummary(nominal);
assert.deepEqual(report.rows.map(x=>x.H),[480,960,1920,3840]);
for(const [i,row] of report.rows.entries()){
 checkSummary(row);
 if(i)for(const k of ['surge_Ns','heave_Ns','roll_Nms','pitch_Nms','energy_J'])
  assert(row.maxPath[k]<report.rows[i-1].maxPath[k]/3,k);
}
for(const prop of ['tailMean','controlTailMean','maxLocal','maxPath','work'])
 for(const [k,x] of Object.entries(nominal[prop]))if(typeof x==='number')check(x,report.rows[0][prop][k],1e-8);
for(const [name,n,dt] of [['R260_H480_120Hz.csv',4801,120],['command_H480.csv',400,10]]){
 const txt=fs.readFileSync(path.join(__dirname,'../results/balance/',name),'utf8').trim().split('\n');
 const width=txt.shift().split(',').length;assert.equal(txt.length,n);
 for(const [j,line] of txt.entries()){
  const row=line.split(',');assert.equal(row.length,width);assert(row.every(k=>k!==''&&Number.isFinite(Number(k))));
  check(+row[0],j/dt,0);
 }
}
console.log('PASS nominal R balance | signed inverse dynamics, contact and thrust bounds, rail reactions, independent work/impulse quadratures, dry trim and four archived grids. New H=480 run. No vessel validation.');
