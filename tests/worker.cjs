'use strict';
const assert=require('node:assert/strict'),vm=require('node:vm'),{Worker}=require('node:worker_threads');
const {performance}=require('node:perf_hooks'),ex=require('../tools/extract.cjs');
const src=ex.scripts('research');
for(const k of ['baseline','study','craft','accuracy','batch','scenario-craft','dry-trim','sensitivity','jobs'])vm.runInThisContext(src[k+'.js'],{filename:k+'.js'});
const doc={querySelector:name=>({textContent:src[name.split('"')[1]]})};
const source=FoilJobs.code(doc);
const log={runtime:process.version,scope:'Node CPU and worker_threads. Excludes DOM, painting, GPU, browser permissions.',cases:[]};
async function launch(){
 const wrap="const {parentPort}=require('node:worker_threads');global.self=global;self.postMessage=data=>parentPort.postMessage(data);\n"+
 source+"\nparentPort.on('message',data=>self.onmessage({data}));";
 const worker=new Worker(wrap,{eval:true});
 function request(task){
  return new Promise((resolve,reject)=>{
   function fail(e){reject(e)}
   worker.once('error',fail);worker.once('message',data=>{worker.off('error',fail);resolve(data)});
   worker.postMessage(task);
  });
 }
 try{
  for(const [kind,p] of [['run',{case:'R',speed:2.64}],['run',{case:'R',H:1920}],['refine',{case:'R',speed:2.8}],['sweep',{case:'R',H:480}],['replay',{case:'F',H:480}]]){
   const t=performance.now(),res=await request({kind,p}),elapsed=performance.now()-t;
   assert(res.ok);const d=FoilBatch.run({kind,p});
   assert.deepStrictEqual(res.data,d);
   log.cases.push({kind,p,worker_ms:elapsed,equal:true});
  }
  const pDeep={case:'R',speed:2.64,H:480};
  const begin=performance.now();
  const deep=await request({kind:'deep',p:pDeep});
  assert(deep.ok);assert.deepStrictEqual(deep.data,require('../results/R/R_2.64.json'));
  log.cases.push({kind:'deep',p:pDeep,worker_ms:performance.now()-begin,equal:true,reference:'results/R/R_2.64.json'});
  const pStudy={p:{...FoilSensitivity.nominal,slope:5.39,cap:1.05},mode:'matched',refine:true};
  const sc=await request({kind:'sensitivity',p:pStudy});
  assert(sc.ok&&sc.data.pass);assert.equal(sc.data.trial.type,'持续翼航');
  assert.deepEqual(sc.data,FoilSensitivity.compare(pStudy));
  log.scenario={completeThreadEqual:true,id:'slope_cap_3',mode:'matched',refine:true};
  assert(!(await request({kind:'sensitivity',p:{...pStudy,p:{...pStudy.p,xg:15.01}}})).ok);
  for(const a of [{kind:'run',p:{case:'R',H:500}},{kind:'replay',p:{case:'R'}},{kind:'dummy',p:{}}])assert(!(await request(a)).ok);
 }finally{await worker.terminate()}
 // Stubs only for browser Worker constructor, termination, Blob URL lifetime, and races.
 let messages=[],unlinked=[],ws=[];
 const env={document:doc,Blob,URL:{createObjectURL:()=>'blob:'+ws.length,revokeObjectURL:url=>unlinked.push(url)},
 Worker:class {constructor(link){this.link=link;ws.push(this)}postMessage(d){this.d=d}terminate(){this.dead=true}},
 setTimeout:f=>{f();return 1},clearTimeout(){},FoilBatch};
 vm.runInNewContext(src['jobs.js'],env);
 const j=env.FoilJobs.create(x=>messages.push(x));
 const task={kind:'run',p:{case:'R',H:120,duration:5}};
 const a=j.start(task),b=j.start(task);
 assert.equal(await a,null);assert(ws[0].dead);ws[0].onmessage({data:{ok:true,data:'STALE'}});
 assert(j.pending());ws[1].onmessage({data:{ok:true,data:'CURRENT'}});
 assert.equal(await b,'CURRENT');assert(!j.pending());
 const c=j.start(task);j.stop();assert.equal(await c,null);
 const d=j.start(task);ws[3].onerror({});const fallback=await d;assert.deepEqual(fallback,FoilBatch.run(task));
 const e=j.start(task);ws[4].onmessage({data:{ok:false,error:'bad config'}});await assert.rejects(e,/bad config/);
 assert(!j.pending());assert.equal(unlinked.length,5);assert.equal(new Set(unlinked).size,5);assert(ws.every(w=>w.dead));
 log.lifetime={started:5,terminated:5,revoked:5,staleResultIgnored:true,foregroundFallbackEqual:true};
 const p={case:'R',H:480};
 FoilBatch.run({kind:'run',p});const timings=[];
 for(let i=0;i<7;i++){const t=performance.now();const d=FoilBatch.run({kind:'run',p});timings.push(performance.now()-t);assert.equal(d.samples.length,4801)}
 log.defaultR={p,wall_ms:timings,median_ms:timings.slice().sort((a,b)=>a-b)[3]};
 log.result='PASS';
 if(process.argv.includes('--json'))console.log(JSON.stringify(log,null,2));
 else console.log('PASS worker | five full outputs and six-grid reference equal in isolated CPU thread, scenario deep equality, four invalid requests, abort, stale response, worker error, URL cleanup, local fallback. Node only.');
}
launch().catch(e=>{console.error(e);process.exitCode=1});
