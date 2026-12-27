'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict'),path=require('node:path'),crypto=require('node:crypto');
const ex=require('../tools/extract.cjs'),src=ex.scripts('research'),hash=v=>crypto.createHash('sha256').update(v).digest('hex');
const digest=require('../results/sensitivity/environment.json').sha256;
for(const [k,h] of Object.entries(digest))assert.equal(hash(fs.readFileSync(path.join(__dirname,'..',k))),h,k);
for(const key of ['craft','study','accuracy','scenario-craft','dry-trim','sensitivity','scenario-data'])vm.runInThisContext(src[key+'.js'],{filename:key+'.js'});
const S=FoilSensitivity,a=S.nominal;
assert.equal(FoilCatalog.catalog.length,218);
const records=require('../results/sensitivity/details.json'),ids=S.design();
for(const pair of records){
 const d=ids.find(x=>x.id===pair.id),v=FoilCatalog.catalog.find(x=>x.id===pair.id&&x.mode===pair.mode);
 assert.deepEqual(d.p,pair.p);assert.equal(pair.runs[0].trim.frontMargin,v.margin);
 assert.deepEqual(DryTrim.solve(S.config(d.p,pair.mode,480)),pair.runs[0].trim);
 assert.equal(v.type,pair.runs[0].type);assert.equal(v.pass,true);
 assert.deepEqual(pair.runs.map(x=>x.config.H),[480,960,1920]);
 assert(pair.runs.every(x=>x.metrics.invalid===false&&x.config.validated===false));
}
let rejected=0;
function reject(f){assert.throws(f);rejected++}
for(const k of S.spec){
 for(const value of [k.min,k.max])S.config({...a,[k.key]:value},'fixed',480);
 for(const value of [k.min-1e-7,k.max+1e-7,'',false,null,'0',NaN,Infinity,-Infinity,undefined])
  reject(()=>S.config({...a,[k.key]:value},'fixed',480));
}
for(const value of [{},null,[],{...a,speed:2.8},{...a,H:120}])reject(()=>S.validate(value));
for(const mode of ['',true,'R','calibrated'])reject(()=>S.config(a,mode,480));
for(const H of [0,-1,240,480.1,'480',30720])reject(()=>S.config(a,'fixed',H));
const p={p:a,mode:'fixed',refine:false};
for(const extra of [{refine:1},{validated:true},{p:{...a,cap:0}},{speed:2.8}])reject(()=>S.compare({...p,...extra}));
for(const key of ['N','xg_min','xr_max','cap_max','slope_cap_3','thrust0_cutoff_0','F03']){
 const d=records.find(x=>x.mode==='fixed'&&x.id===key),s=S.simulate(d.p,d.mode,480);
 assert.deepEqual(JSON.parse(JSON.stringify(S.brief(s))),d.runs[0]);
 if(key==='N')assert.equal(s.type,'未离水');
 if(key==='cap_max'){assert(s.trim.ok);assert.equal(s.type,'未离水')}
 if(key==='slope_cap_3')assert.equal(s.type,'持续翼航');
 if(key==='xg_min'){assert.equal(s.type,'离水后回触');assert(s.times.recontact>s.times.firstDry)}
 if(key==='thrust0_cutoff_0')assert(s.trim.thrustMargin<0&&s.metrics.meanU<2.5);
}
const fine=require('../results/sensitivity/deep.json');
assert.equal(fine.pass,20);
for(const d of fine.results){
 assert.deepEqual(d.runs.map(x=>x.config.H),RAccuracy.grid);
 assert.equal(d.pass,true);assert.equal(d.direct.length,5);assert.equal(d.pairs.length,5);
}
console.log('PASS scenarios | '+rejected+' boundary rejections, 20 endpoints, 218 catalog checks, seven archived runs checked against embedded scripts, 20 six-grid reruns on record.');
