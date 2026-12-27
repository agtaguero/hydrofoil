// Same-origin srcdoc, local immutable sources only. No window messages, network or eval.
(() => {
'use strict';
const $=id=>document.getElementById(id);
const bundle=JSON.parse($('embedded').textContent);
const tabs=['classic','research'], panels=new Map(), guide=$('guide');
const titles={classic:'经典航行',research:'直航研究'};
let current=null,busy=false,hold=false,lastTarget='classic',taking=null;
function source(k){
 if(!tabs.includes(k))throw Error('未知模式');
 return bundle[k].replace('/*THREE_LOCAL*/',()=>bundle.three);
}
function download(k){
 const blob=new Blob([source(k)],{type:'text/html;charset=utf-8'}),a=document.createElement('a');
 a.download='FoilLab_'+k+'_RC2_2.html';a.href=URL.createObjectURL(blob);document.body.appendChild(a);a.click();a.remove();
 setTimeout(()=>URL.revokeObjectURL(a.href),5000);
}
function syncMode(){
 for(const k of tabs){
  $(k).setAttribute('aria-pressed',String(k===current));
  $(k).disabled=busy;
 }
 $('aboutSwitch').disabled=busy;
 $('scope').textContent=current==='research'?'R 四自由度直航 · F/P 回归 · 未实船验证':'经典教学物理 · 120 Hz · 可驾驶';
 document.title='FoilLab 2 · '+titles[current||'classic'];
}
function suspend(rec){
 if(!rec)return;
 rec.api.setActive(false);
 rec.frame.hidden=true;
}
function resume(rec){
 if(!rec)return;
 rec.frame.hidden=false;
 rec.api.setActive(!document.hidden&&!hold);
 if(!document.hidden&&!hold)try{rec.frame.contentWindow.focus()}catch{}
}
function mount(k){
 return new Promise((resolve,reject)=>{
  const f=document.createElement('iframe');
  f.title=titles[k];f.id=k+'Panel';
  let settled=false;
  function done(e,api){
   if(settled)return;settled=true;clearTimeout(timer);f.onload=null;f.onerror=null;
   if(e){f.remove();reject(e)}else resolve({api,frame:f});
  }
  const timer=setTimeout(()=>done(Error('无法初始化本地模块')),15000);
  f.onload=()=>{
   try{
    const api=f.contentWindow.foilSession;
    if(!api||!api.setActive||!api.summary)throw Error('浏览器未启动内嵌模块');
    api.summary();done(null,api);
   }catch(e){done(e)}
  };
  f.onerror=()=>done(Error('载入失败'));
  f.srcdoc=source(k);$('dock').appendChild(f);
 });
}
async function select(k,transfer=null){
 if(busy||!tabs.includes(k))return;
 if(k===current&&!transfer){resume(panels.get(current));return}
 const before=panels.get(current);
 busy=true;lastTarget=k;syncMode();
 $('retry').hidden=true;$('progress').textContent='正在打开'+titles[k]+'…';$('feedback').hidden=false;
 let rec;
 try{
  suspend(before);
  rec=panels.get(k)||await mount(k);
  panels.set(k,rec);
  resume(rec);
  if(transfer)await rec.api.importClassic(transfer);
  current=k;
  $('feedback').hidden=true;
 }catch(e){
  if(rec&&rec!==before)suspend(rec);
  resume(before);
  const note='打开失败。请从「模式说明」单独导出页面，使用完整浏览器。';
  if(before){$('feedback').hidden=true;window.alert(note+' '+e.message)}
  else{$('progress').textContent=note;$('retry').hidden=false}
 }finally{busy=false;syncMode()}
}
function describe(){
 if(hold||busy)return;
 hold=true;
 panels.get(current)?.api.setActive(false);
 let stats;
 try{stats=panels.get(current)?.frame.contentWindow.FoilPulse?.read()}catch{}
 $('pulse').textContent=stats?stats.name+' · '+stats.n+' 次 · 中位 '+stats.median.toFixed(2)+' ms · P95 '+stats.p95.toFixed(2)+' ms · 超过 50 ms 共 '+stats.above50+' 次':'请先播放一段轨迹或驾驶，再查看此处。';
 $('handoff').hidden=current!=='classic'||busy;
 taking=null;
 if(!$('handoff').hidden){
  const p=panels.get('classic').api.parameterSnapshot();
  const x=FoilBridge.offer(p);
  $('transfer').hidden=$('warning').hidden=!x.ok;
  $('details').textContent=x.ok?
    '将按当前显示的参数从静止重算 20 s，采用 '+x.config.case+' 基线，油门 '+Math.round(p.throttle*100)+'%，固定偏置 '+(p.offset*1000).toFixed(1)+' mm。所有时钟初始设为 120 Hz。可再单独细化积分步长。':x.reason;
  if(x.ok)taking=Object.freeze({...p});
 }
 try{guide.showModal()}catch{
  guide.setAttribute('open','');guide.classList.add('plain');
  $('dock').inert=true;$('top').inert=true;
 }

}
for(const k of tabs)$(k).addEventListener('click',()=>select(k));
$('aboutSwitch').addEventListener('click',describe);
function closeGuide(){
 if(!guide.classList.contains('plain'))return guide.close();
 guide.removeAttribute('open');guide.classList.remove('plain');
 $('dock').inert=false;$('top').inert=false;afterClose();
}
$('close').addEventListener('click',e=>{e.preventDefault();closeGuide()});
let importing=null;
$('transfer').addEventListener('click',()=>{if(taking){importing=taking;closeGuide()}});
guide.addEventListener('close',afterClose);
function afterClose(){
 hold=false;
 if(importing){
  const x=importing;importing=null;select('research',x);
 }else if(!busy)resume(panels.get(current));
}
$('oneClassic').addEventListener('click',()=>download('classic'));
$('oneResearch').addEventListener('click',()=>download('research'));
$('retry').addEventListener('click',()=>select(lastTarget));
document.addEventListener('visibilitychange',()=>{
 if(!busy)panels.get(current)?.api.setActive(!document.hidden&&!hold);
});
select(location.hash==='#research'?'research':'classic');
})();
