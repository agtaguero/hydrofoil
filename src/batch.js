(() => {
'use strict';
function run({kind,p}){
 if(kind==='run')return Study.run(p);
 if(kind==='refine')return p.case==='R'?RAccuracy.refine(p):Study.refine(p);
 if(kind==='deep'&&p.case==='R'&&(p.H??480)===480)return RAccuracy.refine(p,RAccuracy.grid);
 if(kind==='sweep')return {runs:Study.clocks(p,p.H)};
 if(kind!=='replay'||p.case==='R')throw Error('该模型不支持固定输入回放');
 const ref=Study.run({...p,H:7680,C:120,Z:120,F:120,A:120});
 return {reference:ref.config,runs:[120,240,480,960,1920,3840,7680].map(h=>{
  const r=Baseline.replay(ref,h,8);return {config:r.config,metrics:r.metrics};
 })};
}
globalThis.FoilBatch=Object.freeze({run});
})();
