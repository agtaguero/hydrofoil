'use strict';
const fs=require('node:fs'), path=require('node:path');
for(const k of ['craft','baseline','study','trim'])require('../src/'+k+'.js');
if(process.argv.length<4){
 console.error('node tools/run.cjs CONFIG.json OUTPUT_DIR [--native] [--refine] [--clocks]');
 process.exit(2);
}
const [src,out,...flags]=process.argv.slice(2);
for(const k of flags)if(!['--native','--refine','--clocks'].includes(k))throw Error('未知选项 '+k);
const config=JSON.parse(fs.readFileSync(src,'utf8'));
if(fs.existsSync(out))throw Error('请提供新的输出目录');
fs.mkdirSync(out,{recursive:true});
const save=(name,x)=>fs.writeFileSync(path.join(out,name),typeof x==='string'?x:JSON.stringify(x,null,2)+'\n',{flag:'wx'});
let native,heading=true,part=[];
if(flags.includes('--native'))native=fs.openSync(path.join(out,'native.csv'),'wx');
function flush(){
 if(!part.length)return;
 const csv=Study.toCSV(part);fs.writeFileSync(native,heading?csv:csv.slice(csv.indexOf('\n')+1));
 part=[];heading=false;
}
let r;
try{
 r=Study.run(config,native===undefined?null:s=>{part.push(s);if(part.length>=4096)flush()});
 if(native!==undefined)flush();
}finally{if(native!==undefined)fs.closeSync(native)}
save('simulation.json',r);
save('trace_120Hz.csv',Study.toCSV(r.samples));
if(flags.includes('--refine'))save('refinement.json',Study.refine(config));
if(flags.includes('--clocks')) save('clock_scan.json',Study.clocks(config,config.H));
console.log(Study.type(r.metrics),r.metrics);
