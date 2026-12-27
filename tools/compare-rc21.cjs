'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const sha=x=>crypto.createHash('sha256').update(x).digest('hex');
const old=fs.readFileSync(path.join(__dirname,'../results/RC21/FoilLab_2_RC2_1.html'),'utf8');
assert.equal(sha(old),'7b1a3cafb4cfbfe62d99a08a15ad51a64a53af490be0a2b9bbbcd71d83d5678f');
const data=JSON.parse(old.split('<script type="application/json" id="embedded">')[1].split('</script>')[0]);
const ex=require('./extract.cjs'),classic=data.classic.replace('/*THREE_LOCAL*/',()=>data.three),src=ex.scripts('research');
assert(classic===ex.mode('classic'));
const report={rc21:sha(old),rc22:sha(ex.html()),classicBoth:sha(classic),sameResearchScripts:{},simulatedOnly:true};
const bank=Object.fromEntries([...data.research.matchAll(/<script data-fl="([^"]+)">([\s\S]*?)<\/script>/g)].map(m=>m.slice(1)));
for(const k of ['baseline','craft','study','accuracy','batch','pulse','bridge','view3d','trim','trials','plots']){
 assert(src[k+'.js']===bank[k+'.js'],k);report.sameResearchScripts[k]=sha(src[k+'.js']);
}
console.log(JSON.stringify(report,null,2));
