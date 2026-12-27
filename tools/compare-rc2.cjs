// Optional. Provide the original FoilLab_2_RC2.html from RC2 (verified by SHA-256 here).
// No browser or dynamic source from an unverified document is needed.
'use strict';
const fs=require('node:fs'),vm=require('node:vm'),path=require('node:path'),assert=require('node:assert/strict'),crypto=require('node:crypto');
const app=require('./extract.cjs'),sha=s=>crypto.createHash('sha256').update(s).digest('hex');
if(!process.argv[2])throw Error('node tools/compare-rc2.cjs /path/to/FoilLab_2_RC2.html');
const raw=fs.readFileSync(process.argv[2],'utf8');
assert.equal(sha(raw),'7989f95d87a2559e59e610190423150c9c9c26aa473ec7937300d33e3b1f62f5');
const bank=JSON.parse(raw.split('<script type="application/json" id="embedded">')[1].split('</script>')[0]);
const original=bank.classic.replace('/*THREE_LOCAL*/',()=>bank.three);
assert(original===app.mode('classic'));
const old=Object.fromEntries([...bank.research.matchAll(/<script data-fl="([^"]+)">([\s\S]*?)<\/script>/g)].map(m=>m.slice(1)));
const out={rc2:sha(raw),rc22:sha(app.html()),classicBoth:sha(original),equalEmbeddedResearch:{},runs:[],bothValidated:false};
const src=app.scripts('research');
for(const k of ['baseline.js','craft.js','study.js','trim.js','trials.js','view3d.js','bridge.js']){
 assert(src[k]===old[k]);out.equalEmbeddedResearch[k]=sha(old[k]);
 if(['craft.js','study.js'].includes(k))vm.runInThisContext(old[k],{filename:'RC2-'+k});
}
for(const id of ['2.60','2.64','2.80']){
 const table=require('../results/R/R_'+id+'.json');
 for(const {config,metrics,counts} of table.runs){
  const H=config.H,res=Study.run({case:'R',H,speed:+id});
  assert.deepEqual(res.config,config);assert.deepEqual(res.metrics,metrics);assert.deepEqual(res.counts,counts);
  const csv=Study.toCSV(res.samples);
  assert.equal(csv,fs.readFileSync(path.join(__dirname,'..','results','R','common',id+'_H'+H+'.csv'),'utf8'));
  out.runs.push({id,H,rows:res.samples.length,full120HzCsvEqual:true,configMetricsCountsEqual:true,sha256:sha(csv)});
 }
}
console.log(JSON.stringify(out,null,2));
