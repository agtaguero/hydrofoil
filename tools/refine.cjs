// Reproduce from the exact browser bundle (pure JS, no renderer, network or external dependencies).
'use strict';
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),sha=require('node:crypto'),os=require('node:os');
const assert=require('node:assert/strict');
const src=require('./extract.cjs').scripts('research'),fingerprints={};
for(const k of ['baseline.js','craft.js','study.js','accuracy.js','batch.js']){
 fingerprints[k]=sha.createHash('sha256').update(src[k]).digest('hex');
 const sub=['baseline.js','craft.js','study.js'].includes(k)?'research/src':'src';
 assert(src[k]===fs.readFileSync(path.resolve(__dirname,'..',sub,k),'utf8'));
 vm.runInThisContext(src[k],{filename:k});
}
const out=process.argv[2];
if(!out||fs.existsSync(out))throw Error('请指定一个尚不存在的输出目录，保护已有基准。');
fs.mkdirSync(path.join(out,'common'),{recursive:true});
const write=(file,text)=>fs.writeFileSync(path.join(out,file),text,{flag:'wx'});
const json=(name,value)=>write(name+'.json',JSON.stringify(value,null,2)+'\n');
const table=[],pairs=[],cfg={case:'R',H:480,C:10,Z:10,F:10,A:120,duration:40,scheme:'rk4'};
const timings=[];
for(const speed of [2.60,2.64,2.80]){
 const id=speed.toFixed(2),t=performance.now();
 const audit=RAccuracy.refine({...cfg,speed},RAccuracy.grid,sim=>{
  const {config:{H},samples,metrics:m,stats,counts,type,times}=sim;
  write('common/'+id+'_H'+H+'.csv',Study.toCSV(samples));
  table.push({speed,H,...times,occupancy:m.occupancy,type,invalid:m.invalid,...stats,...counts,
   nEdges:sim.edges.length,edgeSequence:sim.edges.map(e=>e.kind).join(' '),dry_s:stats.drySteps/H,
   qualifying_s:stats.flightSteps/H,maxBlock_s:stats.longest/H,limitFraction:m.netLimitFraction,capFraction:m.capFraction,
   meanU:m.meanU,meanHeight:m.meanHeight,rollRms:m.rms});
 });
 json('R_'+id,audit);
 for(const [name,series] of [['adjacent',audit.pairs],['base',audit.direct.slice(1)]]){
  for(const p of series){
   const row={speed,H:p.H,next:p.next,comparison:name,occupancy_diff:p.occupancyDiff,pass:p.pass,flags:p.flags.join(' / ')};
   const ms=x=>typeof x==='number'?1000*x:x;
   for(const k of RAccuracy.events){row[k+'_ms']=ms(p.gaps[k]);row[k+'_signed_ms']=ms(p.signed[k])}
   row.edgeMax_ms=ms(p.edgeGap);
   for(const [k,f] of Object.entries(p.fields)){
    row[k+'_max']=f.max;row[k+'_rms']=f.rms;row[k+'_at']=f.when;row[k+'_order']=f.order??null;
   }
   pairs.push(row);
  }
 }
 timings.push({speed,wall_ms:performance.now()-t});
 console.log(id+' m/s','H (Hz)',audit.runs.map(x=>x.config.H).join('/'),'all comparisons',audit.pass);
}
assert.equal(table.length,18);assert.equal(pairs.length,27);
write('runs.csv',Study.toCSV(table));write('pairs.csv',Study.toCSV(pairs));
json('environment',{platform:process.platform,release:os.release(),arch:process.arch,cpu:os.cpus()[0]?.model,
 node:process.version,v8:process.versions.v8,js:'IEEE 754 binary64',source_sha256:fingerprints,
 timings,scope:'Node CPU including CSV and JSON writes. No browser or GPU.',grid:RAccuracy.grid,config:cfg,speeds:[2.60,2.64,2.80]});
if(pairs.some(r=>!r.pass))process.exitCode=1;
