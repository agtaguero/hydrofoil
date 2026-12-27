/* Cancel stale calculations when a mode is suspended or replaced.
   Data payload contains no executable user inputs. Browser-only worker is local. */
(() => {
'use strict';
const ids=['baseline.js','craft.js','study.js','accuracy.js','batch.js','scenario-craft.js','dry-trim.js','sensitivity.js'];
const listener='\nself.onmessage=e=>{try{self.postMessage({ok:true,data:e.data.kind===\'sensitivity\'?FoilSensitivity.compare(e.data.p):FoilBatch.run(e.data)})}catch(x){self.postMessage({ok:false,error:String(x.message||x)})}};';
const code=doc=>ids.map(id=>doc.querySelector('script[data-fl="'+id+'"]').textContent).join('\n;\n')+listener;
function create(mark){
 let current=null;
 function stop(){
  if(!current)return;
  const r=current;current=null;
  if(r.handle!=null)clearTimeout(r.handle);
  if(r.worker)r.worker.terminate();
  if(r.link)URL.revokeObjectURL(r.link);
  r.finish(null);mark(null);
 }
 function start(task){
  stop();
  return new Promise((finish,fail)=>{
   const r={finish};current=r;
   function settle(data,error){
    if(current!==r)return;
    current=null;
    if(r.worker)r.worker.terminate();
    if(r.link)URL.revokeObjectURL(r.link);
    mark(null);
    if(error)fail(Error(error));else finish(data);
   }
   function local(){
    if(current!==r||r.local)return;
    r.local=true;
    if(r.worker){r.worker.terminate();r.worker=null}
    if(r.link){URL.revokeObjectURL(r.link);r.link=null}
    mark('本地后台线程不可用。即将在前台计算，期间页面可能短时忙碌。');
    r.handle=setTimeout(()=>{
     if(current!==r)return;
     try{settle(task.kind==='sensitivity'?FoilSensitivity.compare(task.p):FoilBatch.run(task))}catch(e){settle(null,e.message)}
    },350);
   }
   mark('正在本机计算 · 切换模式会取消本次计算');
   try{
    if(typeof Worker!=='function')return local();
    r.link=URL.createObjectURL(new Blob([code(document)],{type:'text/javascript'}));
    const w=r.worker=new Worker(r.link);
    w.onmessage=e=>{if(!r.local)settle(e.data.data,e.data.ok?null:e.data.error)};
    w.onerror=e=>{e.preventDefault?.();local()};
    w.onmessageerror=()=>settle(null,'无法传回结果');
    w.postMessage(task);
   }catch{local()}
  });
 }
 return Object.freeze({start,stop,pending:()=>current!==null});
}
globalThis.FoilJobs=Object.freeze({create,code});
})();
