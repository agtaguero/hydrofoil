// RC2 discrete contact and flight audit. Run from package with
// node tests/event-independent.cjs [--json]. No rendering, bridge or Study code.
// Reclassifies endpoint observations. This is not an independent dynamics solver.
'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),crypto=require('node:crypto');
const engine=require.resolve('../research/src/craft.js');
const sha256=crypto.createHash('sha256').update(fs.readFileSync(engine)).digest('hex');
assert.equal(sha256,'c8d62fec85d74fd91deb5038909f097b82010499a579da54567858d20a5e54b8');
require(engine);
const {defaults,run}=globalThis.Craft;
const rates=[480,960,1920,3840,7680,15360],speeds=[2.60,2.64,2.80],recordHz=120;
const {abs,min,max}=Math;
function close(x,y,tol,label){
  if(!(abs(x-y)<=tol))throw Error(label+' differs: '+x+' vs '+y);
}
// Inclusive integer runs avoid rounding run lengths and attributing t=0 to the tail.
function append(runs,k,value,gap){
  let r=runs.at(-1);
  if(!r||r.value!==value){
    r={value,begin:k,end:k,minGap:gap,maxGap:gap,kMin:k,kMax:k};
    runs.push(r);
  }
  r.end=k;
  if(gap<r.minGap){r.minGap=gap;r.kMin=k}
  if(gap>r.maxGap){r.maxGap=gap;r.kMax=k}
}
function classifier(c,hz,check){
  const n=c.duration*hz,L=5*hz,rad=Math.PI/180;
  const minHeight=min(.06,.6*c.clearance),minLift=.8*c.mass*c.g;
  const dryRuns=[],flightRuns=[],edges=[];
  let k=0,over=null,limitCause=null,prior=null,priorDry=false,priorFlight=false;
  let peak=-1,tpeak=0,maxPitch=0,sumSq=0,sumH=0,sumU=0,wet=0,air=0;
  let gapError=0,liftError=0,closestGap=Infinity,negativeGapZeroBuoy=0,zeroGap=0;
  let previousGap=null;
  function add(row){
    const {t,roll,pitch,height,u,frontForce,aftForce}=row;
    if(t!==k/hz)throw Error('nonuniform time at tick '+k);
    // The minimum over the four independent signs is available in closed form.
    const r=abs(roll),p=abs(pitch);
    const gap=height-rad*(c.waterX*p+c.waterY*r);
    const lift=frontForce+aftForce;
    if(!Number.isFinite(gap)||!Number.isFinite(lift)||!Number.isFinite(u))throw Error('invalid state at tick '+k);
    const dry=gap>0;
    const crossing=over===null&&(r>20||p>12);
    if(crossing){over=t;limitCause=r>20?'横摇超过 20°':'纵摇超过 12°'}
    const valid=over===null,flight=valid&&dry&&height>minHeight&&lift>minLift&&r<20;
    if(check){
      gapError=max(gapError,abs(gap-row.minGap));
      liftError=max(liftError,abs(lift-row.lift));
      if(dry!==row.dry||valid!==row.valid||flight!==row.flight)throw Error('state flag differs at tick '+k);
      if(dry&&row.buoy!==0)throw Error('dry with hull support at tick '+k);
      if(gap<0&&row.buoy===0)negativeGapZeroBuoy++;
    }
    if(gap===0)zeroGap++;
    closestGap=min(closestGap,abs(gap));
    if(r>peak){peak=r;tpeak=t}
    maxPitch=max(maxPitch,p);
    if(k>n-L){
      sumU+=u;sumH+=height;sumSq+=r*r;
      if(!dry)wet++;
      if(flight)air++;
    }
    if(k&&(dry!==priorDry||flight!==priorFlight||crossing)){
      // Bracket on the discrete trajectory; no interpolation and no root claim.
      const describe=(x,g)=>({t:x.t,minGap:g,heightExcess:x.height-minHeight,
        liftExcess:x.frontForce+x.aftForce-minLift,rollMargin:20-abs(x.roll),pitchMargin:12-abs(x.pitch)});
      const transitions=[];
      if(dry!==priorDry)transitions.push(dry?'dry':'wet');
      if(flight!==priorFlight)transitions.push(flight?'flight':'endFlight');
      if(crossing)transitions.push('invalid');
      edges.push({transitions,interval:[k-1,k],left:describe(prior,previousGap),right:describe(row,gap)});
    }
    append(dryRuns,k,dry,gap);
    append(flightRuns,k,flight,gap);
    prior=row;previousGap=gap;priorDry=dry;priorFlight=flight;k++;
  }
  function finish(){
    assert.equal(k,n+1);
    assert.equal(dryRuns[0].value,false,'test matrix must start with hull contact');
    assert(gapError<=2e-15&&liftError<=2e-12,'gap or lift precision');
    const invalid=over!==null;
    const beforeLimit=r=>!invalid||r.begin/hz<over;
    const dry=dryRuns.filter(r=>r.value),back=dryRuns.filter(r=>!r.value&&r.begin>0);
    const qualified=flightRuns.find(r=>r.value&&r.end-r.begin+1>=hz);
    const firstOf=runs=>{const a=runs.find(beforeLimit);return a?a.begin/hz:null};
    const metrics={firstDry:firstOf(dry),recontact:firstOf(back),first:qualified?qualified.begin/hz:null,
      over,limitCause,invalid,peak,tpeak,maxPitch,occupancy:air/L,wetFraction:wet/L,
      rms:invalid?null:Math.sqrt(sumSq/L),meanHeight:invalid?null:sumH/L,meanU:invalid?null:sumU/L};
    const counts={observations:k,dryOnsets:dry.length,recontacts:back.length,
      validRecontacts:back.filter(beforeLimit).length,flightOnsets:flightRuns.filter(r=>r.value).length,
      sustainedRuns:flightRuns.filter(r=>r.value&&r.end-r.begin+1>=hz).length,
      tailWet:wet,tailFlight:air,tailTotal:L,zeroGap};
    const result={hz,metrics,counts,closestGap,firstConfirmed:qualified?(qualified.begin+hz-1)/hz:null,
      dryRuns,flightRuns,edges};
    if(check)result.crossChecks={gapError,liftError,negativeGapZeroBuoy};
    return result;
  }
  return {add,finish};
}
// This synthetic fixture only exercises the independent observer, never Craft.run.
// It creates two one-tick dry spells, one entire 480-sample hold, and an overrun
// in between public samples. Equality on the thresholds is tested deliberately.
function boundaryFixture(){
  const c={...defaults,H:480,duration:5},a=classifier(c,c.H,false),b=classifier(c,120,false);
  for(let k=0;k<=c.duration*c.H;k++){
    const row={t:k/c.H,u:0,height:[0,2,4,485].includes(k)?0:k===487 ? .06 : .1,
      roll:k===3?20:0,pitch:k===489?12:k===490?12.0001:0,
      frontForce:k===488 ? .8*c.mass*c.g : 400,aftForce:0};
    a.add(row);if(k%4===0)b.add(row);
  }
  const native=a.finish(),public120=b.finish();
  assert.equal(native.metrics.firstDry,1/480);
  assert.equal(native.metrics.recontact,2/480);
  assert.equal(native.metrics.first,5/480);
  assert.equal(native.firstConfirmed,484/480);
  assert.equal(native.metrics.over,490/480);
  assert.equal(native.metrics.rms,null);
  assert.equal(native.counts.tailFlight,483);
  assert.equal(native.counts.recontacts,3);
  assert.equal(public120.metrics.over,null);
  assert.equal(public120.metrics.firstDry,8/480);
  assert.equal(public120.metrics.recontact,null);
  return {synthetic:true,native:native.metrics,public120:public120.metrics};
}
// Additional observable extrema, computed without internal stage data.
function aux(c){
  let E0,prior,n=0,clipped=0;
  const out={minDiss:Infinity,minDet:Infinity,maxWorkError:0,workError:0,maxSpeed:0,maxAcc:0,maxB:0,
    maxAngle:-Infinity,minAngle:Infinity,maxDiff:0,maxSlew:0};
  const names=['front','aftL','aftR'];
  function add(r){
    if(!n){
      E0=r.energy;
      out.minAngle=min(r.front,r.aftL,r.aftR);
      out.maxAngle=max(r.front,r.aftL,r.aftR);
    }
    const b=r.ballast,v=r.railSpeed,a=r.railAcc,phi=r.roll*(Math.PI/180);
    const Y=b*Math.cos(phi)+c.railH*Math.sin(phi);
    const det=c.mass*(1+c.added)*(c.ix+c.railMass*(b*b+c.railH*c.railH))-(c.railMass*Y)**2;
    out.minDet=min(out.minDet,det);
    out.minDiss=min(out.minDiss,r.loss);
    out.workError=(r.energy-E0)-r.work;
    out.maxWorkError=max(out.maxWorkError,abs(out.workError));
    if(n++){
      if(r.capCount>0)clipped++;
      out.maxSpeed=max(out.maxSpeed,abs(v));
      out.maxAcc=max(out.maxAcc,abs(a));
      out.maxB=max(out.maxB,abs(b));
      // Exact turning point of a quadratic slider inside this native interval.
      if(v*prior.railSpeed<0&&a)out.maxB=max(out.maxB,abs(b-.5*v*v/a));
      out.maxDiff=max(out.maxDiff,abs(r.aftL-r.aftR));
      for(const key of names){
        out.maxAngle=max(out.maxAngle,r[key]);out.minAngle=min(out.minAngle,r[key]);
        out.maxSlew=max(out.maxSlew,abs(r[key]-prior[key])*c.H);
      }
    }
    prior=r;
  }
  return {add,finish:()=>({...out,capFraction:clipped/(n-1)})};
}
function compare(native,pub){
  const sampleStride=native.hz/pub.hz;
  const snappings=[];
  for(const e of native.edges){
    const k=e.interval[1],j=Math.ceil(k/sampleStride);
    const tag=runs=>runs.find(r=>r.begin<=j&&j<=r.end).value;
    const dry=tag(pub.dryRuns),flight=tag(pub.flightRuns);
    const holds={dry,wet:!dry,flight,endFlight:!flight,invalid:pub.metrics.over!==null&&j/pub.hz>=pub.metrics.over};
    snappings.push({k,j,lag:(j*sampleStride-k)/native.hz,changedAgain:e.transitions.filter(t=>!holds[t])});
  }
  const entirelyMissed=runs=>runs.filter(r=>Math.ceil(r.begin/sampleStride)>Math.floor(r.end/sampleStride))
    .map(r=>[r.begin,r.end,r.value]);
  const delta={};
  for(const key of ['firstDry','recontact','first','over','tpeak','peak','occupancy','wetFraction']){
    const a=native.metrics[key],b=pub.metrics[key];
    delta[key]=a===null||b===null?null:b-a;
  }
  return {delta,snappings,missedDryOrWet:entirelyMissed(native.dryRuns),
    missedFlightOrNot:entirelyMissed(native.flightRuns)};
}
function audit(speed,H){
  const c={...defaults,H,speed,duration:40},observer=classifier(c,H,true),extra=aux(c);
  const retained=[];
  let k=0;
  const source=run({speed,H,duration:40},row=>{
    observer.add(row);extra.add(row);
    if(k++%(H/recordHz)===0)retained.push(row);
  });
  const native=observer.finish(),otherMetrics=extra.finish(),pub=classifier(c,recordHz,false);
  for(const [key,v] of Object.entries(c))assert.equal(source.config[key],v,key);
  assert.equal(source.config.case,'R');assert.equal(source.config.validated,false);
  for(const key of ['C','Z','F','A'])assert.equal(source.counts[key],c.duration*c[key],key);
  assert.equal(source.samples.length,c.duration*recordHz+1);
  assert.deepEqual(retained,source.samples);
  for(const row of source.samples)pub.add(row);
  const public120=pub.finish();
  for(const [key,value] of Object.entries({...native.metrics,...otherMetrics})){
    const actual=source.metrics[key];
    if(typeof value==='number'&&['maxSlew','minDet','maxB'].includes(key))
      close(value,actual,key==='maxSlew'?1e-9:1e-12,key);
    else assert.equal(value,actual,key);
  }
  return {speed,H,counts:source.counts,native,otherMetrics,public120,comparison:compare(native,public120)};
}
const report={
  schema:'RC2-native-events-v1',engineSHA256:sha256,node:process.version,validatedOnBoat:false,
  defaults,speeds,rates,duration:40,recordHz,
  conventions:{
    units:'SI except roll, pitch and wing angles in degrees. speed is a target. gap in m. lift in N.',
    runs:'Inclusive observation indices [begin,end] at the listed hz, including initial sample. value=true means dry or flight respectively. kMin and kMax locate minimum and maximum signed gap.',
    edges:'Adjacent endpoints, not a continuous root guarantee. Every interval uses local integer indices. t in seconds.',
    flight:'Instantaneous predicate, before any overrun. first is the beginning of the first run of hz true samples (span 1-1/hz s). firstConfirmed is its last required sample.',
    public120:'Reclassified from 120 Hz endpoint states without using stored dry, valid or flight. Such flags may preserve an earlier hidden exceedance.',
    comparison:'delta = public120 minus native, null if either absent. k native transition tick, j next or equal public index, lag in s. Missed runs contain no public instant.',
    tail:'Last 5 seconds on (35,40]. Counts include all geometric events. Valid recontacts stop at the first overrun.',
    scope:'Tests row-derived events, timing, selected extrema and counters. No independent integration, force validation, identification, or bound between steps. Synthetic fixture is separate.'
  },fixture:boundaryFixture(),cases:[]
};
for(const speed of speeds)for(const H of rates)report.cases.push(audit(speed,H));
assert.equal(report.cases.length,18);
if(process.argv.includes('--json'))console.log(JSON.stringify(report,null,2));
else{
  console.log('PASS RC2 event audit | 18 runs | '+report.cases.reduce((n,c)=>n+c.native.counts.observations,0)+' native observations');
  console.log('speed H dryOnsets recontacts firstDry recontact first over wetFraction occupancy lostDryOrWetRuns');
  for(const {speed,H,native,comparison} of report.cases){
    const {firstDry,recontact,first,over,wetFraction,occupancy}=native.metrics;
    console.log(speed,H,native.counts.dryOnsets,native.counts.recontacts,firstDry,recontact,first,over,wetFraction,occupancy,comparison.missedDryOrWet.length);
  }
}
