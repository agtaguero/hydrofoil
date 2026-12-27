// node tools/matrix.cjs NEW_DIR [workers=2] [--all-grids]
// All runs independent, results sorted by design order. The number of CPU workers affects throughput only.
'use strict';
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const {isMainThread,Worker,parentPort,workerData}=require('node:worker_threads');
const S=require('./load-study.cjs');
const design=S.design(),modes=['fixed','matched'];
const cases=design.flatMap(d=>modes.map(mode=>({...d,mode})));
const keys=['t',...S.channels,'valid','dry','flight'];
const write=(name,text)=>fs.writeFileSync(name,text,{flag:'wx'});
function reduceSummary(d){
 const {mode,id,group,p}=d;
 const sim=d.runs[0],m=sim.metrics,t=sim.trim,e=sim.times,v=sim.stats;
 return {id,group,mode,...p,frontArm_m:sim.config.frontArm,rearArm_m:sim.config.rearArm,initPitch_deg:sim.config.initPitch,
  trim:t.ok,status:t.status,frontMargin_N:t.frontMargin,rearMargin_N:t.rearMargin,requiredThrust_N:t.thrust,thrustMargin_N:t.thrustMargin,extraMomentMin_Nm:t.minMoment,
  type:sim.type,invalid:m.invalid,...e,occupancy:m.occupancy,dry_s:v.drySeconds,dryEntries:v.entries,
  peakGap_mm:v.peakMinGap*1e3,peakHeight_mm:v.peakHeight*1e3,tailHeight_mm:m.meanHeight==null?null:m.meanHeight*1000,
  tailSpeed_mps:m.meanU,tailBuoy_N:sim.tail.buoy,tailFront_N:sim.tail.frontForce,tailAft_N:sim.tail.aftForce,tailThrust_N:sim.tail.thrust,
  tailPitch_deg:sim.tail.pitch,tailRollRms_deg:m.rms,rollPeak_deg:m.peak,pitchPeak_deg:m.maxPitch,propWork_J:m.propWork,workErrorMax_J:m.maxWorkError,
  netLimited:m.netLimitFraction,capFraction:m.capFraction,pass:d.pass,
  ...Object.fromEntries(S.channels.map(k=>[k+'_maxVsNominal',d.differences?.[k].max??null]))};
}
function reduceGrid(d,r){
 const row={id:d.id,mode:d.mode,H:r.H,next:r.next,pass:r.pass,flags:r.flags.join(' / '),occupancyDiff:r.occupancyDiff};
 const ms=x=>typeof x==='number'?1000*x:x;
 for(const k of RAccuracy.events)row[k+'_ms']=ms(r.gaps[k]);
 row.transitions_ms=ms(r.edgeGap);
 for(const [key,f] of Object.entries(r.fields)){row[key+'_max']=f.max;row[key+'_rms']=f.rms;row[key+'_at']=f.when}
 return row;
}
function task(d,base,out,full){
 const results=S.levels.map(H=>S.simulate(d.p,d.mode,H)),[a,b,c]=results;
 const checks=[RAccuracy.compare(a,b),RAccuracy.compare(b,c),RAccuracy.compare(a,c)];
 const pass=checks.every(c=>c.pass);
 for(const r of results){
  if(r!==a&&!full)continue;
  const rows=r.samples.map(row=>Object.fromEntries(keys.map(k=>[k,row[k]])));
  write(path.join(out,'traces',d.id+'_'+d.mode+'_'+r.config.H+'.csv'),Study.toCSV(rows));
 }
 return {...d,runs:results.map(S.brief),checks,differences:S.effect(base,a),pass};
}
if(!isMainThread){
 const base=S.simulate(S.nominal,'fixed',480);
 parentPort.on('message',index=>{
  try{parentPort.postMessage({index,result:task(cases[index],base,workerData.out,workerData.full)})}
  catch(err){throw Error(cases[index].id+'/'+cases[index].mode+' '+err.stack)}
 });
}else{
 const start=performance.now();
 const out=process.argv[2],n=Number(process.argv[3]??2),full=process.argv.includes('--all-grids');
 if(!out||fs.existsSync(out)||!Number.isInteger(n)||n<1||n>8)throw Error('node tools/matrix.cjs NEW_DIR [1..8] [--all-grids]');
 fs.mkdirSync(path.join(out,'traces'),{recursive:true});
 const save=(name,text)=>write(path.join(out,name),text);
 const json=(name,value)=>save(name+'.json',JSON.stringify(value,null,2)+'\n');
 const sources=['research/src/craft.js','research/src/study.js','src/accuracy.js','src/dry-trim.js','src/scenario-craft.js','src/sensitivity.js','tools/variant.cjs','tools/matrix.cjs'];
 const hashes=Object.fromEntries(sources.map(k=>[k,crypto.createHash('sha256').update(fs.readFileSync(path.resolve(__dirname,'..',k))).digest('hex')]));
 json('design',{title:'R • nominal 2.60 m/s • numerical screening only',validated:false,values:S.spec,levels:S.levels,
     commonHz:120,traceKeys:keys,modes,scenarioCount:cases.length,design});
 const all=new Array(cases.length);let next=0,done=0;
 function complete(){
  const flat=all.map(reduceSummary),grid=all.flatMap(d=>d.checks.map(r=>reduceGrid(d,r)));
  assert.equal(grid.length,3*cases.length);
  save('runs.csv',Study.toCSV(flat));save('grid.csv',Study.toCSV(grid));
  json('details',all);json('environment',{node:process.version,v8:process.versions.v8,os:os.platform(),release:os.release(),arch:os.arch(),cpu:os.cpus()[0]?.model,
    workers:n,full,wall_ms:performance.now()-start,sha256:hashes,scope:'No browser or measured inputs. Includes file writes.'});
  console.log('COMPLETE',done,'gridPass',all.filter(d=>d.pass).length,'invalid',flat.filter(d=>d.invalid).length);
 }
 for(let j=0;j<n;j++){
  const w=new Worker(__filename,{workerData:{out,full}});
  w.on('message',({index,result})=>{
   all[index]=result;done++;
   if(done%20===0)console.log(done,'/',cases.length);
   if(next<cases.length)w.postMessage(next++);else w.terminate();
   if(done===cases.length)complete();
  });
  w.postMessage(next++);
 }
}
