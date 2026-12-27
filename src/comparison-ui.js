// Same closure as the research UI. No write to the lab's active or sim variables.
function excelText(s){return '\uFEFF'+s.replace(/^\uFEFF/,'').replace(/\r\n?|\n/g,'\r\n')}
let scenarioData=null,scenarioSerial=0;
function scenarioStopped(){
 scenarioSerial++;msg('scMessage','对照已取消。请重新运行。');
 $('scRun').disabled=$('scCheck').disabled=false;
}
(()=>{
 const S=FoilSensitivity,db=FoilCatalog,design=S.design();
 const find=id=>design.find(r=>r.id===id);
 const policyName=p=>p==='fixed'?'固定名义估计':'随情景更新';
 const noTime=t=>t===null?'未发生':fmt(t,6);
 const scale=k=>['minGap','height','ballast'].includes(k)?1000:1;
 const unit=k=>({minGap:'mm',height:'mm',ballast:'mm',u:'m/s',roll:'°',pitch:'°'})[k]||'N';
 const quantity=()=>$('scQuantity').value;
 function parameters(){
  const values={};
  for(const s of S.spec){
   const value=$('sc_'+s.key).value;
   if(!value.trim()||!/^[-+]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(value.trim()))throw Error('请填写有效数字 · '+s.name);
   values[s.key]=Number(value);
  }
  return S.validate(values);
 }
 const d=db.dry,t=db.tail,w=db.work;
 el('scEvidence', [['前翼配平缺口',d.explicitArms.extrapolated.frontZ-d.frontMax,'N'],['末窗艇底支撑',t.buoy,'N'],['可用推力余量',t.available-t.thrust,'N']]
  .map(([k,v,u])=>'<div><span>'+k+'</span><b>'+fmt(v,2)+' '+u+'</b></div>').join(''));
 el('scLedger','<p>名义 H=480 Hz。末 5 秒各翼提供的竖向合力低于艇重，艇底仍在支撑。末 50 次控制均先触及分配器的前翼容量约束。定速水平时即使后翼补足总重，仍缺 '+fmt(d.explicitArms.atLimit.moment*-1,3)+' N·m 抬艏矩。</p>'+
  tbl(['末窗平均力 N','前翼','后翼','艇底','支柱','重力','推进'],[
    ['竖向',t.frontZ,t.aftZ,t.buoy,0,t.gravity,0],['纵向',t.frontX,t.aftX,t.hullX,t.postX,0,t.thrust]
  ].map(([k,...v])=>[k,...v.map(x=>fmt(x,3))]))+
  tbl(['纵摇矩 N·m','翼竖向力','水平力合计','艇底支撑','阻尼','净矩'],[['抬艏为正',...[t.pitchFrontZ+t.pitchAftZ,t.pitchHorizontal,t.pitchBuoy,t.pitchDamping,t.pitchNet].map(x=>fmt(x,6))]])+
  '<p>40 s 机械能变化 '+fmt(w.deltaEnergy,4)+' J，推进功 '+fmt(w.propellerRK,4)+' J，导轨功 '+fmt(w.cartRK,6)+' J，偏载功 '+fmt(w.biasExact,6)+' J，耗散 '+fmt(w.lossRK,4)+' J。独立梯形积分的终点能量差 '+w.energyMinusNetTrap.toExponential(3)+' J。未计电机和舵机电耗。收支自洽不能证明实艇准确。</p>');
 el('scSource','<p>来源为退修稿第 3 页图 4、第四页组装质量和第五页目标速度，以及 RC2.1 的模型假设。名义 41.7 kg 与 2.60 m/s 缺同航次联测证明。范围是对称的数值试探，无法解释为公差、置信区间或设计建议。</p><ul>'+
   S.spec.map(s=>'<li><b>'+s.name+' · '+s.unit+'</b>　'+s.source+'</li>').join('')+
   '</ul><p>两种策略都采用原控制逻辑和时钟。作用点与质心位移以毫米输入。质心变化后保持惯量假设、支柱站位和导轨绝对高度。后续需逐次称重、实测压力中心和极线、推力曲线、翼角反馈、同步姿态和独立离水视频。</p>');
 function invalidate(){
  scenarioSerial++;
  if(pendingKind==='sensitivity')cancelJob();
  scenarioData=null;
  $('scJSON').disabled=$('scCSV').disabled=$('scDynamic').hidden=true;
  $('scPreview').hidden=false;$('scCheck').disabled=$('scRun').disabled=false;
 }
 function preview(){
  invalidate();
  const mode=$('scPolicy').value,id=$('scPreset').value;
  msg('scPolicyNote',mode==='fixed'?'被控对象改变，控制器仍用名义参数。':'分配器与推力模型使用情景参数，控制律和增益不变。');
  try{
   const p=parameters(),c=S.config(p,mode,480),b=DryTrim.solve(Craft.defaults),r=DryTrim.solve(c);
   msg('scTrimFlag',r.ok?'水平解可行':'约束下无水平解');
   $('scTrimFlag').className=r.ok?'sc-ok':'sc-no';
   const item=(label,key)=>[label,fmt(b[key],3),fmt(r[key],3)];
   el('scStatic',tbl(['量','名义','情景'],[
    ['前 / 后力臂 m','0.600 / 0.450',fmt(c.frontArm,5)+' / '+fmt(c.rearArm,5)],
    item('前翼需求 N','frontLift'),item('前翼上限 N','frontMax'),item('前翼余量 N','frontMargin'),
    item('后翼余量 N','rearMargin'),item('推力需求 N','thrust'),item('推力上限 N','thrustMax'),item('推力余量 N','thrustMargin')
   ])+'<p class="note">支柱阻力 '+fmt(r.strutDrag)+' N，前翼 CL 需求 '+fmt(r.frontCL,4)+'，受限上界 '+fmt(r.clMax,4)+'。'+
    (r.minMoment==null?'支撑与推力约束没有公共区间。':'抬艏补偿矩区间 ['+fmt(r.minMoment)+', '+fmt(r.maxMoment)+'] N·m。')+'</p>');
   const archived=db.catalog.filter(a=>a.id===id&&S.spec.every(s=>p[s.key]===find(id).p[s.key]));
   el('scPreviewData',archived.length?tbl(['估计策略','模型分类','首离水 s','翼航回记 s','末窗高度 mm'],archived.map(a=>[policyName(a.mode),a.type,noTime(a.dry),noTime(a.first),fmt(a.height*1000)])):'<p>自定义输入没有对应的预计算记录，运行对比后可查看结果。</p>');
   msg('scMessage','尚未运行本次对比。默认 480 Hz，细化另算 960 和 1920 Hz。');
  }catch(error){
   msg('scStatic','');msg('scTrimFlag','输入待修正');msg('scPreviewData','未计算');msg('scMessage',error.message);
   $('scCheck').disabled=$('scRun').disabled=true;
  }
 }
 function preset(id){
  const entry=find(id);if(!entry)return preview();
  set('scPreset',id);
  for(const s of S.spec)set('sc_'+s.key,entry.p[s.key]);
  preview();
 }
 function library(){
  const f=$('scGroup').value;
  el('scLibrary',tbl(['编号','估计','配平','前翼余量 N','动态判定','首离水 s','末窗高度 mm','细化'],
   db.catalog.filter(a=>f==='all'||a.group===f||a.group==='nominal').map(a=>[a.id,policyName(a.mode),a.trim?'可行':'无解',fmt(a.margin),a.type,noTime(a.dry),fmt(a.height*1000),a.pass?'通过':'复查'])));
 }
 function cursor(){
  if(!scenarioData)return;
  const key=quantity(),i=Math.max(0,Math.min(4800,Math.round(Number($('scTime').value)))),f=scale(key);
  const a=scenarioData.base.samples[i],b=scenarioData.trial.samples[i];
  msg('scRead',fmt(a.t,4)+' s　名义 '+fmt(a[key]*f,4)+'　情景 '+fmt(b[key]*f,4)+'　差 '+fmt((b[key]-a[key])*f,4)+' '+unit(key)+(b.valid?'':' · 超界，仅诊断'));
  if($('scCursor'))$('scCursor').setAttribute('d','M'+(82+654*i/4800)+' 10v182');
 }
 function graph(){
  if(!scenarioData)return;
  const data=scenarioData,k=quantity(),sc=scale(k),a=data.base.samples,b=data.trial.samples;
  const yvals=a.concat(b).map(r=>r[k]*sc),lo=Math.min(...yvals),hi=Math.max(...yvals),pad=Math.max((hi-lo)*.07,.00001);
  const Y=v=>192-182*(v-lo+pad)/(hi-lo+2*pad),X=i=>82+654*i/4800;
  let text='';
  for(let j=0;j<=4;j++){
   const y=lo-pad+(hi-lo+2*pad)*j/4,x=X(j*1200);
   text+='<path d="M82 '+Y(y)+'H736" stroke="#d8e8e5"/><text x="75" y="'+(Y(y)+4)+'" text-anchor="end">'+fmt(y,hi-lo<.1?4:2)+'</text><text text-anchor="middle" x="'+x+'" y="212">'+(j*10)+' s</text>';
  }
  if(lo<=0&&hi>=0)text+='<path d="M82 '+Y(0)+'H736" stroke="#7c9da0" stroke-dasharray="2 3"/>';
  for(const [rows,col,dash] of [[a,'#006f66','none'],[b,'#ba5b17','6 3']]){
   const points=rows.map((v,i)=>fmt(X(i),2)+','+fmt(Y(v[k]*sc),2)).join(' ');
   text+='<polyline points="'+points+'" fill="none" stroke="'+col+'" stroke-width="2.2" stroke-dasharray="'+dash+'"/>';
  }
  el('scGraph','<g fill="#4d6e78" font-size="13">'+text+'<path id="scCursor" stroke="#233f4c" stroke-width="1.2"/></g>');
  const e=data.effect?.[k];$('scPeak').disabled=!e;
  msg('scDelta',e?'共同 120 Hz · 最大绝对差 '+(e.max*sc).toPrecision(5)+' '+unit(k)+'，首次在 '+fmt(e.when,5)+' s。RMS 差 '+(e.rms*sc).toPrecision(5)+' '+unit(k)+'。这是参数变化造成的轨迹差。':'工况超界，停止定量比较。');
  cursor();
 }
 function displayScenario(data){
  scenarioData=data;$('scPreview').hidden=true;$('scDynamic').hidden=false;
  msg('scTitle',data.id+' · '+policyName(data.mode));
  const sims=[data.base,data.trial];
  el('scEvents',tbl(['H=480','分类','首离水 s','首回触 s','翼航回记 s','末窗翼航 %'],sims.map((r,i)=>[
   i?'情景':'名义',r.type,noTime(r.times.firstDry),noTime(r.times.recontact),noTime(r.times.first),r.metrics.invalid?'超界':fmt(r.metrics.occupancy*100,2)]))+
   tbl(['末 5 秒','前速 m/s','龙骨 mm','艇底支撑 N','纵摇 °','横摇 RMS °'],sims.map((r,i)=>[i?'情景':'名义',
     fmt(r.metrics.meanU,5),r.metrics.invalid?'—':fmt(r.metrics.meanHeight*1000),fmt(r.tail.buoy),fmt(r.tail.pitch),fmt(r.metrics.rms,5)]))+
   '<p class="note">离水只检查四点干湿。翼航另需高度、翼力和姿态合格，并按连续 H 点回记。末 5 秒合格占比至少 90% 且有回记起点才标持续翼航。</p>');
 const ms=x=>x===null?'双缺失':x==='mismatch'?'不一致':fmt(x*1e3,4);
 el('scGrid',!data.refine?'<p class="note">当前只运行了 480 Hz。使用「对比并细化」可检查情景对积分率的敏感性。</p>':
  '<h3>同一情景的数值误差检查</h3><p class="'+(data.pass?'sc-ok':'sc-no')+'">'+(data.pass?'三组均满足 RC2.1 数值门槛':'存在不一致，需复核')+' · 不代表实船精度</p>'+
  tbl(['H → 更细档','高度差 mm','首离水差 ms','回触差 ms','翼航差 ms','状态'],data.checks.map(d=>[d.H+' → '+d.next,(d.fields.height.max*1000).toExponential(2),ms(d.gaps.firstDry),ms(d.gaps.recontact),ms(d.gaps.first),d.pass?'通过':d.flags.join(' / ')]))+
  '<p class="note">双缺失只表示双方均无事件。完整 JSON 另含确认时差、全部转换差、网格与工况参数、单位及来源说明。</p>');
 $('scCSV').disabled=$('scJSON').disabled=false;
 msg('scMessage',data.refine?'已完成名义与情景对比及情景三档复核。':'对比完成。可切换物理量或导出双轨迹。');
 set('scTime',2400);graph();
 }
 async function runComparison(refine){
  invalidate();const id=$('scPreset').value,request={p:parameters(),mode:$('scPolicy').value,refine};
  const job=++scenarioSerial;
  $('scRun').disabled=$('scCheck').disabled=true;
  msg('scMessage','正在本机计算，编辑输入或切换页面将取消。');
  try{
   const result=await runJob('sensitivity',request);
   if(!enabled||!result||job!==scenarioSerial||shown!=='scenarios')return;
   displayScenario({...result,id});
  }catch(e){msg('scMessage','本次对照未完成。'+e.message);throw e}
  finally{if(job===scenarioSerial){$('scRun').disabled=$('scCheck').disabled=false}}
 }
 for(const s of S.spec)bind('sc_'+s.key,()=>{set('scPreset','custom');preview()},'input');
 bind('scPolicy',preview,'change');bind('scPreset',()=>preset($('scPreset').value),'change');
 bind('scReset',()=>{set('scPolicy','fixed');preset('N')});
 for(const [id,key] of [['scRear','xr_max'],['scBoth','slope_cap_3'],['scWeak','thrust0_cutoff_0']])bind(id,()=>preset(key));
 bind('scRun',()=>runComparison(false));bind('scCheck',()=>runComparison(true));
 bind('scGroup',library,'change');bind('scQuantity',graph,'change');bind('scTime',cursor,'input');
 bind('scPeak',()=>{if(scenarioData?.effect){set('scTime',Math.round(scenarioData.effect[quantity()].when*120));cursor()}});
 bind('scGraph',e=>{
  const box=$('scGraph').getBoundingClientRect();
  if(!box.width||!scenarioData)return;
  set('scTime',Math.round(Math.max(0,Math.min(1,((e.clientX-box.left)*760/box.width-82)/654))*4800));cursor();
 });
 bind('scCSV',()=>{if(scenarioData)save('FoilLab_R_'+scenarioData.id+'_'+scenarioData.mode+'_120Hz.csv',Study.toCSV(S.pairedRows(scenarioData)))});
 bind('scJSON',()=>{if(scenarioData)save('FoilLab_R_'+scenarioData.id+'_'+scenarioData.mode+'.json',scenarioData)});
 bind('scArchive',()=>save('FoilLab_R_scenarios.csv',Study.toCSV(db.catalog.map(({id,...row})=>({id,...find(id).p,...row,validated:false})))));
 preset('N');library();
})();
