/* Both the offline interface and the CLI call exactly these routines. */
(() => {
'use strict';
const TOL=Object.freeze({roll:.2,height:.001,first:.02,speed:.005,occupancy:.01});
const legend=Object.freeze({F:'仅后翼 · 偏载 1 mm',P:'双 PID · 偏载 8 mm',R:'论文艇 · 假设模型'});
const isR=p=>p.case==='R';
function run(options,callback){
  if(!Object.hasOwn(legend,options.case))throw Error('工况仅支持 F、P 或 R');
  const {case:tag,validated,load_id,...p}=options;
  if(isR(options)){
    if(validated!==undefined&&validated!==false)throw Error('不能把未验证模型指定为已验证');
    if(load_id!==undefined&&(typeof load_id!=='string'||load_id!==load_id.trim()||!/^[\p{L}\p{N}_][\p{L}\p{N}_.:@+\/ -]{0,95}$/u.test(load_id)))throw Error('装载编号格式不正确');
    const result=Craft.run(p,callback);
    if(load_id!==undefined)result.config.load_id=load_id;
    return result;
  }
  for(const k of Object.keys(p))if(!['H','C','Z','A','F','duration','offset','throttle','mass'].includes(k)||(k==='mass'&&p.mass!==12))
    throw Error('基线配置未定义此输入 '+k);
  if((p.duration??20)<5)throw Error('对照需至少 5 s');
  return Baseline.run(options,callback);
}
function type(m){
  if(m.invalid||m.over!=null)return '超界';
  if(m.first===null)return '未形成翼航';
  return m.occupancy>=.9?'持续翼航':'末窗未稳定';
}
function diff(a,b){
 const fields={};
 if(a.samples.length!==b.samples.length||a.samples.length<2)throw Error('时长不同或无轨迹');
 for(const key of ['roll','height','u','pitch']){
   let sq=0,peak=0,when=0;
   for(let j=1;j<a.samples.length;j++){
     const x=a.samples[j],y=b.samples[j];
     if(x.t!==y.t)throw Error('不同步的记录');
     const d=Math.abs(x[key]-y[key]);if(d>peak){peak=d;when=x.t}
     sq+=d*d;
   }
   fields[key]={max:peak,rms:Math.sqrt(sq/(a.samples.length-1)),when};
 }
 const ma=a.metrics,mb=b.metrics;
 const gap=k=>ma[k]==null&&mb[k]==null?null:ma[k]==null||mb[k]==null?'mismatch':Math.abs(ma[k]-mb[k]);
 const firstGap=gap('first'),dryGap=gap('firstDry'),recontactGap=gap('recontact');
 const flags=[];
 if(type(ma)!==type(mb)||ma.invalid||mb.invalid)flags.push('分类不一致或超界');
 if([firstGap,dryGap,recontactGap].some(v=>v==='mismatch'||(v!=null&&v>TOL.first)))flags.push('事件');
 if(Math.abs(ma.occupancy-mb.occupancy)>TOL.occupancy)flags.push('翼航占比');
 if(fields.roll.max>TOL.roll)flags.push('横摇');
 if(fields.height.max>TOL.height)flags.push('净空');
 if(fields.u.max>TOL.speed)flags.push('速度');
 return {H:a.config.H,next:b.config.H,...fields,firstGap,dryGap,recontactGap,pass:!flags.length,flags};
}
function refine(options,grid=isR(options)?[120,240,480,960,1920]:[120,240,480,960,1920,3840,7680,15360]){
 if(grid.length<3||grid.some((h,k)=>k>0&&h!==2*grid[k-1]))throw Error('需连续二倍细化三档或以上');
 let prev;
 const runs=[],pairs=[];
 for(const H of grid){
  const sim=run({...options,H});
  runs.push({config:sim.config,metrics:sim.metrics,counts:sim.counts,type:type(sim.metrics)});
  if(prev)pairs.push(diff(prev,sim));
  prev=sim;
 }
 for(let j=0;j<pairs.length-1;j++){
  const ok=runs.slice(j,j+3).every(r=>!r.metrics.invalid);
  for(const k of ['roll','height','u']){
    const e=pairs[j][k],f=pairs[j+1][k];
    e.order=ok&&Math.min(e.rms,f.rms)>1e-12?Math.log2(e.rms/f.rms):null;
  }
 }
 return {runs,pairs,tolerances:TOL,passedLastTwo:pairs.slice(-2).every(r=>r.pass),validated:false};
}
function clocks(options,h=isR(options)?960:3840){
 const runs=[];
 for(const [C,Z] of [[10,10],[20,20],[30,30],[40,40],[60,60],[120,120],[10,120],[120,10]]){
  const {config,metrics,counts}=run({...options,H:h,C,Z});
  runs.push({config,metrics,counts,type:type(metrics)});
 }
 return runs;
}
function toCSV(rows){
 if(!Array.isArray(rows)||!rows.length)throw Error('无输出');
 const keys=Object.keys(rows[0]),esc=x=>x==null?'':typeof x==='string'?'"'+x.replaceAll('"','""')+'"':String(x);
 return keys.join(',')+'\n'+rows.map(r=>keys.map(k=>esc(r[k])).join(',')).join('\n')+'\n';
}
globalThis.Study=Object.freeze({run,type,diff,refine,clocks,toCSV,TOL,legend});
})();
