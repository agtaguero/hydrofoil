'use strict';
const assert=require('node:assert/strict'),vm=require('node:vm'),crypto=require('node:crypto');
const ex=require('../tools/extract.cjs'),src=ex.scripts('research');
const sha=x=>crypto.createHash('sha256').update(x).digest('hex');
assert.equal(sha(ex.mode('classic')),'ee66915be4ca5cf02ac47634ed201a15ba6b777013f48b3e7e88cec31c9e5b05');
for(const [key,digest] of Object.entries(require('../results/R/environment.json').source_sha256)){
 assert.equal(sha(src[key]),digest,key);
 vm.runInThisContext(src[key],{filename:key});
}
const data=require('../results/events-native.json');
for(const {speed,H,native} of data.cases){
 const ref=require('../results/R/R_'+speed.toFixed(2)+'.json'),row=ref.runs.find(x=>x.config.H===H);
 assert.equal(ref.pass,true);assert.equal(ref.validated,false);assert.equal(row.config.validated,false);
 assert.deepEqual(ref.runs.map(x=>x.config.H),RAccuracy.grid);
 assert.equal(ref.pairs.length,5);assert.equal(ref.direct.length,5);
 for(const k of ['firstDry','recontact','first','occupancy','over'])assert.equal(row.metrics[k],native.metrics[k]);
 assert.equal(row.stats.rows,4801);
 assert.equal(row.times.confirmed,native.firstConfirmed);
 assert.equal(row.stats.drySteps,native.dryRuns.filter(x=>x.value).reduce((sum,x)=>sum+x.end-x.begin+1,0));
 assert.equal(row.stats.flightSteps,native.flightRuns.filter(x=>x.value).reduce((sum,x)=>sum+x.end-x.begin+1,0));
 assert.equal(row.edges.length,native.edges.length);
 for(const [i,e] of row.edges.entries())assert.deepEqual([e.step-1,e.step],native.edges[i].interval);
}
const p={case:'R',speed:2.6,H:960,C:20,Z:30,F:60,A:120,duration:5};
const audit=FoilBatch.run({kind:'refine',p});
assert.deepEqual(audit.runs.map(r=>r.config.H),[960,1920,3840]);
assert.deepEqual(audit.runs.map(r=>r.counts),Array(3).fill({C:100,Z:150,F:300,A:600}));
assert(audit.pass);assert.equal(audit.pairs[0].gaps.first,null);assert.equal(audit.pairs[0].edgeGap,null);
for(const bad of [[480,960,1920],[960,1920],[960,1920,7680]])assert.throws(()=>RAccuracy.refine(p,bad));
assert.throws(()=>RAccuracy.refine({...p,H:15360,duration:120}),/300/);
assert.throws(()=>FoilBatch.run({kind:'deep',p}));assert.throws(()=>FoilBatch.run({kind:'deep',p:{case:'F'}}));
const a=RAccuracy.observe({...p,H:120}),b=RAccuracy.observe({...p,H:240});
const diff=x=>RAccuracy.compare(a,{...b,...x});
assert.equal(diff({}).pass,true);
assert.throws(()=>diff({config:{...b.config,C:10}}),/同工况/);
assert.throws(()=>diff({samples:b.samples.slice(1)}),/记录/);
for(const [key,value] of [['t',.001],['pitch',NaN]]){
 const samples=b.samples.slice();samples[1]={...samples[1],[key]:value};assert.throws(()=>diff({samples}));
}
for(const [key,x] of Object.entries({pitch:.3,roll:.3,u:.006,height:.002,minGap:.002})){
 const samples=b.samples.slice();
 samples[0]={...samples[0],[key]:a.samples[0][key]+x};
 const r=diff({samples});assert(!r.pass);assert.equal(r.fields[key].when,0);
}
assert.equal(diff({times:{...b.times,firstDry:1}}).gaps.firstDry,'mismatch');
assert(!diff({edges:[{kind:'dry+',t:1}]}).pass);
assert(!diff({metrics:{...b.metrics,invalid:true}}).pass);
assert(!diff({metrics:{...b.metrics,occupancy:.011}}).pass);
const pair=(from,to)=>RAccuracy.compare({...a,times:{...a.times,first:from}},{...b,times:{...b.times,first:to}});
assert(pair(0,.02).pass);assert(!pair(0,.02001).pass);assert(!pair(0,null).pass);
assert.equal(pair(.02,0).signed.first,-.02);
assert(!RAccuracy.compare({...a,edges:[{kind:'dry+',t:1}]},{...b,edges:[{kind:'dry-',t:1}]}).pass);
assert(!RAccuracy.compare({...a,edges:[{kind:'dry+',t:1}]},{...b,edges:[{kind:'dry+',t:1.1}]}).pass);
console.log('PASS R accuracy | RC2 classic byte identity, 18 independent records, selected grid & mixed clocks, absent/mismatched events, edge sequence, invalid data, time, budget and gate boundaries.');
