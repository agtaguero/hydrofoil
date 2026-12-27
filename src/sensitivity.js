// A design of numerical experiments around RC2.1. No estimated probability distribution.
(() => {
'use strict';
const spec=Object.freeze([
 ['xf','前翼压力中心','mm',-23.25,0,23.25,'图 4 前弦 93 mm，按 ±1/4 弦扰动。压力中心未测，向艏为正。'],
 ['xr','后翼压力中心','mm',-33.5,0,33.5,'图 4 后弦 134 mm，按 ±1/4 弦扰动。压力中心未测，向艏为正。'],
 ['xg','质心纵移','mm',-15,0,15,'按艇长 1.5 m 的 ±1% 试探。向艏为正，平移接触站位并重算静浮纵倾。'],
 ['zg','质心高度变化','mm',-30,0,30,'相对假设高度 150 mm 做 ±20% 扰动，向上为正。保持导轨绝对高度。'],
 ['slope','升力斜率','rad⁻¹',4.41,4.9,5.39,'沿用名义值 ±10%，未辨识。前后翼共用。'],
 ['cap','升力系数上限','无量纲',.89,.97,1.05,'沿用名义值 ±0.08，未实测。仍受物理角限 12° 约束。'],
 ['cd0','零升阻力系数','无量纲',.012,.016,.020,'二次极线假设，名义值 ±25%。'],
 ['k','诱导阻力系数 k','无量纲',.039,.052,.065,'二次项假设，名义值 ±25%。'],
 ['thrust0','零速总推力上限','N',80,160,240,'线性推力包络截距。±50% 压力测试，未使用单台标称最大值替代合推力。'],
 ['cutoff','推力截止速度','m/s',4,5,6,'线性包络假设，名义值 ±20%。控制与执行均受推力约束。']
].map(([key,name,unit,min,value,max,source])=>Object.freeze({key,name,unit,min,value,max,source})));
const nominal=Object.freeze(Object.fromEntries(spec.map(s=>[s.key,s.value])));
const modes=['fixed','matched'];
const levels=[480,960,1920];
const channels=['u','height','minGap','roll','pitch','frontForce','aftForce','buoy','thrust','ballast'];
const check=(ok,reason)=>{if(!ok)throw RangeError(reason)};
function validate(x){
 check(x&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).length===spec.length,'需提供完整的十项参数');
 for(const s of spec)check(Object.hasOwn(x,s.key)&&Number.isFinite(x[s.key])&&x[s.key]>=s.min&&x[s.key]<=s.max,s.name+' 应在 '+s.min+' 至 '+s.max+' '+s.unit+' 范围内');
 return {...x};
}
function config(input,mode,H){
 const p=validate(input),d=Craft.defaults;
 check(modes.includes(mode),'参数估计策略无效');
 check([480,960,1920,3840,7680,15360].includes(H),'积分率不在实验网格');
 const cgX=p.xg/1000,dz=p.zg/1000;
 return {...d,H,cgX,matched:mode==='matched',
  frontArm:d.frontArm+p.xf/1000-cgX,rearArm:d.rearArm-p.xr/1000+cgX,
  cg:d.cg+dz,railH:d.railH-dz,initPitch:cgX===0?0:-cgX*d.draft/(d.waterX**2)*180/Math.PI,
  cap:p.cap,slope:p.slope,cd0:p.cd0,k:p.k,thrust0:p.thrust0,cutoff:p.cutoff};
}
function design(){
 const rows=[{id:'N',group:'nominal',p:{...nominal}}];
 function vary(p,key,high){p[key]=spec.find(s=>s.key===key)[high?'max':'min']}
 for(const s of spec)for(const end of ['min','max'])rows.push({id:s.key+'_'+end,group:'single',p:{...nominal,[s.key]:s[end]}});
 for(const [a,b] of [['xf','xr'],['xg','zg'],['slope','cap'],['cd0','k'],['thrust0','cutoff'],['xr','cap']]){
  for(let i=0;i<4;i++){
   const p={...nominal};vary(p,a,i&2);vary(p,b,i&1);
   rows.push({id:a+'_'+b+'_'+i,group:'pair',p});
  }
 }
 // Six crossed factors. Endpoints linked within the drag and thrust groups.
 const factors=[['xf'],['xr'],['xg'],['cap'],['cd0','k'],['thrust0','cutoff']];
 for(let i=0;i<64;i++){
  const p={...nominal};
  factors.forEach((keys,j)=>keys.forEach(k=>vary(p,k,i&(1<<j))));
  rows.push({id:'F'+String(i).padStart(2,'0'),group:'factorial',p});
 }
 return rows;
}
function classify(s){
 if(s.invalid)return '超界';
 if(s.first!==null)return s.occupancy>=.9?'持续翼航':'末窗未稳定';
 if(s.firstDry===null)return '未离水';
 return s.recontact===null?'离水未翼航':'离水后回触';
}
function simulate(p,mode,H){
 const c=config(p,mode,H);
 const tail={frontForce:0,aftForce:0,buoy:0,thrust:0,minGap:0,pitch:0,front:0,podPower:0};
 let k=-1,prior=null,cont=0,confirmed=null,drySteps=0,flightSteps=0,peakMinGap=-Infinity,peakHeight=-Infinity,capFront=0;
 const edges=[];
 const sim=ScenarioCraft.run(c,r=>{
  k++;check(r.t===k/H,'积分时钟漂移');
  if(r.valid){
   peakMinGap=Math.max(r.minGap,peakMinGap);peakHeight=Math.max(r.height,peakHeight);
   if(k){
    for(const key of ['dry','flight'])if(r[key]!==prior[key])edges.push({kind:key+(r[key]?'+':'-'),step:k,t:r.t,previous:prior.t,
     u:r.u,minGap:r.minGap,previousGap:prior.minGap,height:r.height,previousHeight:prior.height});
    drySteps+=+r.dry;flightSteps+=+r.flight;cont=r.flight?cont+1:0;
    if(confirmed===null&&cont===H)confirmed=r.t;
   }
  }
  if(k>(c.duration-5)*H){
   for(const name in tail)tail[name]+=r[name];
   capFront+=+(r.front>=c.wingMax-1e-6);
  }
  prior=r;
 });
 const {metrics:m,counts,samples}=sim;
 check(k===c.duration*H&&samples.length===4801,'输出长度异常');
 for(const key of ['C','Z','F','A'])check(counts[key]===c.duration*c[key],'调用计数异常');
 const n=5*H;
 for(const key in tail)tail[key]=m.invalid?null:tail[key]/n;
 tail.frontAtLimit=m.invalid?null:capFront/n;
 const times={firstDry:m.firstDry,recontact:m.recontact,first:m.first,confirmed};
 check((confirmed===null&&m.first===null)||(confirmed!==null&&m.first!==null&&Math.round(m.first*H)+H-1===Math.round(confirmed*H)),'翼航计数漂移');
 return {...sim,mode,trim:DryTrim.solve(c),tail,edges,times,type:classify(m),
  stats:{peakMinGap,peakHeight,drySteps,flightSteps,drySeconds:drySteps/H,entries:edges.filter(e=>e.kind==='dry+').length}};
}
function effect(a,b){
 check(a.samples.length===b.samples.length&&a.config.H===b.config.H,'需同网格的名义与情景结果');
 const fields={};
 if(a.metrics.invalid||b.metrics.invalid)return null;
 for(const key of channels){
  let max=0,when=0,sq=0;
  for(let j=0;j<a.samples.length;j++){
   const x=a.samples[j],y=b.samples[j];check(x.t===j/120&&x.t===y.t,'记录时刻不一致');
   const d=Math.abs(x[key]-y[key]);check(Number.isFinite(d),'非有限轨迹');
   sq+=d*d;if(d>max){max=d;when=x.t}
  }
  fields[key]={max,when,rms:Math.sqrt(sq/a.samples.length)};
 }
 return fields;
}
function brief(sim){const {samples,...v}=sim;return v}
function compare(input){
 check(input&&typeof input==='object'&&!Array.isArray(input)&&Object.keys(input).sort().join(',')==='mode,p,refine'&&typeof input.refine==='boolean','对照请求无效');
 const {mode,refine}=input,p=validate(input.p);check(modes.includes(mode),'策略未定义');
 const base=simulate(nominal,'fixed',480),trial=simulate(p,mode,480);
 const out={version:'RC2.2',validated:false,scope:'R · 2.60 m/s · 静水数值情景，非实船数据',p,mode,refine,
  spec,base,trial,effect:effect(base,trial),checks:[],extra:[],pass:null};
 if(refine){
  const mid=simulate(p,mode,960),fine=simulate(p,mode,1920);
  out.checks=[RAccuracy.compare(trial,mid),RAccuracy.compare(mid,fine),RAccuracy.compare(trial,fine)];
  out.extra=[brief(mid),brief(fine)];out.pass=out.checks.every(x=>x.pass);
 }
 return out;
}
function pairedRows(d){
 const tags={u:'u_mps',height:'keel_m',minGap:'gap_m',roll:'roll_deg',pitch:'pitch_deg',frontForce:'front_N',aftForce:'aft_N',buoy:'support_N',thrust:'thrust_N',ballast:'rail_m'};
 return d.base.samples.map((a,i)=>{
  const b=d.trial.samples[i];check(a.t===b.t&&a.t===i/120,'导出时标错位');
  const r={time_s:a.t,validated:false,mode:d.mode,H:480,target_mps:2.6,...d.p};
  for(const [prefix,v] of [['base',a],['trial',b]])for(const k of [...channels,'valid','dry','flight'])r[prefix+'_'+(tags[k]||k)]=v[k];
  return r;
 });
}
globalThis.FoilSensitivity=Object.freeze({spec,nominal,levels:Object.freeze(levels),channels:Object.freeze(channels),validate,config,design,simulate,brief,compare,effect,pairedRows});
})();
