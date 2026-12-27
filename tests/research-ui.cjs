/* Headless JS unit harness with local event stubs. No browser or network. It cannot test pixel layout, browser permission dialogs or native downloads. */
'use strict';
const fs=require('node:fs'),assert=require('node:assert/strict'),vm=require('node:vm'),path=require('node:path');
const extract=require('../tools/extract.cjs');
const file=extract.mode('research'), scripts=extract.scripts('research');
const html=file.slice(0,file.indexOf('<script data-fl='));
const source=Object.entries(scripts).filter(([k])=>k!=='three.min.js').map(x=>x[1]).join('\n;\n');
assert(!/<script [^>]*src|<link |<iframe|<object /i.test(html));
const nodes={},all=[],exportsClicked=[];
const attr=(s,k)=>s.match(new RegExp('(?:^|\\s)'+k+'="([^"]*)"'))?.[1]||'';
function node(tag,attrs=''){
 const id=attr(attrs,'id'), events={};
 let content='';
 const e={tag,id,hidden:attrs.includes('hidden'),disabled:attrs.includes('disabled'),dataset:{page:attr(attrs,'data-page')},value:attr(attrs,'value'),min:attr(attrs,'min'),max:attr(attrs,'max'),style:{},classList:{toggle(){}},
 className:'',scrollIntoView(){},remove(){},setAttribute(k,v){this[k]=v},getBoundingClientRect(){return {left:0,width:760}},
 addEventListener(k,f){(events[k]??=[]).push(f)},
 fire(k='click',obj={}){for(const fn of events[k]??[])fn.call(this,obj)},
 click(){if(tag==='a')exportsClicked.push(this.download);else this.fire()},
 get textContent(){return content},set textContent(s){content=String(s)},
 get innerHTML(){return content},set innerHTML(s){content=s;if(id==='events')for(const m of s.matchAll(/<button([^>]*id="ev_[^"]+"[^>]*)>/g)){delete nodes[attr(m[1],'id')];node('button',m[1])}for(const id of ['cursor','dataWarnings'])if(s.includes('id="'+id+'"')&&!nodes[id])node('dynamic','id="'+id+'"')},
 };
 if(id){assert(!nodes[id],'Duplicate id '+id);nodes[id]=e}
 all.push(e);return e;
}
for(const m of html.matchAll(/<([a-z][a-z0-9]*)\b([^>]*?)>/gi)){
 const tag=m[1],a=m[2];if(!attr(a,'id')&&!attr(a,'data-page'))continue;
 const e=node(tag,a);
 if(tag==='select'){
   const opts=Array.from(html.slice(m.index).split('</select>')[0].matchAll(/<option([^>]*)>([^<]*)</g));
   const q=opts.find(x=>x[1].includes('selected'))||opts[0];if(q)e.value=attr(q[1],'value')||q[2];
 }
}
const doc={getElementById:k=>nodes[k],querySelectorAll(sel){
 if(sel.includes('data-page')||sel==='nav button')return all.filter(x=>x.dataset.page);
 const form=html.split(sel.startsWith('#trim')?'<section id="trim"':'<section id="lab"')[1].split('</aside>')[0];
 return all.filter(e=>['input','select'].includes(e.tag)&&form.includes('id="'+e.id+'"'));
},createElement:k=>node(k),body:{append(){}}};
let fun=null;const delayed=[],hooks={};
doc.addEventListener=(k,f)=>{hooks[k]=f};
const blobs=[];
const ctx={console,document:doc,window:{scrollTo(){},addEventListener:(k,f)=>{hooks[k]=f}},performance:{now:()=>0},setTimeout:(f,ms)=>{let timer={f,ms};delayed.push(timer);return timer},clearTimeout:t=>{t.dead=true},requestAnimationFrame:f=>{fun=f;return 1},cancelAnimationFrame:()=>{fun=null},Blob,URL:{createObjectURL:b=>{blobs.push(b);return 'blob:'+blobs.length},revokeObjectURL(){}}};
const turn=()=>new Promise(resolve=>setImmediate(resolve));
vm.runInNewContext(source,ctx,{filename:'RC2-embedded.js'});
const n=nodes,api=ctx.window.foilSession;
function ok(){assert(n.err.hidden,n.err.textContent)}
async function click(id){n[id].fire();await turn();ok()}
async function change(id,v){n[id].value=String(v);n[id].fire('change');await turn();ok()}
function fireBatch(){
 let t=delayed.filter(t=>t.ms===350&&!t.dead&&!t.ran).at(-1);
 assert(t);t.ran=true;t.f();
}
(async()=>{
 await turn();ok();
 assert.match(n.label.textContent,/未形成/);assert.match(n.vpNote.textContent,/已回退/);
 assert.match(n.boat.innerHTML,/FOIL/);assert.match(n.paperGraph.innerHTML,/path/);assert.match(n.trimResult.innerHTML,/无可行解/);
 assert.equal(api.summary().case,'R');assert(!api.summary().is3D);
 assert(n.ev_firstDry.disabled);assert(n.ev_first.disabled);
 assert(!n.deep.hidden);assert.match(n.interpretation.textContent,/六档均未观察/);
 await click('touchPreset');assert.match(n.interpretation.textContent,/2.018 ms/);
 await click('deep');assert(api.summary().busy);await click('stopJob');assert(!api.summary().busy);
 // Render an actual six-grid payload via the fallback queue. Real calculation is also exercised in worker.cjs.
 const batch=ctx.FoilBatch;
 ctx.FoilBatch={run({kind,p}){assert.equal(kind,'deep');assert.equal(p.speed,2.64);return require('../results/R/R_2.64.json')}};
 await click('deep');fireBatch();await turn();ok();ctx.FoilBatch=batch;
 for(const pattern of ['首回触','事件绝对时差','480 → 15360','2.018229','0.520833','双缺失','四点净空','18.518815','23.561979'])assert(n.sResult.innerHTML.includes(pattern),pattern);
 assert(n.ev_first.disabled&&!n.ev_recontact.disabled);await click('ev_recontact');assert.match(n.evNote.textContent,/23.562500/);
 await click('fastPreset');assert.match(n.interpretation.textContent,/确认于 18.622917/);assert.match(n.label.textContent,/持续/);
 await click('ev_firstDry');assert.equal(api.summary().t,15.733333333333333);
 assert.match(n.evNote.textContent,/15.729167/);assert.match(n.evNote.textContent,/4.167 ms/);
 await click('backRow');assert.equal(api.summary().t,15.725);
 await click('nextRow');await click('ev_first');assert.equal(api.summary().t,17.625);
 const old=api.summary().t;
 await click('flatView');await click('play');
 const stale=fun;assert(stale);api.setActive(false);assert(!fun);stale(3600000);assert(!fun);
 api.setActive(true);assert.equal(api.summary().t,old);assert(!api.summary().playing);
 await click('firstRow');await click('backRow');assert.equal(api.summary().t,0);
 n.t.value='4800';n.t.fire('input');await click('nextRow');assert.equal(api.summary().t,40);
 await click('gotoConv');await click('refine');assert(api.summary().busy);
 api.setActive(false);assert(!api.summary().busy);assert(n.exportStudy.disabled);assert.match(n.sResult.textContent,/取消/);api.setActive(true);
 await click('refine');fireBatch();await turn();ok();assert.match(n.sResult.innerHTML,/连续两次满足/);assert.match(n.sResult.innerHTML,/480 → 1920/);assert.match(n.sResult.innerHTML,/0.520833/);await click('exportStudy');
 await click('sweep');fireBatch();await turn();ok();assert.match(n.sResult.innerHTML,/120 \/ 10/);
 all.find(e=>e.dataset.page==='lab').fire();
 n.H.value='1920';await click('run');assert(api.summary().busy);await click('stopJob');assert.match(n.pending.textContent,/取消/);assert.equal(api.summary().t,40);
 n.H.value='240';await click('run');assert(n.deep.hidden);assert.match(n.interpretation.textContent,/重新细化/);
 await click('refine');fireBatch();await turn();ok();assert.match(n.sResult.innerHTML,/240 → 960/);assert(!n.sResult.innerHTML.includes('1920 →'));
 await click('nominalPreset');await click('atQuarter');await change('armEstimate','fixed');await click('run');assert.match(n.interpretation.textContent,/17.071/);
 await change('armEstimate','match');await click('run');assert.match(n.interpretation.textContent,/15.815/);
 await click('saveCSV');await click('saveJSON');await click('example');assert.match(n.comparison.innerHTML,/合成演示/);await click('trialSave');
 const defaults={rudder:0,target:.14,wave:.012,period:1.8,heading:35,mass:12,area:.065,cd0:.016,limit:3.4,ballastMass:1.6,kp:1.5,ki:.22,kd:.48,trim:0,shift:0,control:'foil',offset:.001,throttle:.7};
 assert.throws(()=>api.importClassic({...defaults,rudder:.1}));
 assert.equal(api.summary().case,'R');
 api.importClassic(defaults);assert.equal(api.summary().case,'F');assert.equal(api.summary().t,0);
 assert.equal(n.H.value,'120');assert.equal(n.offset.value,'1');assert.match(n.label.textContent,/超界/);
 assert(n.deep.hidden);assert(n.threeView.disabled&&n.ev_firstDry.disabled&&n.trialSave.disabled);
 await click('ev_over');assert.equal(api.summary().t,9.725);
 n.H.value='240';await click('run');assert.match(n.label.textContent,/持续/);
 await click('replay');fireBatch();await turn();ok();assert.match(n.sResult.innerHTML,/7680/);
 api.importClassic({...defaults,control:'pid',offset:-.002,throttle:.76});assert.equal(api.summary().case,'P');assert.equal(n.offset.value,'-2');
 await change('scenario','R');await click('check');assert.equal((n.checks.innerHTML.match(/>通过</g)||[]).length,6);
 n.tM.value='10';await click('solve');assert.match(n.trimResult.innerHTML,/内有解/);
 await click('trimSave');await change('paperSelect',13);await click('paperSave');await click('template');
 assert.equal(exportsClicked.length,7);
 const sameLab=JSON.stringify(api.summary());await click('scOpen');assert.equal(api.summary().page,'scenarios');
 assert.match(n.scEvidence.innerHTML,/7\.12/);assert.match(n.scEvidence.innerHTML,/14\.28/);
 assert(!/NaN|undefined/.test(n.scEvidence.innerHTML+n.scLedger.innerHTML+n.scStatic.innerHTML));
 assert.match(n.scLedger.innerHTML,/2552\.457/);assert.match(n.scTrimFlag.textContent,/无水平解/);
 assert.equal(n.sc_xf.value,'0');assert(n.scJSON.disabled&&n.scCSV.disabled);
 await click('scRear');assert.equal(n.sc_xr.value,'33.5');assert.match(n.scPreviewData.innerHTML,/持续翼航/);assert.match(n.scTrimFlag.textContent,/可行/);
 await click('scCheck');assert(api.summary().busy);api.setActive(false);assert(!api.summary().busy);api.setActive(true);assert.match(n.scMessage.textContent,/已取消/);
 await click('scRun');assert(api.summary().busy);all.find(e=>e.dataset.page==='lab').fire();assert.equal(JSON.stringify(api.summary()),sameLab);
 await click('scOpen');await click('scCheck');n.sc_xg.value='20';n.sc_xg.fire('input');assert(!api.summary().busy);assert(n.scRun.disabled);assert.match(n.scMessage.textContent,/质心/);
 for(const v of ['','NaN','Infinity','0x10','-15.00001']){n.sc_xg.value=v;n.sc_xg.fire('input');assert(n.scCheck.disabled&&n.scCSV.disabled)}
 await click('scReset');await change('scPolicy','matched');await click('scBoth');
 await click('scRun');fireBatch();await turn();ok();assert(!n.scDynamic.hidden&&!n.scCSV.disabled);
 assert.match(n.scEvents.innerHTML,/持续翼航/);assert(!/NaN|undefined|Infinity/.test(n.scEvents.innerHTML+n.scGraph.innerHTML));
 await change('scQuantity','pitch');await click('scPeak');assert.match(n.scRead.textContent,/°/);assert.match(n.scDelta.textContent,/RMS/);
 await click('scCSV');await click('scJSON');await change('scGroup','all');await click('scArchive');
 assert.equal(exportsClicked.length,10);
 const lines=async b=>{
  const raw=Buffer.from(await b.arrayBuffer());assert.equal(raw.subarray(0,3).toString('hex'),'efbbbf');
  const s=raw.subarray(3).toString('utf8');assert(!/\r(?!\n)|(?<!\r)\n/.test(s));assert(s.endsWith('\r\n'));return s.slice(0,-2).split('\r\n');
 };
 const csv=await lines(blobs.at(-3)),v=JSON.parse(await blobs.at(-2).text()),cat=await lines(blobs.at(-1));
 assert.equal(v.id,'slope_cap_3');assert.equal(v.mode,'matched');assert.equal(v.validated,false);assert.equal(v.pass,null);
 assert.equal(csv.length,4802);assert.equal(cat.length,219);assert.equal(cat.filter(x=>x.includes('持续翼航')).length,25);
 assert.equal(csv.slice(1).join('\n'),ctx.Study.toCSV(ctx.FoilSensitivity.pairedRows(v)).trim().split('\n').slice(1).join('\n'));
 for(const [i,line] of csv.slice(1).entries()){
  const rr=line.split(',');assert.equal(+rr[0],i/120);assert.equal(rr.length,csv[0].split(',').length);
  for(const tag of ['base','trial']){
   const key=csv[0].split(',').indexOf(tag+'_keel_m');assert(key>0);assert.equal(+rr[key],v[tag].samples[i].height);
  }
 }
 const template=await lines(blobs[6]);assert(template.length>=1);
 await click('scWeak');assert(n.scJSON.disabled&&n.scDynamic.hidden);assert.match(n.scStatic.innerHTML,/-1\.852/);
 await change('scPreset','cap_max');assert.match(n.scPreviewData.innerHTML,/未离水/);assert.match(n.scTrimFlag.textContent,/可行/);
 // Independent thread test executes the full solver. Inject its schema here for fast UI verification.
 const engine=ctx.FoilSensitivity;
 ctx.FoilSensitivity={...engine,compare(input){assert.equal(input.p.cap,1.05);assert(input.refine);const d=require('../results/sensitivity/details.json').find(x=>x.id==='cap_max'&&x.mode==='matched');return {...v,...input,pass:d.pass,checks:d.checks}}};
 await click('scCheck');fireBatch();await turn();ok();ctx.FoilSensitivity=engine;assert.match(n.scGrid.innerHTML,/480 → 1920/);
 n.sc_cap.value='0.97';n.sc_cap.fire('input');assert(n.scCSV.disabled&&n.scDynamic.hidden);assert.equal(n.scPreset.value,'custom');
 all.find(e=>e.dataset.page==='lab').fire();assert.equal(JSON.stringify(api.summary()),sameLab);
 console.log('PASS R scenario UI | input errors, cancel via edit/navigation/suspension, overlays and cursor, 4801 paired rows, JSON and 218 archived records exported to in-memory blobs. Mock DOM only.');

 await click('play');doc.hidden=true;hooks.visibilitychange();assert(!fun);doc.hidden=false;
 await click('firstRow');
 let count=0;ctx.ResearchView={create:()=>({render(f){count++;assert.equal(f.s.t,0);return true},camera(){},dispose(){}})};
 await click('threeView');assert(count===1&&api.summary().is3D);assert.equal(n.boat.style.display,'none');
 api.setActive(false);api.setActive(true);assert.equal(count,2);hooks.pagehide();assert(!api.summary().is3D);
 console.log('PASS integrated research UI | native event snapping, single sample, fallback, suspend, cancellation, selected grid, six-grid fixture, deep cancel, refine/sweep/replay, seven original export requests, guarded imports, six self-checks. Mock DOM.');
})().catch(e=>{console.error(e);process.exitCode=1});
