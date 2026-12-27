// Supplemental audit only. The simulation still logs at 120 Hz. The observer sees all endpoints.
// Compare exact common endpoints of each pair, independently from the RAccuracy reducer.
'use strict';
const assert=require('node:assert/strict'),vm=require('node:vm');
const src=require('./extract.cjs').scripts('research');
for(const k of ['craft.js','study.js'])vm.runInThisContext(src[k],{filename:k});
const channels=['roll','pitch','height','u','minGap','lift','w','travel','rate','pitchRate','buoy','ballast'];
const report={scope:'Numerical observations only. No interpolation, no improvement of the 120 Hz record, no physical validation.',
 units:'Same as R_*.json. Times in seconds. Strict window requires H+1 consecutive samples spanning 1 s.',
 samples:0,runs:[],pairs:[]};
function load(config){
 const {duration,H,speed}=config,n=H*duration+1;
 const data=Object.fromEntries(channels.map(k=>[k,new Float64Array(n)]));
 const flags=new Uint8Array(n);
 let i=0,count=0,firstStrict=null,confirmStrict=null;
 const {metrics,counts,samples}=Study.run(config,s=>{
  assert.equal(s.t,i/H);
  for(const key of channels)data[key][i]=s[key];
  flags[i]=+s.dry+2*s.flight+4*s.valid;
  count=i&&s.flight?count+1:0;
  if(count===H+1&&firstStrict===null){firstStrict=(i-H)/H;confirmStrict=i/H}
  i++;
 });
 assert.equal(n,i);report.samples+=n;
 assert.equal(samples.length,4801);assert.deepEqual(counts,{C:400,Z:400,F:400,A:4800});
 for(const [j,row] of samples.entries())for(const key of channels)assert.equal(data[key][j*(H/120)],row[key]);
 const unchanged=metrics.first===firstStrict;
 report.runs.push({speed,H,n,first:metrics.first,firstStrict,confirmStrict,unchanged});
 assert(unchanged);
 return {H,data,n,flags};
}
function compare(speed,a,b,ref){
 const stride=b.H/a.H;
 assert(Number.isInteger(stride));assert.equal(ref.H,a.H);assert.equal(ref.next,b.H);
 const row={speed,H:a.H,next:b.H,n:a.n,disagreeDry:0,disagreeFlight:0,disagreeValidity:0};
 for(let i=0;i<a.n;i++){
  const flag=a.flags[i]^b.flags[i*stride];
  if(flag&1)row.disagreeDry++;
  if(flag&2)row.disagreeFlight++;
  if(flag&4)row.disagreeValidity++;
 }
 for(const key of channels){
  let max=0,at=0,sum=0,logMax=0;
  for(let i=0;i<a.n;i++){
   const delta=Math.abs(a.data[key][i]-b.data[key][i*stride]);
   if(!Number.isFinite(delta))throw Error('nonfinite '+key);
   if(delta>max){max=delta;at=i}
   if(i%(a.H/120)===0&&delta>logMax)logMax=delta;
   sum+=delta*delta;
  }
  assert.equal(logMax,ref.fields[key].max);
  row[key]={max,at:at/a.H,rms:Math.sqrt(sum/a.n),logMax};
 }
 report.pairs.push(row);
}
for(const speed of ['2.60','2.64','2.80']){
 const {runs,pairs,direct}=require('../results/R/R_'+speed+'.json');
 let last,start;
 for(const [i,r] of runs.entries()){
  const next=load(r.config);
  if(i>0)compare(+speed,last,next,pairs[i-1]);else start=next;
  if(i>1)compare(+speed,start,next,direct[i-1]);
  last=next;
 }
}
assert.equal(report.pairs.length,27);assert.equal(report.samples,3628818);
console.log(JSON.stringify(report,null,2));
