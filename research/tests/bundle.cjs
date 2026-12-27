/* Headless JS unit harness with local event stubs. No browser or network. It cannot test pixel layout, browser permission dialogs or native downloads. */
'use strict';
const fs=require('node:fs'),assert=require('node:assert/strict'),vm=require('node:vm'),path=require('node:path');
const file=fs.readFileSync(path.join(__dirname,'..','FoilLab_2.html'),'utf8');
const html=file.slice(0,file.indexOf('<script>'));
assert(!/<script [^>]*src|<link |<iframe|<object /i.test(html));
const source=file.split('<script>')[1].split('</script>')[0];
assert(!/\bfetch\(|XMLHttpRequest|WebSocket|sendBeacon/.test(source));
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
 get innerHTML(){return content},set innerHTML(s){content=s;for(const id of ['cursor','dataWarnings'])if(s.includes('id="'+id+'"')&&!nodes[id])node('dynamic','id="'+id+'"')},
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
let fun=null;
const ctx={console,document:doc,window:{scrollTo(){}},performance:{now:()=>0},setTimeout:f=>f(),requestAnimationFrame:f=>{fun=f;return 1},cancelAnimationFrame:()=>{fun=null},Blob,URL};
vm.runInNewContext(source,ctx,{filename:'FoilLab_2.html'});
const n=nodes,ok=()=>assert(n.err.hidden,n.err.textContent);
function click(id){n[id].fire();ok()}
function change(id,v){n[id].value=String(v);n[id].fire('change');ok()}
ok();
assert.match(n.modelTitle.textContent,/41.7/);
assert.match(n.label.textContent,/未形成/);
assert.match(n.trimResult.innerHTML,/无可行解/);
assert.match(n.paperGraph.innerHTML,/path/);
assert.match(n.diag.innerHTML,/4800/);
click('play');fun(50);click('play');
assert.match(n.boat.innerHTML,/FOIL/);assert(!n.boat.innerHTML.includes('NaN'));
n.t.value='0';n.t.fire('input');ok();assert.match(n.now.textContent,/0.00/);
change('quantity','height');click('check');
assert.equal((n.checks.innerHTML.match(/>通过</g)||[]).length,6);
click('atQuarter');change('armEstimate','fixed');click('run');assert.match(n.interpretation.textContent,/17.071/);
change('armEstimate','match');click('run');assert.match(n.interpretation.textContent,/15.815/);
click('atStation');click('run');assert.match(n.label.textContent,/未形成/);
n.speed.value='2.8';click('run');assert.match(n.label.textContent,/持续/);
click('saveCSV');click('saveJSON');click('gotoConv');assert(!n.conv.hidden);
click('refine');assert.match(n.sResult.innerHTML,/连续两次满足/);click('exportStudy');
click('sweep');assert.match(n.sResult.innerHTML,/120 \/ 10/);
change('scenario','F');n.H.value='120';click('run');assert.match(n.label.textContent,/超界/);
n.H.value='240';click('run');assert.match(n.label.textContent,/持续/);
click('replay');assert.match(n.sResult.innerHTML,/7680/);
click('example');assert.match(n.comparison.innerHTML,/合成演示/);click('trialSave');
change('scenario','P');assert.match(n.modelTitle.textContent,/双 PID/);click('reset');
change('paperSelect',13);click('paperSave');click('template');
n.tM.value='10';click('solve');assert.match(n.trimResult.innerHTML,/内有解/);
n.arms.value='arms';click('solve');assert.match(n.trimResult.innerHTML,/可行根数/);click('trimSave');click('tmReset');
n.tu.value='';n.solve.fire();assert(!n.err.hidden);click('tmReset');
assert(exportsClicked.length===7);assert(!n.diag.innerHTML.includes('NaN'));
console.log('PASS offline script | Node event stubs, three cases, playback, timeline, trim, clocks, data demo, seven export requests and six built-in smoke checks. No GUI rendering.');
