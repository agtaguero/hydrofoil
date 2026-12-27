// Apply five reversible session and measurement edits to the archived classic UI.
// The numerical kernel, clocks inside simStep and gameTick, courses and renderer are untouched.
'use strict';
const patches=[
 ["  const run=page==='race'?game.state==='run':running;",
  `  const run=page==='race'?game.state==='run':running;
  if(run)globalThis.FoilPulse?.tick(now,page==='race'?'驾驶挑战':'经典航行');
  else globalThis.FoilPulse?.pause();`],
 ["window.addEventListener('resize',()=>requestAnimationFrame(drawGraph));",
  `let flResize=null;
window.addEventListener('resize',()=>{
 if(flActive&&flResize===null)flResize=requestAnimationFrame(()=>{flResize=null;if(flActive)drawGraph()})
});`],
 ["function key(e){", "function key(e){\n if(!flActive)return;"],
 ["function animate(now){\n requestAnimationFrame(animate);",
  `let flActive=true,flFrame=null,flResumed=false;
function animate(now){
 if(!flActive)return;
 if(modal.open||page==='analysis')globalThis.FoilPulse?.pause();
 if(flResumed){prev=now;flResumed=false;drawGraph()}
 flFrame=requestAnimationFrame(animate);`],
 ["launch(8);switchPage('lab');requestAnimationFrame(animate);",
  `launch(8);switchPage('lab');flFrame=requestAnimationFrame(animate);
window.foilSession=Object.freeze({
 parameterSnapshot(){return page==='lab'?{...((replay<0)?p:hist[replay].p)}:null},
 summary(){return {page,game:game.state,active:flActive,running:page==='race'?game.state==='run':running,t:page==='race'?game.s.t:current().t,is3D:!!scene.is3D}},
 setActive(on){
  if(typeof on!=='boolean')throw TypeError('boolean required');
  if(on===flActive)return;
  flActive=on;keys={};
  if(!on){
   globalThis.FoilPulse?.pause();
   if(flFrame!==null)cancelAnimationFrame(flFrame);
   flFrame=null;
   if(flResize!==null){cancelAnimationFrame(flResize);flResize=null}
   if(page==='race')racePause();
   if(scene._pointers){
    for(const id of scene._pointers.keys())try{scene.canvas.releasePointerCapture(id)}catch{}
    scene._pointers.clear();
    if(scene.canvas)scene.canvas.style.cursor='grab';
   }
  }else{
   flResumed=true;scene._dirty=true;
   flFrame=requestAnimationFrame(animate);
  }
 }
});`]
];
function transform(text,reverse){
 for(const p of patches){
  const [a,b]=reverse?[p[1],p[0]]:p;
  const i=text.indexOf(a);
  if(i<0||i!==text.lastIndexOf(a))throw new Error('经典界面与审核版本不匹配');
  text=text.slice(0,i)+b+text.slice(i+a.length);
 }
 return text;
}
module.exports={integrate:s=>transform(s,false),restore:s=>transform(s,true)};
