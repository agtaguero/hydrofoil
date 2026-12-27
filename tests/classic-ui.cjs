/* Node-only contract test of the embedded v1 interaction code and its pause bridge.
   Uses the legacy JS and real v1 simulation modules. No browser, server or GPU. */
'use strict';
const fs=require('node:fs'), path=require('node:path'), vm=require('node:vm');
const {Blob}=require('node:buffer');
const assert=require('node:assert/strict');
const {createHash}=require('node:crypto');
const adapter=require('../tools/legacy.cjs');
const sourceDir=process.argv[2];
const archive=sourceDir?null:require('../tools/extract.cjs').classic();
const manifest=fs.readFileSync(path.join(__dirname,'../tools/v1.sha256'),'utf8').trim().split(/\r?\n/);
function load(name){
  const bytes=sourceDir?fs.readFileSync(path.join(sourceDir,name)):archive[name];
  assert.ok(bytes,'missing classic fixture '+name);
  const expected=manifest.find(s=>s.endsWith('  dist/'+name)).split(' ')[0];
  assert.equal(createHash('sha256').update(bytes).digest('hex'),expected,'unexpected classic fixture '+name);
  return Buffer.from(bytes).toString('utf8');
}
const html=load('index.html');
const modules=['dynamics.js','experiments.js','pilot.js'].map(name=>[name,load(name)]);
const original=load('lab.js'), lab=adapter.integrate(original);
assert.equal(adapter.restore(lab),original,'lifecycle transform must be reversible');

// Only the CSS selectors actually used by lab.js are implemented. Controls originate
// from the shipped HTML and the dynamically generated innerHTML, not a fabricated ID map.
class Target {
  constructor(){this.events=new Map()}
  addEventListener(name,fn){if(!this.events.has(name))this.events.set(name,[]);this.events.get(name).push(fn)}
  fire(type,props={}){
    const e={type,target:this,defaultPrevented:false,preventDefault(){this.defaultPrevented=true},...props};
    for(const fn of this.events.get(type)||[])fn(e);
    return e;
  }
}
function harness(){
  const records=[],downloads=[],blobs=new Map(),raf=new Map(),timers=new Map(),store=new Map();
  const document=new Target(),win=new Target();
  let time=1000,uid=0,scene,paint=0;
  const noop=()=>{};
  const g={setTransform:noop,clearRect(){paint++},fillRect:noop,fillText:noop,beginPath:noop,
    moveTo:noop,lineTo:noop,stroke:noop,arc:noop,fill:noop,save:noop,restore:noop,rotate:noop,
    translate:noop,scale:noop,setLineDash:noop,closePath:noop,measureText:t=>({width:7*String(t).length})};
  class Element extends Target {
    constructor(tag){
      super();this.tagName=tag.toUpperCase();this.children=[];this.dataset={};this.attributes={};
      this.style={setProperty(k,v){this[k]=String(v)}};this.clientWidth=600;this.clientHeight=240;
      this.id='';this.className='';this.textContent='';this.open=false;this.hidden=false;
      this.captures=new Set();
      const classes=()=>this.className.split(/\s+/).filter(Boolean);
      this.classList={
        contains:s=>classes().includes(s),
        add:s=>{this.className=Array.from(new Set([...classes(),s])).join(' ')},
        remove:s=>{this.className=classes().filter(q=>q!==s).join(' ')},
        toggle:(s,on)=>{if(on??!this.classList.contains(s))this.classList.add(s);else this.classList.remove(s)}
      };
    }
    setAttribute(key,v){
      this.attributes[key]=v;
      if(key.startsWith('data-'))this.dataset[key.slice(5)]=v;
      else if(key==='class')this.className=v;
      else if(key==='hidden')this.hidden=true;
      else if(key==='style')this.style.cssText=v;
      else this[key]=v;
    }
    set innerHTML(text){
      this._markup=text;this.children=[];
      for(const m of text.matchAll(/<([a-zA-Z][\w-]*)\b([^>]*)>/g)){
        const e=new Element(m[1]);
        for(const a of m[2].matchAll(/([\w-]+)(?:="([^"]*)")?/g))e.setAttribute(a[1],a[2]??'');
        this.children.push(e);
      }
    }
    get innerHTML(){return this._markup||''}
    *descendants(){for(const child of this.children){yield child;yield* child.descendants()}}
    closest(selector){return selector.split(',').includes(this.tagName.toLowerCase())?this:null}
    getContext(mode){assert.equal(mode,'2d');return g}
    showModal(){this.open=true}
    close(){this.open=false}
    setPointerCapture(id){this.captures.add(id)}
    releasePointerCapture(id){this.captures.delete(id)}
    click(){assert.equal(this.tagName,'A');downloads.push({name:this.download,blob:blobs.get(this.href)})}
  }
  document.body=new Element('body');document.hidden=false;
  document.body.innerHTML=html.match(/<body[^>]*>([\s\S]*?)<\/body>/i)[1].replace(/<script[\s\S]*?<\/script>/gi,'');
  document.createElement=tag=>new Element(tag);
  document.getElementById=id=>Array.from(document.body.descendants()).find(e=>e.id===id)||null;
  document.querySelectorAll=s=>{
    const all=Array.from(document.body.descendants());
    if(s==='nav button')return all.filter(e=>e.tagName==='BUTTON'&&e.dataset.page);
    if(s==='#cameras [data-do^="cam:"]')return all.filter(e=>e.dataset.do?.startsWith('cam:'));
    if(s==='[data-key]')return all.filter(e=>e.dataset.key);
    if(s.startsWith('[data-key='))return all.filter(e=>e.dataset.key===s.split('"')[1]);
    if(s.endsWith(' canvas'))return Array.from(document.getElementById(s.split(' ')[0].slice(1)).descendants()).filter(e=>e.tagName==='CANVAS');
    if(s.startsWith('#'))return all.filter(e=>e.id===s.slice(1));
    if(s.startsWith('.'))return all.filter(e=>e.classList.contains(s.slice(1)));
    throw Error('Unexpected selector '+s);
  };
  document.querySelector=s=>document.querySelectorAll(s)[0]||null;
  class SceneSpy {
    constructor(el){
      assert.equal(el.id,'scene');scene=this;this._pointers=new Map();this.canvas=new Element('canvas');
      this.is3D=false;this.resets=0;this.camera='';
    }
    update(s,p,gates,next,dt){records.push({s:{...s},p:{...p},gates:gates.length,target:gates[next]?{...gates[next]}:null,next,dt})}
    cameraMode(m){this.camera=m}
    resetView(){this.resets++}
  }
  Object.assign(win,{window:win,self:win,document,FoilScene:SceneSpy,devicePixelRatio:1,Blob,scrollTo:noop,
    performance:{now:()=>time},
    requestAnimationFrame(fn){raf.set(++uid,fn);return uid},
    cancelAnimationFrame(id){raf.delete(id)},
    setTimeout(fn,ms){timers.set(++uid,{fn,due:time+ms});return uid},
    clearTimeout(id){timers.delete(id)},
    localStorage:{getItem:k=>store.get(k)??null,setItem:(k,v)=>store.set(k,v)},
    URL:{createObjectURL(blob){const key='blob:local-'+(++uid);blobs.set(key,blob);return key},
      revokeObjectURL:k=>blobs.delete(k)}
  });
  // VM is a deterministic realm for trusted, hash-checked sources, not a security sandbox.
  const ctx=vm.createContext(win);
  for(const [filename,src] of [...modules,['lab.js',lab]])vm.runInContext(src,ctx,{filename,timeout:5000});
  const session=win.foilSession;
  const summary=()=>({...session.summary()});
  function frame(ms=100){
    time+=ms;
    for(const [id,q] of timers)if(q.due<=time){timers.delete(id);q.fn()}
    for(const id of [...raf.keys()]){
      const fn=raf.get(id);if(!fn)continue;
      raf.delete(id);fn(time);
    }
    return records.at(-1);
  }
  function el(id){
    const e=document.getElementById(id);assert.ok(e,'missing UI element '+id);return e;
  }
  function button(op){
    const part=op.startsWith('page:')?'page':'do',v=part==='do'?op:op.slice(5);
    const b=Array.from(document.body.descendants()).find(e=>e.tagName==='BUTTON'&&e.dataset[part]===v);
    assert.ok(b,'missing UI action '+op);return b;
  }
  function click(op){document.fire('click',{target:button(op)})}
  function set(id,v,type='input'){const target=el(id);target.value=String(v);document.fire(type,{target})}
  function key(name,down=true,extra={}){
    return win.fire(down?'keydown':'keyup',{key:name,code:name===' '?'Space':'Key'+name.toUpperCase(),
      repeat:false,target:document.body,...extra});
  }
  async function csv(prefix){
    const count=downloads.length;click('save');assert.equal(downloads.length,count+1);
    const {name,blob}=downloads.at(-1);
    assert.match(name,new RegExp('^FoilLab_'+prefix+'_\\d+\\.csv$'));
    assert.match(blob.type,/text\/csv/);
    const bytes=Buffer.from(await blob.arrayBuffer());
    assert.equal(bytes.subarray(0,3).toString('hex'),'efbbbf');
    const [heading,...lines]=bytes.subarray(3).toString('utf8').split('\r\n');
    const fields=heading.split(',');
    assert.equal(new Set(fields).size,fields.length);
    return lines.map(line=>{
      const data=line.split(',');assert.equal(data.length,fields.length);
      return Object.fromEntries(fields.map((k,i)=>[k,data[i]]));
    });
  }
  const held=()=>vm.runInContext('Object.keys(keys).filter(k=>keys[k]).sort().join("")',ctx);
  return {win,document,records,raf,session,summary,scene,frame,el,button,click,set,key,csv,held,paint:()=>paint};
}
const close=(x,y,tol=1e-9)=>assert.ok(Math.abs(x-y)<tol,'actual '+x+', expected '+y);
const checks=[],races=[];
async function test(label,fn){
  try{await fn(harness());checks.push(label)}
  catch(e){console.error('FAIL classic interaction / '+label);throw e}
}
async function main(){
  await test('warm start, 120 Hz dynamics and 10 Hz history CSV',async h=>{
    const {summary,win,el,raf,frame}=h;
    assert.equal(summary().active,true);assert.equal(summary().page,'lab');
    assert.equal(summary().running,true);assert.equal(raf.size,1);
    const start=frame(0),p=win.Hydro.defaults,s=win.Hydro.initial(p);
    for(let i=0;i<960;i++)win.Hydro.step(s,p,1/120);
    close(start.s.t,8);close(summary().t,8);assert.deepEqual(start.s,{...s});
    assert.equal(+el('timeline').max,80);assert.equal(el('toggle').title,'暂停');
    const rows=await h.csv('lab');
    assert.equal(rows.length,81);assert.equal(+rows[0].time_s,0);assert.equal(+rows.at(-1).time_s,8);
    close(+rows.at(-1).roll_rad,s.phi,1e-7);close(+rows.at(-1).u_m_s,s.u,1e-7);
    assert.equal(rows.at(-1).input_control,'pid');
    close(frame().s.t,8.1);assert.equal(+el('timeline').max,81);
  });
  await test('pause, replay branch, step, sliders, speed and restart',h=>{
    h.frame(0);h.click('toggle');assert.equal(h.summary().running,false);
    close(h.frame(700).s.t,8);assert.equal(h.el('toggle').title,'继续');
    h.set('timeline',20);close(h.frame().s.t,2);assert.match(h.el('phase').textContent,/回看/);
    h.click('step');close(h.frame().s.t,2.1);assert.equal(+h.el('timeline').max,21);
    assert.equal(h.summary().running,false);
    h.set('timeline',10);h.set('lab-throttle',85);h.set('speed',2,'change');
    h.click('toggle');const r=h.frame();close(r.s.t,1.2);close(r.p.throttle,.85);
    assert.equal(+h.el('timeline').max,12);
    h.set('mode','manual','change');h.click('tab:ctrl');h.set('lab-trim',2.1);
    close(h.frame().p.trim,2.1);h.click('restart');close(h.summary().t,0);
    h.click('default');const d=h.frame();close(d.s.t,.1);close(d.p.throttle,.72);
    assert.equal(d.p.control,'pid');
  });
  await test('camera commands, plot redraw and modal keyboard focus',h=>{
    h.frame(0);
    for(const mode of ['side','under','follow','orbit']){
      h.click('cam:'+mode);assert.equal(h.scene.camera,mode);
      assert.equal(h.button('cam:'+mode).classList.contains('on'),true);
    }
    h.click('resetcam');assert.equal(h.scene.resets,1);
    const before=h.paint();
    for(const name of ['force','roll','drag','height'])h.click('plot:'+name);
    h.document.fire('pointermove',{target:h.el('plotCanvas'),offsetX:173});
    assert.ok(h.paint()>=before+5);
    h.click('about');assert.equal(h.el('modal').open,true);assert.equal(h.key(' ').defaultPrevented,false);
    close(h.frame(500).s.t,8);h.click('close');
    assert.equal(h.key(' ',true,{target:h.el('speed')}).defaultPrevented,false);
    close(h.frame().s.t,8.1);
    assert.equal(h.key(' ').defaultPrevented,true);close(h.frame().s.t,8.1);
  });
  await test('automatic lab freezes and resumes once with zero dt',h=>{
    const {session,summary,frame,raf,records}=h;
    const before=frame(100);const count=records.length;
    assert.throws(()=>session.setActive('no'),/boolean/);
    h.scene._pointers.set(7,{});h.scene.canvas.setPointerCapture(7);
    session.setActive(false);session.setActive(false);
    assert.equal(summary().active,false);assert.equal(raf.size,0);
    assert.equal(h.scene._pointers.size,0);assert.equal(h.scene.canvas.captures.size,0);
    assert.equal(h.key(' ').defaultPrevented,false);
    frame(30000);close(summary().t,before.s.t);assert.equal(records.length,count);
    session.setActive(true);session.setActive(true);assert.equal(raf.size,1);
    const restored=frame(1050);
    assert.equal(restored.dt,0);assert.deepEqual(restored.s,before.s);
    assert.equal(summary().running,true);assert.equal(raf.size,1);
    close(frame(100).s.t,before.s.t+.1);
    h.click('toggle');const paused=summary().t;
    session.setActive(false);frame(5000);session.setActive(true);frame(1300);
    close(frame(100).s.t,paused);assert.equal(summary().running,false);
  });
  await test('resize coalescing, hidden cancellation and selected-parameter snapshot',h=>{
    h.frame(0);h.set('lab-throttle',51);h.frame(125);
    const live=h.session.parameterSnapshot();close(live.throttle,.51);
    live.throttle=1;close(h.session.parameterSnapshot().throttle,.51);
    h.set('timeline',12);close(h.session.parameterSnapshot().throttle,.72);
    h.win.fire('resize');h.win.fire('resize');assert.equal(h.raf.size,2);
    h.session.setActive(false);assert.equal(h.raf.size,0);
    const paints=h.paint();h.win.fire('resize');h.frame(9500);
    assert.equal(h.raf.size,0);assert.equal(h.paint(),paints);
    h.session.setActive(true);const view=h.frame(600);
    assert.equal(view.dt,0);close(view.s.t,1.2);close(view.p.throttle,.72);
    assert.equal(h.summary().running,false);assert.ok(h.paint()>paints);
    h.click('page:race');assert.equal(h.session.parameterSnapshot(),null);
  });
  await test('analysis, 3 cold starts, 13-throttle sweep, apply and CSV',async h=>{
    h.frame(0);h.click('page:analysis');const t=h.summary().t;
    h.frame(500);assert.equal(h.summary().t,t);assert.equal(h.summary().page,'analysis');
    assert.equal(h.session.parameterSnapshot(),null);
    h.session.setActive(false);assert.equal(h.raf.size,0);h.frame(8000);
    h.session.setActive(true);h.frame(500);close(h.summary().t,t);
    const cmp=await h.csv('compare');
    assert.equal(cmp.length,603);
    for(const [i,control] of ['pid','foil','lqr'].entries()){
      const first=cmp[i*201],last=cmp[i*201+200];
      assert.equal(first.control,control);assert.equal(+first.t_s,0);assert.equal(+last.t_s,20);
      close(+last.input_offset,.008);close(+last.input_throttle,.72);
    }
    close(+cmp[0].peak,4.83041014781578,1e-7);assert.equal(cmp[201].limitExceeded,'true');
    h.click('series:speed');h.set('test-offset',1);
    const changed=await h.csv('compare');close(+changed[0].input_offset,.001);
    h.click('exp:sweep');const sweep=await h.csv('sweep');
    assert.equal(sweep.length,13);sweep.forEach((r,i)=>close(+r.throttle,.4+i*.05));
    h.click('apply:3');assert.equal(h.summary().page,'lab');close(h.summary().t,0);
    const next=h.frame();close(next.p.throttle,.55);close(next.p.offset,.001);
  });
  await test('WASD, arrows, pointer steering, pause, retry and race CSV',async h=>{
    h.frame(0);h.click('page:race');assert.equal(h.summary().game,'ready');
    h.click('route:1');h.click('playGame');assert.equal(h.scene.camera,'follow');
    assert.equal(h.summary().game,'run');assert.equal(h.frame(0).gates,8);
    for(const k of ['W','a'])assert.equal(h.key(k).defaultPrevented,true);
    const a=h.frame();close(a.p.throttle,.828);assert.equal(a.p.rudder,-1);close(a.s.t,.1);
    h.key('W',false);h.key('a',false);h.key('s');h.key('d');
    const d=h.frame();close(d.p.throttle,.78);assert.equal(d.p.rudder,1);
    h.key('s',false);h.key('d',false);h.key('ArrowRight');assert.equal(h.frame().p.rudder,1);
    h.key('ArrowRight',false);
    const left=h.document.querySelector('[data-key="a"]');
    left.fire('pointerdown',{pointerId:4});assert.equal(h.frame().p.rudder,-1);
    left.fire('pointercancel',{pointerId:4});assert.equal(h.frame().p.rudder,0);
    h.click('pauseGame');assert.equal(h.summary().game,'pause');const stop=h.summary().t;
    close(h.frame(300).s.t,stop);
    const race=await h.csv('race');
    assert.ok(race.length>=5);assert.ok(race.some(r=>+r.cmdRudder===-1));
    assert.ok(race.some(r=>+r.cmdRudder===1));assert.ok(race.some(r=>+r.cmdThrottle>.78));
    h.click('retry');close(h.summary().t,0);h.frame(100);
    h.win.fire('blur');assert.equal(h.summary().game,'pause');
    h.click('selectRoute');assert.equal(h.summary().game,'ready');
    h.click('exit');assert.equal(h.summary().page,'lab');close(h.summary().t,8);
  });
  await test('research switch clears held keys and keeps race paused until explicit resume',h=>{
    h.frame(0);h.click('page:race');h.click('playGame');h.key('w');h.key('a');
    const before=h.frame();const count=h.records.length;
    assert.equal(h.held(),'aw');
    h.session.setActive(false);assert.equal(h.raf.size,0);assert.equal(h.held(),'');
    assert.equal(h.summary().game,'pause');assert.equal(h.summary().running,false);
    for(const k of [' ','Escape','s','d'])assert.equal(h.key(k).defaultPrevented,false);
    assert.equal(h.held(),'');h.frame(60000);assert.equal(h.records.length,count);close(h.summary().t,before.s.t);
    h.session.setActive(true);const back=h.frame(1000);
    assert.equal(back.dt,0);assert.deepEqual(back.s,before.s);assert.equal(h.summary().game,'pause');
    close(h.frame(300).s.t,before.s.t);
    h.click('resume');const resumed=h.frame();
    close(resumed.s.t,before.s.t+.1);close(resumed.p.throttle,before.p.throttle);
    assert.equal(resumed.p.rudder,0);assert.equal(h.raf.size,1);
    h.document.hidden=true;h.document.fire('visibilitychange');assert.equal(h.summary().game,'pause');
    h.frame(8000);h.document.hidden=false;h.document.fire('visibilitychange');
    close(h.frame().s.t,resumed.s.t);assert.equal(h.summary().game,'pause');
  });
  await test('discrete A/D events steer through all gates in the three courses',h=>{
    h.frame(0);h.click('page:race');
    for(const route of [0,1,2]){
      h.click('route:'+route);h.click('playGame');
      let view=h.frame(0),error=0,steer=0;
      for(let k=0;k<3000 && h.summary().game==='run';k++){
        // Pulse-density modulation of a bounded proportional heading command.
        // Only A/D key events enter the UI. No access to Pilot's control input.
        const s=view.s,g=view.target;
        const heading=Math.atan2(g.x-s.x,Math.max(3,g.z-s.z));
        error+=Math.min(1,Math.max(-1,(heading-s.psi)*3.9-s.yawRate*.87));
        const next=Math.round(error);error-=next;
        if(steer!==next){
          if(steer)h.key(steer>0?'d':'a',false);
          if(next)h.key(next>0?'d':'a');
          steer=next;
        }
        view=h.frame(25);
      }
      assert.equal(h.summary().game,'end');assert.equal(view.next,6+2*route);
      assert.match(h.el('raceHUD').innerHTML,/完美通关/);
      const score=JSON.parse(h.win.localStorage.getItem('foilBest2'))[route];
      assert.ok(score>0);
      races.push({route,gates:view.next,t_s:Number(view.s.t.toFixed(6)),score});
      h.click('selectRoute');
    }
  });
  console.log(JSON.stringify({suite:'classic-ui',engine:process.version,inputs:sourceDir?'archive':'embedded',
    passed:checks.length,checks,races,renderedBrowser:false,webgl:false,download:'captured Blob'},null,2));
}
main().catch(e=>{console.error(e);process.exitCode=1});
