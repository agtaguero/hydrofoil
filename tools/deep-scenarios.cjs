// Extra resolution on diagnostics, including hard cases identified in the 3-grid matrix.
'use strict';
const {isMainThread,Worker,parentPort,workerData}=require('node:worker_threads'),assert=require('node:assert/strict');
const S=require('./load-study.cjs');
const chosen=['N','xr_max','xg_min','cap_max','slope_cap_3','thrust0_cutoff_0','F03','F09','F35','F63'];
const tests=chosen.flatMap(id=>['fixed','matched'].map(mode=>({id,mode})));
if(!isMainThread){
 const matrix=require('../results/sensitivity/details.json');
 const list=[];
 for(let i=workerData;i<tests.length;i+=3){
  const {id,mode}=tests[i],d=matrix.find(x=>x.id===id&&x.mode===mode);
  const runs=[],pairs=[],direct=[];
  let first,last;
  for(const H of RAccuracy.grid){
   const sim=S.simulate(d.p,mode,H);runs.push(S.brief(sim));
   if(first){pairs.push(RAccuracy.compare(last,sim));direct.push(RAccuracy.compare(first,sim))}else first=sim;
   last=sim;
  }
  assert.deepStrictEqual(JSON.parse(JSON.stringify(runs.slice(0,3))),d.runs);
  const pass=[...pairs,...direct].every(p=>p.pass);
  list.push({id,mode,runs,pairs,direct,pass});
 }
 parentPort.postMessage(list);
}else{
 const jobs=[0,1,2].map(workerData=>new Promise((resolve,reject)=>{
  const w=new Worker(__filename,{workerData});w.once('message',resolve);w.once('error',reject);
 }));
 Promise.all(jobs).then(lists=>{
  const rows=lists.flat();assert.equal(rows.length,tests.length);
  const results=tests.map(({id,mode})=>rows.find(r=>r.id===id&&r.mode===mode));
  console.log(JSON.stringify({validated:false,chosen,grid:RAccuracy.grid,pass:results.filter(r=>r.pass).length,results},null,2));
 }).catch(e=>{console.error(e);process.exitCode=1});
}
