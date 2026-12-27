'use strict';
const fs=require('node:fs'),path=require('node:path');
const {build}=require('./build.cjs');
if(process.argv.length!==3)throw Error('node tools/offline.cjs NEW_DIRECTORY');
const html=build(),out=process.argv[2];
const bank=JSON.parse(html.split('<script type="application/json" id="embedded">')[1].split('</script>')[0]);
fs.mkdirSync(out);
for(const k of ['classic','research','integrated']){
 const page=k==='integrated'?html:bank[k].replace('/*THREE_LOCAL*/',()=>bank.three);
 fs.writeFileSync(path.join(out,k+'.html'),page,{flag:'wx'});
}
console.log('Three offline entry points built in '+out);
