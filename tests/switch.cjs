/* Test the actual shell script. A tiny synthetic frame & dialog boundary replaces the browser. */
'use strict';
const ex=require('../tools/extract.cjs'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs'),path=require('node:path');
const doc=ex.html(),src=[...doc.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(x=>x[1]).join('\n;');
const bank=doc.split('<script type="application/json" id="embedded">')[1].split('</script>')[0];
const def={rudder:0,target:.14,wave:.012,period:1.8,heading:35,mass:12,area:.065,cd0:.016,
 limit:3.4,ballastMass:1.6,kp:1.5,ki:.22,kd:.48,trim:0,shift:0,control:'pid',offset:.008,throttle:.72};
const turn=()=>new Promise(ok=>setImmediate(ok));
function env(hash=''){
 const list=new Map(),frames={},alerts=[],files=[],pending=[];
 function el(id){
  const events={},cl=new Set();
  return {id,hidden:false,open:false,disabled:false,classList:{add:v=>cl.add(v),remove:v=>cl.delete(v),contains:v=>cl.has(v)},remove(){this.removed=true},setAttribute(k,v){this[k]=v},removeAttribute(k){delete this[k]},
  addEventListener(k,f){events[k]=f},fire(k){events[k]?.({preventDefault(){}})},
  click(){if(!this.disabled)this.fire('click');if(this.download)files.push(this.download)},
  showModal(){this.open=true},close(){this.open=false;this.fire('close')}};
 }
 for(const m of doc.slice(0,doc.indexOf('<script type=')).matchAll(/\bid="([^"]+)"/g)){
  assert(!list.has(m[1]));list.set(m[1],el(m[1]));
 }
 const node=k=>list.get(k);
 list.set('embedded',{textContent:bank});
 node('dock').appendChild=f=>pending.push(f);
 const document=Object.assign(el('doc'),{getElementById:node,createElement:el,body:{appendChild(){}}});
 function load(k,fail=false){
  const f=pending.shift();assert.equal(f.srcdoc,ex.mode(k));assert.equal(f.id,k+'Panel');
  if(fail){f.onerror();assert(f.removed);return}
  const api={active:true,focus:0,n:0,ps:def,summary(){return {}},parameterSnapshot(){return this.ps},
   importClassic(p){this.got={...p};if(this.reject)return Promise.reject(Error('refused'))},setActive(a){this.active=a;this.n++}};
  f.contentWindow={foilSession:api,focus(){api.focus++;if(api.deny)throw Error('focus')}};
  frames[k]={f,api};f.onload();
 }
 const ctx={document,location:{hash},window:{alert:t=>alerts.push(t)},Blob,URL:{createObjectURL:()=>'',revokeObjectURL(){}},setTimeout:()=>1,clearTimeout(){}};
 vm.runInNewContext(src,ctx,{filename:'RC2-shell.js'});
 return {node,document,load,frames,pending,alerts,files,click:k=>node(k).click()};
}
(async()=>{
 const a=env(),{node,document,load,frames,click}=a;
 assert.equal(a.pending.length,1);click('research');assert.equal(a.pending.length,1);
 load('classic');await turn();const c=frames.classic.api;
 assert(c.active);assert(node('feedback').hidden);
 click('research');assert(!c.active&&frames.classic.f.hidden);load('research');await turn();
 const r=frames.research.api;assert(r.active&&!c.active);assert.match(node('scope').textContent,/未实船验证/);
 document.hidden=true;document.fire('visibilitychange');assert(!r.active&&!c.active);
 document.hidden=false;document.fire('visibilitychange');assert(r.active&&!c.active);
 r.deny=true;const before=r.focus;click('research');assert.equal(r.focus,before+1);
 for(let i=0;i<100;i++){
  click('classic');assert(c.active&&!r.active);click('research');assert(!c.active&&r.active)
 }
 assert(!a.pending.length);assert(!r.got);
 click('classic');click('aboutSwitch');assert(!c.active&&!r.active);
 click('transfer');await turn();assert.deepEqual(r.got,def);assert(r.active&&!c.active);
 click('classic');c.ps={...def,rudder:.1};click('aboutSwitch');assert(node('transfer').hidden);click('close');assert(c.active);
 c.ps=def;r.reject=true;click('aboutSwitch');click('transfer');await turn();assert(!r.active&&c.active&&a.alerts.length===1);
 node('guide').showModal=()=>{throw Error('not supported')};click('aboutSwitch');assert(node('dock').inert);
 click('oneClassic');click('oneResearch');assert.equal(a.files.length,2);click('close');assert(c.active&&!node('dock').inert);
 const b=env('#research');b.load('research',true);await turn();assert(!b.node('retry').hidden);
 b.click('retry');b.load('research');await turn();assert(b.frames.research.api.active);
 b.click('classic');b.load('classic',true);await turn();assert(b.frames.research.api.active&&b.alerts.length===1);
 console.log('PASS switch | 100 round trips, only two mounts, visibility, focus-denied, transfer guards, rollback, dialog fallback, two download requests, initial failure/retry, alternate entry. Mock frames.');
})().catch(e=>{console.error(e);process.exitCode=1});
