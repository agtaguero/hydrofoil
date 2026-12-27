// Installed inside the original research UI closure; it owns playback but no simulation state.
let enabled=true,view=null,wants3D=true,failure='',lastRow=null,shown='lab',currentEvent=null,pendingKind=null;
const jobs=FoilJobs.create(label=>{
 $('activity').hidden=!label;msg('jobLabel',label||'');
 if(!label)pendingKind=null;
});
function cancelJob(){
 if(!jobs.pending())return;
 const kind=pendingKind;
 jobs.stop();ticket++;
 if(kind==='sensitivity')scenarioStopped();
 else if(kind==='run')msg('pending','计算已取消。图表保留上次结果，请重新运行。');
 else msg('sResult','计算已取消，按需重新发起。');
}
bind('stopJob',cancelJob);
function runJob(kind,p){cancelJob();pendingKind=kind;return jobs.start({kind,p})}
function selected(s){
 $('boat').style.display=s?'none':'block';
 $('view3d').hidden=$('camButtons').hidden=!s;
 $('threeView').setAttribute('aria-pressed',String(s));
 $('flatView').setAttribute('aria-pressed',String(!s));
}
function failView(reason){
 failure=String(reason||'图形环境不可用');wants3D=false;
 view?.dispose();view=null;lastRow=null;selected(false);
 msg('vpNote','已回退姿态示意 · '+failure+'。计算结果未变。');
 if(sim&&enabled&&shown==='lab')scene(sim.samples[Math.round(time)]);
}
function display(s){
 if(!enabled||shown!=='lab')return;
 const r=sim.config.case==='R';
 $('threeView').disabled=!r;
 if(lastRow===s)return;
 lastRow=s;
 msg('pose','右倾 '+fmt(s.roll,3)+'°　艏升 '+fmt(s.pitch,3)+'°　配重 '+fmt(s.ballast*1000,1)+' mm');
 if(r&&wants3D){
  selected(true);
  try{
   if(!view)view=ResearchView.create($('view3d'),failView);
   if(view&&view.render(FoilBridge.frame(sim.config,s))){
    msg('vpNote','静水面网格 0.25 m · 拖动旋转，滚轮或双指缩放 · 仅回放，艇壳为示意');
    return;
   }
   if(wants3D)failView('不能初始化三维视图');
  }catch(e){failView(e.message)}
 }else{
  selected(false);scene(s);
  msg('vpNote',!r?'旧版数值回归 · 局部波面净空 · 缺少完整位姿，仅显示姿态示意':
   failure?'已回退姿态示意 · '+failure+'。计算结果未变。':'龙骨高度相对静水面 · 右倾为正 · 视图不参与求解');
 }
}
function repaint(){lastRow=null;if(sim&&enabled&&shown==='lab')renderAt(time)}
for(const k of ['threeView','flatView'])bind(k,()=>{
 wants3D=k==='threeView';failure='';repaint();
});
for(const id of ['orbit','side','follow','under','resetCam'])bind(id,()=>view?.camera(id==='resetCam'?'reset':id));
const eventNames={firstDry:'首离水',first:'翼航起点',recontact:'回触',tpeak:'横摇峰值',over:'首次超界'};
function events(){
 currentEvent=null;
 const names=Object.keys(eventNames);
 el('events',names.map(k=>{
  const v=FoilBridge.eventAt(sim,k),missing=sim.config.case!=='R'&&(k==='firstDry'||k==='recontact');
  return '<button id="ev_'+k+'" '+(v?'':'disabled')+'>'+eventNames[k]+' '+(v?fmt(v.tNative,4)+' s':missing?'不适用':'未发生')+'</button>';
 }).join(''));
 for(const k of names)bind('ev_'+k,()=>{
  pause();const v=FoilBridge.eventAt(sim,k);if(!v)return;
  currentEvent=v;renderAt(v.index);
 });
}
function evNote(i){
 if(currentEvent&&currentEvent.index!==i)currentEvent=null;
 const e=currentEvent;
 msg('evNote',e?eventNames[e.key]+' · 原生 '+fmt(e.tNative,6)+' s　显示 '+fmt(e.tDisplay,6)+' s　滞后 '+fmt(e.lag*1000,3)+' ms':
  '原生事件 → 同时刻或稍后的首个 120 Hz 样本。短暂接触可能不在画面内。');
}
for(const [id,amount] of [['firstRow',0],['backRow',-1],['nextRow',1]])bind(id,()=>{
 pause();currentEvent=null;renderAt(amount?Math.round(time)+amount:0);
});
function accept(next,result,start){
 FoilPulse.reset();active=next;sim=result;resetDiagnostics();explain();events();
 $('t').max=String(sim.samples.length-1);time=start;lastRow=null;plot();msg('pending','');
}
for(const [id,speed] of [['nominalPreset',2.6],['touchPreset',2.64],['fastPreset',2.8]])bind(id,()=>{
 set('scenario','R');preset();set('speed',speed);return launch();
});
function setActive(on){
 if(typeof on!=='boolean')throw TypeError('boolean required');
 if(on===enabled)return;
 enabled=on;
 if(!on){pause();cancelJob();$('view3d').hidden=true}
 else repaint();
}
function importClassic(p){
 const a=FoilBridge.offer(p);if(!a.ok)throw Error(a.reason);
 const c=a.config,result=Study.run(c);
 pause();cancelJob();set('scenario',c.case);preset();set('H',120);
 set('power',Math.round(c.throttle*100));set('offset',Number((c.offset*1000).toFixed(1)));
 page('lab');accept(c,result,0);
 msg('pending','已按经典参数从静止复算 20 s。仅传递工况，原航行记录未变。');
}
window.foilSession=Object.freeze({setActive,importClassic,summary(){
 if(!sim)throw Error('初始化未完成');
 return {page:shown,active:enabled,case:sim.config.case,t:sim.samples[Math.round(time)].t,playing:!!frame,is3D:!!view&&wants3D&&sim.config.case==='R',busy:jobs.pending()};
}});
document.addEventListener('visibilitychange',()=>{if(document.hidden)pause()});
window.addEventListener('pagehide',()=>{pause();cancelJob();view?.dispose();view=null;lastRow=null});
window.addEventListener('pageshow',()=>{if(enabled&&!view&&wants3D&&sim)repaint()});

// Reference statements apply only to the exact frozen preset. Custom values require a fresh comparison.
function precisionNote(c,m){
 const exact=Object.entries(Craft.defaults).every(([k,v])=>k==='speed'||c[k]===v);
 const reference=exact&&({
  2.6:'六档均未观察到四点同时离水。没有事件时差可估计。',
  2.64:'六档均先离水再回触。龙骨峰值约 5.79 mm，未达 60 mm。相对 15360 Hz，首离水晚约 2.018 ms。',
  2.8:'六档均形成持续翼航。相对 15360 Hz，翼航回记起点晚约 0.781 ms。'
 })[c.speed];
 const dt=fmt(1000/c.H,4);
 const detail=m.first!==null?' 翼航起点按连续 '+c.H+' 个合格端点回记，确认于 '+fmt((Math.round(m.first*c.H)+c.H-1)/c.H,6)+' s。':'';
 return 'H = '+c.H+' Hz · 步长 '+dt+' ms。'+(reference?'默认参数的 480–15360 Hz 闭环对照中，'+reference:
  '此设置请在数值检验中重新细化。')+detail+' 四点离水与持续翼航分开判定。目标速度不能当作起飞速度，事件不作亚步推断。';
}
function auditHtml(data){
 const c=data.runs[0].config;
 const gap=x=>x===null?'双缺失':x==='mismatch'?'不一致':fmt(x*1000,6);
 const sci=(n,scale=1)=>(n*scale).toExponential(3);
 const label=p=>p.H+' → '+p.next;
 const rows=[...data.pairs,...data.direct.slice(1)];
 const pass=data.pairs.length===2?'连续两次满足相邻网格门槛，起始与末档也一致':'全部相邻及起始档对照满足门槛';
 const threshold=1000*Math.min(.06,.6*c.clearance);
 const eventRows=rows.map(p=>[label(p),...RAccuracy.events.map(k=>gap(p.gaps[k])),gap(p.edgeGap),fmt(100*p.occupancyDiff,4)]);
 return '<p class="'+(data.pass?'ok':'warn')+'">'+(data.pass?pass:'未通过全部对照，请检查下表')+'。仅限当前离散模型与工况，未实船验证。</p>'+
  '<p>目标 '+fmt(c.speed,2)+' m/s · '+c.scheme+' · '+c.duration+' s · '+clock(c)+' · 每档 '+data.runs[0].stats.rows+' 个 120 Hz 公共点，含起点。'+
  '先列相邻网格，再列起始档与更细网格。末档也有离散误差。</p>'+
  '<h3>原生事件时间 · s</h3>'+
  tbl(['H · Hz','首离水','首回触','翼航回记','确认','末窗占比','判定'],data.runs.map(r=>[r.config.H,...RAccuracy.events.map(k=>r.times[k]===null?'未发生':fmt(r.times[k],6)),r.metrics.invalid?'超界':fmt(100*r.metrics.occupancy,2)+'%',r.type]))+
  '<p class="note">四点最小净空严格大于零才算离水。回触含零。翼航还要求龙骨高于 '+fmt(threshold,1)+' mm、翼竖向力大于 0.8 mg、横摇绝对值小于 20° 且未超界。连续 H 个合格端点后回记至首点，首末跨度为 1−1/H 秒。末 5 秒占比至少 90% 且有回记起点才算持续翼航。</p>'+
  '<h3>事件绝对时差 · ms</h3>'+
  tbl(['H → 更细 H','首离水','首回触','翼航回记','确认','转换最大差','末窗差 · 百分点'],eventRows)+
  '<p class="note">双缺失表示没有可比较的时刻。转换包括每次离水、回触及瞬时翼航条件的进入和退出。比较积分端点，未用回放帧替代。</p>'+
  '<h3>共同时间点的轨迹最大绝对差</h3>'+
  tbl(['H → 更细 H','横摇 °','纵摇 °','龙骨 mm','四点净空 mm','前速 m/s','判定'],rows.map(p=>{
   const v=p.fields;
   return [label(p),sci(v.roll.max),sci(v.pitch.max),sci(v.height.max,1000),sci(v.minGap.max,1000),sci(v.u.max),cls(p.pass,p.pass?'通过':p.flags.join(' / '))];
  }))+
  '<details><summary>查看离水裕量、时长和相邻横摇误差</summary>'+
  tbl(['H · Hz','最大四点最小净空 mm','龙骨峰值 mm','离水累计 s','最长合格段 · 点数'],data.runs.map(r=>[r.config.H,fmt(1000*r.stats.peakMinGap,5),fmt(1000*r.stats.peakHeight,5),fmt(r.stats.drySteps/r.config.H,6),r.stats.longest]))+
  tbl(['相邻 H','横摇 RMS 差 °','最大差时刻 s','表观阶'],data.pairs.map(p=>[label(p),sci(p.fields.roll.rms),fmt(p.fields.roll.when,6),fmt(p.fields.roll.order,3)]))+
  '<p class="note">离水累计按有效离水端点数除以 H。表观阶会随限幅、触水和舍入波动。导出检验 JSON 可查看 12 个量的 RMS 差、极值时刻、事件两侧端点及细减粗的有符号时差。</p></details>';
}
bind('deep',()=>report('deep'));
