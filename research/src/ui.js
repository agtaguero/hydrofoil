(() => {
'use strict';
const $=id=>document.getElementById(id);
const el=(id,html)=>{$(id).innerHTML=html};
const fmt=(x,n=3)=>Number.isFinite(x)?x.toFixed(n):'—';
const num=id=>{const e=$(id),x=Number(e.value);if(!e.value.trim()||!Number.isFinite(x)||(e.min!==''&&x<Number(e.min))||(e.max!==''&&x>Number(e.max)))throw Error('请核对输入范围 · '+id);return x};
const set=(id,v)=>{$(id).value=String(v)};
const msg=(id,v)=>{$(id).textContent=v};
const cls=(b,s)=>'<span class="'+(b?'positive':'bad')+'">'+s+'</span>';
const tbl=(names,rows)=>'<div class="table"><table><thead><tr>'+names.map(s=>'<th>'+s+'</th>').join('')+'</tr></thead><tbody>'+rows.map(row=>'<tr>'+row.map(s=>'<td>'+s+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>';
const tiles=rows=>'<div class="tiles">'+rows.map(([label,v,u])=>'<div><span>'+label+'</span><b>'+v+'<em>'+(u||'')+'</em></b></div>').join('')+'</div>';
function error(e){msg('err',e.message||String(e));$('err').hidden=false;$('err').scrollIntoView({block:'nearest'})}
function guard(f){return function(...args){$('err').hidden=true;try{let p=f.apply(this,args);if(p&&p.catch)p.catch(error)}catch(e){error(e)}}}
const bind=(id,fn,name='click')=>$(id).addEventListener(name,guard(fn));
const save=(name,s)=>{const json=name.endsWith('.json');const url=URL.createObjectURL(new Blob([json?JSON.stringify(s,null,2):s],{type:json?'application/json':'text/csv;charset=utf-8'}));const a=document.createElement('a');a.download=name;a.href=url;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),3000)};
let sim=null,active=null,ticket=0,trimData=null,analysis=null,comparison=null,paperRows=[],frame=0,last=0,time=0;
function pause(){if(frame)cancelAnimationFrame(frame);frame=0;msg('play','播放')}
function page(id){
 pause();
 for(const k of ['lab','conv','trim','paper','guide'])$(k).hidden=id!==k;
 document.querySelectorAll('nav button').forEach(b=>b.classList.toggle('on',b.dataset.page===id));
 window.scrollTo(0,0);
}
document.querySelectorAll('[data-page]').forEach(b=>b.addEventListener('click',()=>page(b.dataset.page)));
for(const id of ['filter','C','Z'])el(id,[10,20,30,40,60,120].map(h=>'<option>'+h+'</option>').join(''));
function preset(){
 const k=$('scenario').value,r=k==='R';
 const settings={H:r?480:3840,filter:r?10:120,C:r?10:120,Z:r?10:120,power:k==='P'?72:70,offset:k==='P'?8:1,
 speed:2.6,mass:41.7,bias:.35,rail:'on',scheme:'rk4',armEstimate:'match',arm:.60,rearArm:.45,cap:.97,slope:4.9,cd0:.016,thrust:160,allocation:'moment'};
 Object.entries(settings).forEach(([id,v])=>set(id,v));
 $('rfields').hidden=!r;$('oldfields').hidden=r;$('schemeLabel').hidden=!r;
 msg('clockHint',r?'执行器 A 固定 120 Hz。40 s 静水直航。除几何、质量和硬件限值外，水动力及控制参数含假设。':'执行器 A 固定 120 Hz。保留历史波面低通与单步载荷口径。');
}
function config(){
 const c={case:$('scenario').value,H:num('H'),F:num('filter'),C:num('C'),Z:num('Z'),A:120};
 return c.case==='R'?{...c,speed:num('speed'),bias:num('bias'),mass:num('mass'),rail:$('rail').value==='on',scheme:$('scheme').value,allocation:$('allocation').value,frontArm:num('arm'),rearArm:num('rearArm'),...($('armEstimate').value==='fixed'?{controlFrontArm:.6,controlRearArm:.45}:{}),cap:num('cap'),slope:num('slope'),cd0:num('cd0'),thrust0:num('thrust')}:{...c,throttle:num('power')/100,offset:num('offset')/1000};
}
const clock=c=>'H '+c.H+'　C '+c.C+'　Z '+c.Z+'　F '+c.F+'　A '+c.A+' Hz';
function explain(){
 const {config:c,metrics:m}=sim,k=c.case,r=k==='R';
 const name=k+'　'+Study.legend[k]+'　·　'+c.mass+' kg';
 msg('modelTitle',name);msg('label',Study.type(m));$('label').style.color=m.invalid?'#a94721':'#007466';
 msg('convTitle',name+'　'+clock(c));msg('trialTitle','对照工况　'+name+'　'+clock(c));
 $('replay').disabled=r;
 el('kpis',tiles([['横摇峰值',m.invalid?'越界':fmt(m.peak),'°'],['翼航起点',fmt(m.first),'s'],['末窗翼航占比',m.invalid?'—':fmt(100*m.occupancy,1),'%'],['末窗均速',m.invalid?'—':fmt(m.meanU),'m/s']]).replace(/^<div class="tiles">/,'').slice(0,-6));
 const notes=[];
 if(m.invalid)notes.push(fmt(m.over)+' s 越界。之后的数值只作程序诊断。');
 if(r){
   notes.push('首次四点净空为正 '+(m.firstDry===null?'未观察到':fmt(m.firstDry)+' s')+'，末窗平均龙骨净空 '+fmt(m.meanHeight==null?null:1000*m.meanHeight,2)+' mm。');
   if(m.first===null&&!m.invalid)notes.push('此组假设未形成连续翼航，不能据此否定湖试。');
   if(c.speed!==2.6||c.mass!==41.7)notes.push('速度或质量已偏离论文名义点。');
   notes.push('未标定模型，升力受限时间 '+fmt(m.netLimitFraction*100,1)+'%。');
 }else{
   if(m.above12_s>0||m.below0_s>0)notes.push('单后翼超出 0–12°，仅作数值复核。');
   notes.push('保留 v1 的判据。翼航起点可早于后续失稳。');
 }
 $('interpretation').className=m.invalid||(!r&&m.above12_s>0)?'warn':'explain';msg('interpretation',notes.join(' '));
 const fields=[['时钟',clock(c),'每秒事件数与渲染帧率独立'],['滤波 / 横摇 / 纵向 / 执行器', ['F','C','Z','A'].map(q=>sim.counts[q]).join(' / '),'实际调用总次数'],
 ['首次超界',m.over===null?'未触发':fmt(m.over)+' s',m.limitCause||'小角度模型可信域告警'],
 [r?'单翼角上限检查':'后翼角上限检查',fmt(r?m.maxAngle:m.maxRear,4)+'°',r?'前后翼单翼最大值':'仅后翼最大值，越上限 '+fmt(m.above12_s)+' s']];
 if(r)fields.push(['模型前 / 后力臂',fmt(c.frontArm,5)+' / '+fmt(c.rearArm,5)+' m','分配器 '+fmt(c.controlFrontArm??c.frontArm,5)+' / '+fmt(c.controlRearArm??c.rearArm,5)+' m'],
 ['位移 / 速度 / 加速度峰值',fmt(m.maxB*1000,1)+' mm · '+fmt(m.maxSpeed)+' m/s · '+fmt(m.maxAcc)+' m/s²','约束 150 mm · 0.6 m/s · 8 m/s²'],
 ['后翼差动 / 单翼速率峰值',fmt(m.maxDiff)+'° · '+fmt(m.maxSlew,2)+'°/s','差动限幅 3.4° · 速率为假设'],
 ['差动初级限幅 / 末级分配裁剪',fmt(m.diffLimitFraction*100,2)+'% / '+fmt(m.satFraction*100,2)+'%','各自按原生积分步计数'],
 ['翼极线截断占比',fmt(m.capFraction*100,2)+'%','至少一翼达到系数边界'],
 ['最大功–能残差',m.maxWorkError.toExponential(3)+' J','约束模型的机械能自洽性'],
 ['推进机械功 / 滑轨净功',fmt(m.propWork,1)+' J / '+fmt(m.railWork,4)+' J','不含电机效率与舵机功耗']);
 el('diag',tbl(['诊断项','数值','口径'],fields));
}
// Independent side projection and front attitude gauge; animation only samples recorded data.
function scene(s){
 const c=sim.config,r=c.case==='R',scale=237,y=101-s.height*scale,xf=315+scale*(r?c.frontArm:.32),xr=315-scale*(r?c.rearArm:.48),d=scale*(r?c.depth:.33);
 const foils=[[xf,s.front,36],[xr,(s.aftL+s.aftR)/2,54]].map(([x,angle,width])=>
 '<g transform="translate('+x+',0)"><path d="M-4 -12 L-2 '+d+' L3 '+d+' L6 -12" fill="#86bed0" stroke="#b8dfe7"/><g transform="translate(0,'+d+') rotate('+(-angle)+')"><path d="M-'+width/2+' 1 Q0 -7 '+width/2+' -2 Q'+width*.7+' 2 -'+width/2+' 1" fill="#9bf5db" stroke="#91f4d4" stroke-width="2"/></g></g>').join('');
 const angle=s.roll;
 const rollX=658+s.ballast*355,sign=angle>=0?'+':'';
 el('boat','<defs><pattern id="mesh" width="32" height="24" patternUnits="userSpaceOnUse"><path d="M32 0 H0 V24" fill="none" stroke="#55808b" stroke-opacity=".18"/></pattern><linearGradient id="blue" x2="0" y2="1"><stop stop-color="#2d7781"/><stop offset="1" stop-color="#10465a"/></linearGradient><linearGradient id="hull" x2="0" y2="1"><stop stop-color="#f7fbfc"/><stop offset=".94" stop-color="#99c5cf"/></linearGradient></defs>'+
 '<rect y="101" width="560" height="153" rx="4" fill="url(#blue)" opacity=".75"/><rect width="560" y="8" height="246" fill="url(#mesh)"/>'+
 [0.2,0,-.2,-.4].map(v=>'<text x="7" y="'+(105-v*scale)+'" fill="#a6dada" font-size="11">'+(v>0?'+':'')+v.toFixed(1)+'</text>').join('')+
 '<text x="7" y="23" fill="#a5cfda" font-size="11">m　侧视 · 相对局部水面</text>'+
 '<g transform="translate(0,'+y+') rotate('+(-s.pitch)+' 315 0)">'+foils+
 '<path d="M119 -38 Q252 -30 512 -47 L484 -14 Q475 0 451 0 H141 L121 -13 Z" fill="url(#hull)"/><path d="M119 -36 Q297 -30 510 -46 L504 -39 Q297 -24 120 -30" fill="#5ce2bf"/><path d="M259 -35 L279 -54 H337 L367 -37" fill="#588895" stroke="#9ed2d8"/><path d="M280 -50 H302 V-40 H268Z M307 -50 H336 L354 -40 H307Z" fill="#153d4b"/><path d="M267 -7 H368" stroke="#548997" stroke-width="3"/><path d="M315 -21 V'+(d-26)+'" stroke="#6ba4b3" stroke-width="6"/><ellipse cx="315" cy="'+(d-26)+'" rx="17" ry="5" fill="#a3bec7"/><text x="172" y="-13" fill="#185564" font-size="12" font-weight="bold">FOIL　/　'+c.case+'</text><circle cx="315" cy="0" r="4" stroke="#fff" fill="#ee9457"/></g>'+
 '<path d="M0 101H560" stroke="#78e4dd" stroke-width="1.8" stroke-dasharray="8 3"/><text x="555" y="22" text-anchor="end" fill="#accdd1" font-size="11">艏向 →</text>'+
 '<circle cx="658" cy="105" r="75" fill="#0a2c38" stroke="#4c7886"/><path d="M578 105H738" stroke="#59828d" stroke-dasharray="4 4"/>'+
 '<g transform="rotate('+angle+' 658 105)"><path d="M594 105H722L710 125H606Z" fill="#91bfcd"/><path d="M598 98H718" stroke="#ccecec" stroke-width="2"/><rect x="'+(rollX-6)+'" y="88" width="12" height="13" rx="2" fill="#ffb875"/></g>'+
 '<text x="658" y="65" text-anchor="middle" fill="#a5cfda" font-size="11">横摇 · 右倾为正</text><text x="658" y="152" text-anchor="middle" fill="#bbfae0" font-size="18">'+sign+fmt(angle,2)+'°</text>'+
 '<text x="658" y="207" text-anchor="middle" fill="#ffcb8d" font-size="12">配重 '+fmt(s.ballast*1000,1)+' mm</text><text x="658" y="234" text-anchor="middle" fill="#9ec8cc" font-size="11">姿态示意 · 非 CAD</text>');
}
function lineGraph(series,w=760,h=194,dots=false){
 let min=Infinity,max=-Infinity,end=0;
 for(const [points] of series)for(const [x,v] of points)if(Number.isFinite(v)){min=Math.min(min,v);max=Math.max(max,v);end=Math.max(end,x)}
 if(!Number.isFinite(min))return '';
 const gap=Math.max((max-min)*.1,.001);max+=gap;min-=gap;
 const X=x=>58+x/Math.max(end,.001)*(w-75),Y=v=>h-28-(v-min)/(max-min)*(h-45);
 let html='';
 for(let i=0;i<=4;i++){
  const v=min+(max-min)*i/4,px=X(end*i/4),py=Y(v);
  html+='<path d="M58 '+py+'H'+(w-17)+'" stroke="#dfebed"/><text x="52" y="'+(py+4)+'" text-anchor="end" fill="#52727e" font-size="12">'+fmt(v,gap<.05?3:2)+'</text><text x="'+px+'" y="'+(h-7)+'" fill="#52727e" text-anchor="middle" font-size="12">'+fmt(end*i/4,0)+'s</text>';
 }
 if(!dots&&sim.metrics.over!=null)html+='<rect x="'+X(sim.metrics.over)+'" width="'+(X(end)-X(sim.metrics.over))+'" y="16" height="'+(h-44)+'" fill="#f3bb98" opacity=".3"/>';
 for(const [pts,color] of series){
  let d='';
  for(const [time,v] of pts)if(Number.isFinite(v))d+=((dots||!d)?'M':'L')+fmt(X(time),2)+' '+fmt(Y(v),2)+(dots?'h.1':'');
  html+='<path d="'+d+'" stroke="'+color+'" stroke-width="'+(dots?3.3:2.1)+'" fill="none" stroke-linecap="round" stroke-linejoin="round"/>';
 }
 if(!dots)html+='<path id="cursor" stroke="#ce763e" stroke-width="1.6" d="M58 15V166"/>';
 return html;
}
function plot(){const k=$('quantity').value;el('trace',lineGraph([[sim.samples.map(s=>[s.t,s[k]]),'#087c72']]));renderAt(time)}
function renderAt(index){
 time=Math.max(0,Math.min(sim.samples.length-1,index));const i=Math.round(time),s=sim.samples[i];
 const invalid=sim.metrics.over!=null&&s.t>=sim.metrics.over;
 set('t',i);msg('now',fmt(s.t,2)+' s');
 msg('state',invalid?'越界 · 只作诊断':s.flight?'翼航条件满足':s.dry?'四点离水':'未达翼航');
 scene(s);
 el('live',[['航速',s.u,'m/s'],['净空',s.height*1000,'mm'],['翼力',s.lift,'N'],['浮力',s.buoy,'N'],['后翼差',s.diff,'°']].map(([a,n,u],j)=>'<span>'+a+' <b>'+fmt(n,j===1||j===2||j===3?1:2)+'</b> '+u+'</span>').join(''));
 if($('cursor'))$('cursor').setAttribute('d','M'+(58+685*i/(sim.samples.length-1))+' 15V166');
}
function resetDiagnostics(){
 ticket++;comparison=null;analysis=null;$('trialSave').disabled=true;$('exportStudy').disabled=true;
 set('file','');msg('comparison','');msg('sResult','选择检验后将在本机重新计算。');
}
function launch(){
 pause();const next=config();const result=Study.run(next);
 active=next;sim=result;resetDiagnostics();explain();$('t').max=String(sim.samples.length-1);time=0;plot();
 renderAt(Math.round(sim.config.duration*.54*120));msg('pending','');
}
bind('scenario',()=>{preset();launch()},'change');
for(const [btn,f,r] of [['atStation',.6,.45],['atQuarter',.62325,.4165]])bind(btn,()=>{
 set('arm',f);set('rearArm',r);msg('pending','已填入力臂。请运行实验，当前图表仍显示上一次结果。');
});
bind('run',launch);bind('reset',()=>{preset();launch()});
document.querySelectorAll('#lab .form input,#lab .form select').forEach(e=>{if(e.id!=='scenario')e.addEventListener('input',()=>msg('pending','设置已变更，请运行实验。当前图表仍显示上一次结果。'))});
bind('gotoConv',()=>page('conv'));
bind('t',()=>{pause();renderAt(num('t'))},'input');bind('quantity',plot,'change');
bind('trace',e=>{pause();const r=$('trace').getBoundingClientRect();renderAt(((e.clientX-r.left)*760/r.width-58)/685*(sim.samples.length-1))});
function tick(now){
 const dt=Math.min(.12,(now-last)/1000);last=now;
 renderAt(time+120*dt*num('times'));
 if(time>=sim.samples.length-1){pause();return}
 frame=requestAnimationFrame(tick);
}
bind('play',()=>{if(frame){pause();return}if(time>=sim.samples.length-1)time=0;last=performance.now();msg('play','暂停');frame=requestAnimationFrame(tick)});
bind('saveCSV',()=>save('FoilLab_'+active.case+'_120Hz.csv',Study.toCSV(sim.samples)));
bind('saveJSON',()=>save('FoilLab_'+active.case+'.json',sim));
function report(kind){
 const job=++ticket;
 msg('sResult','正在逐步计算，请稍候…');$('exportStudy').disabled=true;
 setTimeout(guard(()=>{
   if(job!==ticket)return;
   const p=active;
   let html='',data;
   if(kind==='refine'){
     data=Study.refine(p);
     html='<p class="'+(data.passedLastTwo?'ok':'warn')+'">'+(data.passedLastTwo?'连续两次满足所设数值门槛':'未连续通过，需检查网格或工况')+' · 仅限此工况，未经实测验证。</p>'+
     tbl(['H → 2H','横摇最大差 °','RMS 差 °','表观阶','净空差 mm','速度差 m/s','起飞差 s','门槛'],data.pairs.map(row=>[
       row.H+' → '+row.next,row.roll.max.toExponential(3),row.roll.rms.toExponential(3),fmt(row.roll.order,2),
       (1000*row.height.max).toExponential(2),row.u.max.toExponential(2),
       row.firstGap==='mismatch'?'不一致':fmt(row.firstGap,5),cls(row.pass,row.pass?'通过':row.flags.join(' / '))]))+
       '<h3>各档原始判定</h3>';
   }else if(kind==='sweep'){
     data={runs:Study.clocks(p,p.H)};
     html='<p class="note">每行从静止独立重算。最后两行只改变一个控制环。感知、执行器及刚体时钟不变。</p>';
   }else{
     const ref=Study.run({...p,H:7680,C:120,Z:120,F:120,A:120});
     data={reference:ref.config,runs:[120,240,480,960,1920,3840,7680].map(h=>{
       const r=Baseline.replay(ref,h,8);return {config:r.config,metrics:r.metrics}
     })};
     html='<p class="warn">断开反馈，回放 H=7680、其余时钟 120 Hz 生成的同一执行器输入。仅比较前 8 秒轨迹，不能据此预测闭环效果。</p>';
   }
   const names=kind==='replay'?['H','C / Z','峰值 °','越界 s']:['H','C / Z','峰值 °','起飞 s','末窗占比','判定'];
   html+=tbl(names,data.runs.map(({config:c,metrics:m})=>[c.H,c.C+' / '+c.Z,m.invalid?'越界':fmt(m.peak,5),...(kind==='replay'?[fmt(m.over)]:[fmt(m.first,5),m.invalid?'—':fmt(m.occupancy*100,1)+'%',Study.type(m)])]));
   analysis={experiment:kind,validated:false,data};
   el('sResult',html);$('exportStudy').disabled=false;
 }),40);
}
for(const k of ['refine','sweep','replay'])bind(k,()=>report(k));
bind('exportStudy',()=>save('FoilLab_'+active.case+'_'+analysis.experiment+'.json',analysis));
function solve(){
 const c={mass:num('tm'),u:num('tu'),frontArm:num('tf'),rearArm:num('tr'),moment:num('tM'),cap:num('tcap'),buoy:num('tB'),buoyX:num('tx')};
 const arms=$('arms').value==='arms';
 const z={frontZ:-.60,rearZ:-.60,thrustZ:-.50,extraZ:0};
 const at=s=>arms?Trim.solveArms({...c,u:s},z):Trim.solve({...c,u:s});
 const raw=at(c.u),r=arms?raw.roots[0]:raw;
 const ok=arms?raw.roots.length>0:raw.ok;
 const meter=(label,v,b)=>'<div class="row"><b>'+label+'</b><span>需要 '+fmt(v,2)+' N　/　上限 '+fmt(b,2)+' N</span></div><div class="meter"><i class="'+(v>b||v<0?'hot':'')+'" style="width:'+Math.max(0,Math.min(100,100*v/b))+'%"></i></div>';
 let html='<p class="'+(ok?'ok':'warn')+'">'+(ok?'在假定升力系数区间内有解 · 仍需校核可用推力与角度':raw.totalOK?'总承载能力足够，当前力矩约束无可行解':'总升力不足或超出给定区间')+'</p>';
 if(arms)html+='<p>可行根数 '+raw.roots.length+'　'+(raw.roots.length>1?'下方仅显示第一根，导出查看全部根。':'')+'</p>';
 if(r)html+=meter('前翼',r.frontLift,r.frontMax)+meter('后翼',r.rearLift,r.rearMax)+tiles([['前翼 CL',fmt(r.frontCL,4)],['后翼 CL',fmt(r.rearCL,4)],['仅翼阻力',fmt(r.foilDrag,2),'N'],['有效功率',fmt(r.power,1),'W']])+
 '<p class="note">竖向残差 '+r.forceResidual.toExponential(2)+' N　纵摇矩残差 '+r.momentResidual.toExponential(2)+' N·m</p>';
 html+='<p>可行外矩区间　'+(raw.minMoment==null?'无':fmt(raw.minMoment)+' 至 '+fmt(raw.maxMoment)+' N·m')+'</p>';
 if(!arms&&r.minSpeed!=null)html+='<p>固定外矩下满足升力上限的最低速度　'+fmt(r.minSpeed,4)+' m/s</p>';
 html+='<div class="explain">采用图纸估算总面积 0.195542 m²，CD₀=0.016，k=0.052，ρ=1000 kg/m³。无解时所列需求为外推。未给效率及特定航速推力，不能认定可定速航行。</div>';
 const scan=[2.3,2.4,2.5,2.6,2.7,2.8,3,3.2].map(u=>at(u));
 el('trimResult',html);el('trimSweep',tbl(['速度 m/s','前翼 CL','后翼 CL','仅翼阻力 N','配平'],scan.map(v=>{
   const b=arms?v.roots[0]:v,yes=!!b?.ok;
   return [fmt(v.config.u,1),fmt(b?.frontCL),fmt(b?.rearCL),fmt(b?.foilDrag,2),cls(yes,yes?'有解':'不可行')];
 })));
 trimData={config:c,mode:arms?'explicit-arms':'net-moment',result:raw,scan,validated:false};$('trimSave').disabled=false;
}
bind('solve',solve);bind('tmReset',()=>{Object.entries({tm:41.7,tu:2.6,tf:.6,tr:.45,tM:0,tcap:.97,tB:0,tx:0,arms:'zero'}).forEach(([k,v])=>set(k,v));solve()});
bind('trimSave',()=>save('FoilLab_trim.json',trimData));
document.querySelectorAll('#trim aside input,#trim aside select').forEach(e=>e.addEventListener('input',()=>{$('trimSave').disabled=true;msg('trimResult','参数已变更，请重新求解。');msg('trimSweep','')}));
function paper(){
 const n=$('paperSelect').value;
 const on=PaperCurves[n+'_on'],off=PaperCurves[n+'_off']||[];
 el('paperGraph',lineGraph([[off,'#cb5530'],[on,'#1777a9']],760,220,true));
 el('paperNote','<b style="color:#1777a9">● 开启配重</b>　'+(off.length?'<b style="color:#b13c1f">● 关闭配重</b>　':'')+'图像估读，非原始传感器样本。仅绘制各色单段像素列。');
 paperRows=[...on.map(([t,v])=>({figure:n,source:'figure_estimate',rail:'on',t_s:t,centre:v})),...off.map(([t,v])=>({figure:n,source:'figure_estimate',rail:'off',t_s:t,centre:v}))];
}
bind('paperSelect',paper,'change');bind('paperSave',()=>save('paper_'+$('paperSelect').value+'.csv',Study.toCSV(paperRows)));
function analyse(csv){
 comparison=null;$('trialSave').disabled=true;msg('comparison','');
 const a=Trials.compare(sim,csv);comparison=a;$('trialSave').disabled=false;
 el('comparison','<p class="warn">'+a.status+'</p><p>三通道完整匹配 '+a.matched+' / '+a.inputCount+'　覆盖率 '+fmt(a.coverage*100,1)+'%</p>'+
 tbl(['通道','样本数','偏差','MAE','RMSE','最大绝对差'],[['roll','横摇 °'],['height','净空 m'],['u','速度 m/s']].map(([k,v])=>{const m=a.metrics[k];return [v,m.n,...['bias','mae','rmse','maxAbs'].map(q=>fmt(m[q],5))]}))+
 '<p>独立接触记录首次转干　'+(a.event.bracket_s?a.event.bracket_s.map(x=>fmt(x,4)).join(' — ')+' s':'未确定')+'</p><p id="dataWarnings" class="note"></p>');
 msg('dataWarnings',[...a.blockers,...a.warnings].join(' '));
}
bind('template',()=>save('trial_template.csv',Trials.template()));bind('example',()=>analyse(Trials.demo()));
bind('file',async()=>{const file=$('file').files[0];if(!file)return;comparison=null;$('trialSave').disabled=true;msg('comparison','');if(file.size>12000000)throw Error('文件过大，请分航次导入。');const cur=sim;const text=await file.text();if(sim===cur&&file===$('file').files[0])analyse(text)},'change');
bind('trialSave',()=>save('FoilLab_trial.json',comparison));
bind('check',()=>{
 const rows=[];const verify=(n,b)=>rows.push([n,cls(b,b?'通过':'未通过')]);
 const a=Study.run({case:'F',H:120}),b=Study.run({case:'F',H:240});
 verify('边界 120 Hz · 越界 9.725 s',a.metrics.over===9.725&&a.metrics.occupancy===0);
 verify('边界 240 Hz · 峰值 9.40009°',Math.abs(b.metrics.peak-9.40009073)<1e-6&&b.metrics.occupancy===1);
 const eq=Craft.probe({bias:0});
 verify('静浮垂向力闭合',Math.abs(eq.B-409.077)<1e-8&&Math.abs(eq.dx[5])<1e-9);
 const q=Trim.solve();verify('零外矩 · 前翼不足',!q.ok&&q.totalOK&&q.frontCL>.97&&Trim.solve({moment:10}).ok);
 const r=Craft.run({speed:2.8,bias:2});
 verify('执行器约束与能量闭合',r.metrics.maxAngle<=12.000001&&r.metrics.minAngle>=-1e-6&&r.metrics.maxDiff<=3.400001&&r.metrics.maxB<=.150001&&r.metrics.maxWorkError<.01);
 const tr=Trials.compare(b,Trials.demo());
 verify('合成与实测分离',!tr.validated&&!tr.eligible&&tr.matched===101);
 el('checks',tbl(['内置自检','程序一致性'],rows)+'<p class="note">这些检查不产生实测精度结论。完整验收另含细化、全工况和独立虚功检验。</p>');
});
guard(()=>{preset();launch();solve();paper()})();
})();
