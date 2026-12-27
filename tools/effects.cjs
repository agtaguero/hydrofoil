// Screening contrasts, not parameter estimates. Effects use equal weights on the specified corners only.
'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const S=require('./load-study.cjs'),out=process.argv[2];
if(!out||fs.existsSync(out))throw Error('node tools/effects.cjs NEW_DIR [MATRIX_DIR]');
const src=path.resolve(process.argv[3]??'results/sensitivity');
const raw=JSON.parse(fs.readFileSync(path.join(src,'details.json'),'utf8'));
assert.equal(raw.length,218);fs.mkdirSync(out);
const save=(name,d)=>fs.writeFileSync(path.join(out,name),d,{flag:'wx'});
const obj=(name,d)=>save(name+'.json',JSON.stringify(d,null,2)+'\n');
const keys=['xf','xr','xg','cap','drag','propulsion'];
const means=rows=>Object.fromEntries(Object.keys(rows[0]).map(k=>[k,rows.reduce((s,r)=>s+r[k],0)/rows.length]));
const diff=(a,b)=>Object.fromEntries(Object.keys(a).map(k=>[k,a[k]-b[k]]));
const metrics=({runs:[a]})=>({gap_mm:1000*a.stats.peakMinGap,tailHeight_mm:1000*a.metrics.meanHeight,tailSpeed_mps:a.metrics.meanU,
 pitch_deg:a.tail.pitch,rollPeak_deg:a.metrics.peak,frontMargin_N:a.trim.frontMargin,thrustMargin_N:a.trim.thrustMargin,
 dry_01:Number(a.times.firstDry!==null),sustained_01:Number(a.type==='持续翼航'),trim_01:Number(a.trim.ok),
 drySeconds:a.stats.drySeconds,occupancy:a.metrics.occupancy,propWork_J:a.metrics.propWork});
const both={},factor=[],pairs=[],single=[],policy=[],summary={};
const matrix=S.design();
for(const mode of ['fixed','matched']){
 const rr=raw.filter(x=>x.mode===mode),index=Object.fromEntries(rr.map(r=>[r.id,r]));
 assert.equal(rr.length,109);
 for(const d of matrix){
  assert.deepEqual(index[d.id].p,d.p);
  const row=index[d.id];assert(row.pass&&row.runs.every(r=>!r.metrics.invalid));
  for(const val of Object.values(metrics(row)))assert(Number.isFinite(val));
 }
 both[mode]=index;
 const cross=rr.filter(x=>x.group==='factorial');
 assert.equal(cross.length,64);
 const pick=(i,hi,r)=>Boolean(Number(r.id.slice(1)) & (1<<i))===hi;
 for(const [i,a] of keys.entries()){
  const one=hi=>means(cross.filter(r=>pick(i,hi,r)).map(metrics));
  factor.push({mode,factor1:a,factor2:'',contrast:'high-low',...diff(one(true),one(false))});
  for(let j=i+1;j<6;j++){
   const two=(hi,hj)=>means(cross.filter(r=>pick(i,hi,r)&&pick(j,hj,r)).map(metrics));
   factor.push({mode,factor1:a,factor2:keys[j],contrast:'difference-in-differences',...diff(diff(two(true,true),two(false,true)),diff(two(true,false),two(false,false)))});
  }
 }
 for(const {key} of S.spec){
  for(const end of ['min','max']){
   const d=index[key+'_'+end];single.push({mode,axis:key,end,value:d.p[key],...diff(metrics(d),metrics(index.N))});
  }
 }
 for(const row of rr.filter(r=>r.group==='pair'&&r.id.endsWith('_0'))){
  const id=row.id.slice(0,-2);
  const [ll,lh,hl,hh]=[0,1,2,3].map(i=>metrics(index[id+'_'+i]));
  pairs.push({mode,pair:id,contrast:'HH-HL-LH+LL',...diff(diff(hh,hl),diff(lh,ll))});
  const [a,b]=id.split('_');
  pairs.push({mode,pair:id,contrast:'HH-H0-0H+00',...diff(diff(hh,metrics(index[a+'_max'])),diff(metrics(index[b+'_max']),metrics(index.N)))});
 }
 const count={};
 for(const r of rr){
  const a=r.runs[0],k=a.type+' / '+a.trim.ok;count[k]=(count[k]??0)+1;
 }
 const all=rr.flatMap(d=>d.checks.map(p=>({...p,id:d.id})));
 const peak=f=>{
  const v=all.filter(r=>typeof f(r)==='number').sort((a,b)=>f(b)-f(a))[0];return v?{value:f(v),id:v.id,H:v.H,next:v.next}:null;
 };
 summary[mode]={count,trimFeasible:rr.filter(x=>x.runs[0].trim.ok).length,firstDry:rr.filter(x=>x.runs[0].times.firstDry!==null).length,
   passed:rr.filter(x=>x.pass).length,maxGrid:Object.fromEntries(Object.keys(RAccuracy.units).map(k=>[k,peak(r=>r.fields[k].max)])),
   maxEvent_s:Object.fromEntries([...RAccuracy.events,'edges'].map(k=>[k,peak(r=>k==='edges'?r.edgeGap:r.gaps[k])])),maxOccupancy:peak(r=>r.occupancyDiff)};
}
for(const d of matrix){
 const a=both.fixed[d.id],b=both.matched[d.id];assert.deepEqual(a.runs[0].trim,b.runs[0].trim);
 policy.push({id:d.id,fixed:a.runs[0].type,matched:b.runs[0].type,...diff(metrics(b),metrics(a))});
}
summary.policyDifferent=policy.filter(p=>p.fixed!==p.matched).length;
summary.advisory='Equal-weight finite contrasts, not empirical calibration or probabilities. *_01 are fractions/indicator differences.';
for(const [name,rows] of Object.entries({single,pairs,factorial:factor,matchedMinusFixed:policy}))save(name+'.csv',Study.toCSV(rows));
obj('summary',summary);
console.log('PASS effect tables',single.length,pairs.length,factor.length,policy.length);
