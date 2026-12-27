'use strict';
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),assert=require('node:assert/strict'),proc=require('node:child_process');
const root=path.resolve(__dirname,'..');
const read=s=>fs.readFileSync(path.join(root,s),'utf8');
const scripts=['baseline','craft','trim','trials','study'].map(k=>'src/'+k+'.js').concat('evidence/plots.js','src/ui.js');
const page=read('src/shell.html').replace('/*STYLES*/',()=>read('src/style.css')).replace('/*CODE*/',()=>scripts.map(read).join('\n;\n'));
assert(read('FoilLab_2.html')===page,'Rebuild using node tools/build.cjs');
for(let k of scripts.slice(0,-1))require('../'+k);
const index=JSON.parse(read('evidence/index.json'));
let n=0,mid=0;
for(let [name,meta] of Object.entries(index.series)){
 let [fig,label]=name.split('_'),rows=read('evidence/'+name+'.csv').trim().split('\n').slice(1);
 assert.equal(meta.columns,rows.length);assert.equal(PaperCurves[name].length,rows.length);
 const [_,left,right,high,low]=index.axes[fig];
 let last=-1,valid=0;
 rows.forEach((line,i)=>{
  let [f,l,u,x,ymin,ymax,runs,t,v,lower,upper]=line.split(',');
  assert(f===fig&&l===label&&u===index.axes[fig][5]);
  assert(+x>last);last=+x;
  assert(Math.abs(t-(x-left)*40/(right-left))<1e-12);
  assert(Math.abs(lower-(high-(ymax-50)*meta.valuePerPixel))<1e-11);
  assert(Math.abs(upper-(high-(ymin-50)*meta.valuePerPixel))<1e-11);
  const q=PaperCurves[name][i];assert(Math.abs(t-q[0])<.0000051);
  if(+runs===1){
   assert(v!==''&&Math.abs(+v-(+lower+ +upper)/2)<1e-10);
   assert(Math.abs(+v-q[1])<.00000051);mid++;valid++;
  }else{assert(v===''&&q[1]===null)}
  n++;
 });
 assert.equal(valid,meta.valid);
}
assert.equal(n,4279);assert.equal(mid,3561);
assert.throws(()=>Trials.parse(read('evidence/14_on.csv')));
const opts={case:'R',duration:5,H:120};
for(const v of [null,0,'#risk',''])assert.throws(()=>Study.run({...opts,load_id:v}));
assert.throws(()=>Study.run({...opts,validated:true}));
const r=Study.run({...opts,load_id:'unit-example'});assert.equal(r.config.load_id,'unit-example');
assert.deepEqual(Study.run(r.config).metrics,r.metrics);
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'FoilLab-accept-'));
try{
 const folder=path.join(tmp,'case');
 const args=['tools/run.cjs','examples/R.json',folder,'--native','--clocks','--refine'];
 proc.execFileSync(process.execPath,args,{cwd:root});
 const file=f=>fs.readFileSync(path.join(folder,f),'utf8');
 assert(proc.spawnSync(process.execPath,args,{cwd:root}).status!==0);
 const sim=JSON.parse(file('simulation.json'));
 assert.equal(sim.samples.length,4801);
 assert(!sim.config.validated&&sim.metrics.firstDry===null);
 assert.equal(JSON.parse(file('clock_scan.json')).length,8);
 assert(JSON.parse(file('refinement.json')).passedLastTwo);
 const native=file('native.csv').trim().split('\n').slice(1),trace=file('trace_120Hz.csv').trim().split('\n').slice(1);
 assert.equal(native.length,19201);
 for(let j=0;j<native.length;j++){
  assert.equal(Number(native[j].split(',',1)[0]),j/480);
  if(!(j%4))assert.equal(native[j],trace[j/4]);
 }
 const ref=JSON.parse(read('results/research.json')).cases.nominal;
 for(let k of ['peak','meanHeight','meanU','maxPitch','propWork'])
   assert(Math.abs(ref.metrics[k]-sim.metrics[k])<1e-7);
}finally{fs.rmSync(tmp,{recursive:true,force:true})}
console.log('PASS packaging | inline source, 9 figure estimates, 4279 colour columns, 3561 single runs, CLI 19201 native states and 4801 matching common states');
