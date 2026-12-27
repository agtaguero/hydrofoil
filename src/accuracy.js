// RC2.1. Observe the unmodified closed-loop integrator. No interpolation or force feedback here.
(() => {
'use strict';
const hz=120,grid=Object.freeze([480,960,1920,3840,7680,15360]);
const units=Object.freeze({roll:'deg',pitch:'deg',height:'m',u:'m/s',minGap:'m',rate:'deg/s',pitchRate:'deg/s',
 w:'m/s',travel:'m',lift:'N',buoy:'N',ballast:'m'});
const tolerance=Object.freeze({...Study.TOL,pitch:.2,minGap:.001});
const events=Object.freeze(['firstDry','recontact','first','confirmed']);
const check=(p,reason)=>{if(!p)throw Error(reason)};
function observe(options){
 const H=options.H;
 let k=-1,last=null,cont=0,drySteps=0,flightSteps=0,longest=0,confirmed=null,peakMinGap=-Infinity,peakHeight=-Infinity;
 const edges=[];
 const result=Study.run(options,s=>{
  ++k;
  check(s.t===k/H,'积分时钟漂移');
  if(k>0&&s.valid){
   for(const key of ['dry','flight']){
    if(s[key]!==last[key])edges.push({kind:key+(s[key]?'+':'-'),step:k,t:s.t,previous:last.t,
     minGapBefore:last.minGap,minGapAfter:s.minGap,keelBefore:last.height,keelAfter:s.height,u:s.u});
   }
   drySteps+=Number(s.dry);flightSteps+=Number(s.flight);
   cont=s.flight?cont+1:0;longest=Math.max(longest,cont);
   if(cont===H&&confirmed===null)confirmed=k/H;
  }
  if(s.valid){
   peakMinGap=Math.max(peakMinGap,s.minGap);peakHeight=Math.max(peakHeight,s.height);
  }
  last=s;
 });
 const {config:c,metrics:m,counts,samples}=result;
 check(k===H*c.duration&&samples.length===hz*c.duration+1,'记录数异常');
 for(const [name,n] of Object.entries(counts))check(n===c[name]*c.duration,'更新次数异常 '+name);
 check((m.first===null&&confirmed===null)||(m.first!==null&&confirmed!==null&&
       Math.round(confirmed*H)===Math.round(m.first*H)+H-1),'翼航计数与起点不一致');
 const times={firstDry:m.firstDry,recontact:m.recontact,first:m.first,confirmed};
 return {...result,type:Study.type(m),times,edges,stats:{drySteps,flightSteps,longest,peakMinGap,peakHeight,rows:samples.length}};
}
function compare(a,b){
 const ca=a.config,cb=b.config;
 check(ca.case==='R'&&cb.case==='R'&&cb.H>ca.H&&cb.H%ca.H===0,'R 需要嵌套网格');
 for(const k of new Set([...Object.keys(ca),...Object.keys(cb)]))if(k!=='H')check(ca[k]===cb[k],'非同工况 '+k);
 const n=a.samples.length;
 check(n===b.samples.length&&n===hz*ca.duration+1,'记录长度异常');
 const fields={},flags=[];
 for(const key of Object.keys(units)){
  let max=0,when=0,sum=0;
  for(let j=0;j<n;j++){
   const x=a.samples[j],y=b.samples[j];
   check(x.t===j/hz&&y.t===j/hz,'记录网格不一致');
   const d=Math.abs(x[key]-y[key]);check(Number.isFinite(d),'轨迹包含非有限值');
   if(d>max){max=d;when=x.t}
   sum+=d*d;
  }
  fields[key]={max,when,rms:Math.sqrt(sum/n)};
 }
 const gaps={},signed={},ma=a.metrics,mb=b.metrics;
 if(a.type!==b.type||ma.invalid||mb.invalid)flags.push('分类不一致或超界');
 for(const key of events){
  const x=a.times[key],y=b.times[key];
  const dt=x===null&&y===null?null:x===null||y===null?'mismatch':y-x;
  signed[key]=dt;
  gaps[key]=typeof dt==='number'?Math.abs(dt):dt;
  if(dt==='mismatch'||gaps[key]>tolerance.first)flags.push('事件 '+key);
 }
 const same=a.edges.length===b.edges.length&&a.edges.every((e,i)=>e.kind===b.edges[i].kind);
 const edgeGap=same?a.edges.reduce((v,e,i)=>Math.max(v,Math.abs(e.t-b.edges[i].t)),null):'mismatch';
 if(!same||edgeGap>tolerance.first)flags.push('转换序列或时差');
 const occupancyDiff=Math.abs(ma.occupancy-mb.occupancy);
 if(occupancyDiff>tolerance.occupancy)flags.push('末窗占比');
 for(const [key,label] of Object.entries({roll:'横摇',pitch:'纵摇',height:'龙骨',minGap:'四点净空',u:'前速'}))
  if(fields[key].max>tolerance[key==='u'?'speed':key])flags.push(label);
 return {H:ca.H,next:cb.H,fields,gaps,signed,edgeGap,occupancyDiff,pass:!flags.length,flags};
}
function refine(p,levels,archive){
 const h=p.H??Craft.defaults.H;
 levels=levels??[h,h*2,h*4];
 check(p.case==='R'&&levels[0]===h&&levels.length>=3&&levels.every((v,i)=>Number.isSafeInteger(v)&&v===h*2**i),'从当前 H 起至少连续翻倍两次');
 check(levels.at(-1)*(p.duration??Craft.defaults.duration)<=3000000,'细化将超出单档 300 万步，请降低初始 H 或缩短时长');
 const runs=[],pairs=[],direct=[];
 let base,previous;
 for(const H of levels){
  const sim=observe({...p,H});
  if(archive)archive(sim);
  const {samples,...info}=sim;runs.push(info);
  if(previous){
   const pair=compare(previous,sim);pairs.push(pair);
   direct.push(previous===base?pair:compare(base,sim));
  }else base=sim;
  previous=sim;
 }
 for(let j=0;j+1<pairs.length;j++){
  const f=pairs[j].fields,g=pairs[j+1].fields;
  const valid=runs.slice(j,j+3).every(r=>!r.metrics.invalid);
  for(const k of Object.keys(f))f[k].order=valid&&Math.min(f[k].rms,g[k].rms)>1e-12?Math.log2(f[k].rms/g[k].rms):null;
 }
 return {runs,pairs,direct,tolerances:tolerance,units,hz,includeInitial:true,validated:false,
  pass:[...pairs,...direct].every(p=>p.pass)};
}
globalThis.RAccuracy=Object.freeze({grid,events,units,refine,compare,observe});
})();
