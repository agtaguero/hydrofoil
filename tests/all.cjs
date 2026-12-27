'use strict';
const path=require('node:path'),{spawnSync}=require('node:child_process');
const root=path.resolve(__dirname,'..');
const checks=['integrity','classic','classic-ui','bridge','view3d','switch','research-ui','worker','accuracy','event-independent','dry-trim','balance','geometry22','scenarios'];
console.log('FoilLab RC2.2 | '+process.platform+' '+process.arch+' '+process.version+' | headless verification only');
for(const k of [...checks,...(process.argv.includes('--full')?['original-research']:[])]){
 const p=spawnSync(process.execPath,[k==='original-research'?'research/tests/all.cjs':'tests/'+k+'.cjs'],{cwd:root,encoding:'utf8'});
 if(p.stdout)process.stdout.write(p.stdout);
 if(p.stderr)process.stderr.write(p.stderr);
 if(p.status!==0){console.error('FAILED',k,p.error||p.signal||'');process.exit(1)}
}
console.log('PASS '+checks.length+' RC2.2 suites'+(process.argv.includes('--full')?' and 8 RC1 suites':'')+'. Browser, device performance and hydrodynamic validation remain open.');
