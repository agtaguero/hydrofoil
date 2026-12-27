'use strict';
const {spawnSync}=require('node:child_process'),path=require('node:path');
console.log('FoilLab 2.0 RC1 | '+process.version+' | '+process.platform+' '+process.arch+' | no network | physical validation: false');
for(const key of ['baseline','research','independent','trim','trials','factors','packaging','bundle']){
 const t=spawnSync(process.execPath,[path.join(__dirname,key+'.cjs')],{stdio:'inherit',cwd:path.join(__dirname,'..')});
 if(t.status!==0){console.error('FAIL '+key,t.error||t.signal||'');process.exit(1)}
}
console.log('PASS 8 suites. Read results/legacy.json for the separate original-v1 audit. Browser rendering and actual vessel measurements are outside these tests.');
