// Real Three.js transforms and meshes, synthetic DOM and renderer boundary.
// Does not create a GL context or verify GLSL, pixels, frame rate or device support.
'use strict';
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const assert=require('node:assert/strict'),crypto=require('node:crypto');
const folder=path.resolve(__dirname,'..'),raw=process.argv[2];
const path3=raw&&fs.statSync(raw).isDirectory()?path.join(raw,'three.min.js'):raw;
const threeCode=raw?fs.readFileSync(path3,'utf8'):require('../tools/extract.cjs').classic()['three.min.js'];
assert.equal(crypto.createHash('sha256').update(threeCode).digest('hex'),
  '170c6789f43217c96b3170f4b42fafe135de7f7cd48497a4218f9757ee1d49fa');
const context=vm.createContext({devicePixelRatio:3});
vm.runInContext(threeCode,context,{filename:'three.min.js'});
const T=context.THREE;
assert.equal(T.REVISION,'160');
const runFile=file=>vm.runInContext(fs.readFileSync(path.join(folder,file),'utf8'),context,{filename:file});
runFile('research/src/craft.js');runFile('src/bridge.js');runFile('src/view3d.js');
const {Craft,FoilBridge,ResearchView}=context;
let watcher=null,renderer=null;
class Target {
  constructor(){this.handlers=new Map();this.children=[];this.style={};this.attributes={};}
  appendChild(el){el.parent=this;this.children.push(el)}
  remove(){if(this.parent)this.parent.children=this.parent.children.filter(e=>e!==this)}
  setAttribute(k,v){this.attributes[k]=v}
  setPointerCapture(){}
  addEventListener(name,fn){assert(!this.handlers.has(name));this.handlers.set(name,fn)}
  removeEventListener(name,fn){if(this.handlers.get(name)===fn)this.handlers.delete(name)}
  emit(name,e={}){this.handlers.get(name)?.({preventDefault(){},...e})}
}
function newHost(){
  const host=new Target(),doc=new Target();
  doc.createElement=name=>Object.assign(new Target(),{tag:name});
  return Object.assign(host,{clientWidth:865,clientHeight:320,isConnected:true,ownerDocument:doc});
}
context.ResizeObserver=class {
  constructor(fn){this.draw=fn;watcher=this}
  observe(el){this.host=el}
  disconnect(){this.disconnected=true}
};
class Renderer{
  constructor({canvas}){renderer=this;this.canvas=canvas;this.debug={};this.count=0;this.disposed=0}
  setClearColor(){}
  setSize(w,h){this.w=w;this.h=h}
  setPixelRatio(dpr){this.dpr=dpr}
  getContext(){return {isContextLost:()=>!!this.lost}}
  render(scene,cam){
    this.count++;this.scene=scene;this.cam=cam;
    scene.updateMatrixWorld(true);cam.updateMatrixWorld(true);
    if(this.shaderFail)this.debug.onShaderError();
  }
  dispose(){this.disposed++}
}
context.THREE.WebGLRenderer=Renderer;
const host=newHost(),errors=[];
const view=ResearchView.create(host,s=>errors.push(s));
const signal=Craft.run({duration:5,H:240,initRoll:2.5,initPitch:1.2});
const frames=signal.samples.map(v=>FoilBridge.frame(signal.config,v));
const pristine=JSON.stringify(frames);
const phi=.121,theta=.076,ballast=.09,heel=.018;
const frame=Object.freeze({...frames[0],s:Object.freeze({...frames[0].s,
  t:3,x:0,y:heel,z:5.037,u:2.55,phi,theta,ballast,incidence:6.3,aftIncidence:9.2,diff:3.4})});
const get=name=>{const obj=renderer.scene.getObjectByName('R.'+name);assert(obj,name);return obj};
const world=o=>o.getWorldPosition(new T.Vector3());
let err=0;
function near(a,b,tol=1e-11){const delta=Math.abs(a-b);assert(delta<=tol,a+' vs '+b);err=Math.max(err,delta)}
assert(view&&view.render(frame));const c=frame.c;
assert.equal(host.children.length,2);assert(renderer.dpr<=1.65);
const slider=world(get('slider'));
near(slider.x,ballast*Math.cos(phi)+c.railH*Math.sin(phi));
near(slider.y,heel+c.cg+c.railH*Math.cos(phi)-ballast*Math.sin(phi));near(slider.z,0);
const hull=get('hull'),pt=(x,y,z)=>hull.localToWorld(new T.Vector3(x,y,z));
assert(pt(.12,0,0).y<pt(-.12,0,0).y);
assert(pt(0,0,-.3).y>pt(0,0,.3).y);
function checkAffine(f){
  const {s,c}=f;
  for(const front of [true,false])for(const side of [-1,1]){
    const X=front?c.frontArm:-c.rearArm,b=c.halfTrack*side;
    const key=(front?'front':'aft')+(side<0?'L':'R');
    const pivot=world(get('hinge.'+key)),inc=get('incidence.'+key);
    near(pivot.x,b);
    near(pivot.y,s.y-c.depth+X*s.theta-b*s.phi);
    near(pivot.z,-X-(c.cg+c.depth)*s.theta);
    near(inc.rotation.x*180/Math.PI,front?s.incidence:s.aftIncidence+side*s.diff/2);
    const blade=inc.getObjectByName('R.blade');
    const size=blade.geometry.boundingBox.getSize(new T.Vector3());
    near(size.x,front ? .279 : .536,1e-7);
    near(size.z,front ? .093 : .134,1e-7);
    near(size.x*size.z,(front?c.frontArea:c.rearArea)/2,1e-7);
  }
  let i=0,wet=0;
  for(const X of [c.waterX,-c.waterX])for(const b of [-c.waterY,c.waterY]){
    const p=world(get('contact.'+i++));
    near(p.x,b);near(p.z,-X-c.cg*s.theta);
    near(p.y,s.y+X*s.theta-b*s.phi);
    if(p.y<=0)wet++;
  }
  assert.equal(host.children[1].children[0].textContent,'● 触水 '+wet+'/4　');
  near(get('stillWater').material.uniforms.shift.value.y,-s.z);
}
checkAffine(frame);
for(const f of frames){assert(view.render(f));checkAffine(f)}
assert.equal(pristine,JSON.stringify(frames));
assert.equal(hull,get('hull')); // same mechanical configuration, no rebuild
assert(view.render(frames[0]));
let triangles=0,drawables=0;
const craft=get('geometry');
craft.traverse(node=>{
  if(!node.isMesh)return;
  drawables++;
  const g=node.geometry;triangles+=(g.index?g.index.count:g.attributes.position.count)/3;
  for(const a of Object.values(g.attributes))assert(a.array.every(Number.isFinite));
});
assert(triangles>1000&&triangles<30000);assert(drawables<55);
const canvas=renderer.canvas;
let maxScreen=0;
function screenFit(){
  const p=new T.Vector3();
  craft.traverse(node=>{
    if(!node.isMesh)return;
    const attr=node.geometry.attributes.position;
    for(let i=0;i<attr.count;i++){
      p.fromBufferAttribute(attr,i).applyMatrix4(node.matrixWorld).project(renderer.cam);
      assert(p.z>-1&&p.z<1);
      maxScreen=Math.max(maxScreen,Math.abs(p.x),Math.abs(p.y));
    }
  });
}
for(const width of [325,560,865]){
  host.clientWidth=width;watcher.draw();
  for(const mode of ['orbit','side','follow','under','reset']){
    assert(view.camera(mode));
    assert.equal(renderer.cam.isOrthographicCamera===true,mode==='side');
    if(mode==='under')assert(renderer.cam.position.y<0);
    if(mode==='follow')assert(renderer.cam.position.z>0);
    assert.equal(get('sideDatum').visible,mode==='side');
    screenFit();
  }
}
assert(maxScreen<1,'At least one nominal vertex is outside the frame '+maxScreen);
const initial=renderer.cam.position.clone();
canvas.emit('pointerdown',{pointerId:1,clientX:10,clientY:40});
canvas.emit('pointermove',{pointerId:1,clientX:95,clientY:64});
assert(renderer.cam.position.distanceTo(initial)>.1);
canvas.emit('pointerup',{pointerId:1});
canvas.emit('dblclick');near(initial.distanceTo(renderer.cam.position),0);
canvas.emit('wheel',{deltaY:99,deltaMode:0});assert(renderer.cam.position.distanceTo(initial)>.01);
canvas.emit('keydown',{key:'Home'});near(initial.distanceTo(renderer.cam.position),0);
const n=renderer.count;host.hidden=true;
view.render(frames[50]);watcher.draw();assert.equal(renderer.count,n);
host.hidden=false;watcher.draw();assert.equal(renderer.count,n+1);
checkAffine(frames[50]);
const changed={...frame,c:{...c,frontArm:.62325,rearArm:.4165}};
assert(view.render(changed));assert.notEqual(get('hull'),hull);
checkAffine(changed);
assert.equal(errors.length,0);
view.dispose();view.dispose();
assert.equal(renderer.disposed,1);assert.equal(host.children.length,0);assert.equal(canvas.handlers.size,0);
assert.equal(host.ownerDocument.handlers.size,0);assert(watcher.disconnected);
assert(!view.render(frame));assert(!view.camera('reset'));
for(const stage of ['lost','shader','missing','wrong-engine','create']){
  const box=newHost(),failed=[];
  if(stage==='missing')context.THREE.WebGLRenderer=undefined;
  if(stage==='create')context.THREE.WebGLRenderer=class {constructor(){throw Error('context unavailable')}};
  const it=ResearchView.create(box,reason=>failed.push(reason));
  if(stage==='missing'||stage==='create')assert.equal(it,null);
  if(stage==='lost')renderer.canvas.emit('webglcontextlost');
  if(stage==='shader')renderer.shaderFail=true;
  if(it){
    assert(!it.render(stage==='wrong-engine'?{s:frame.s,c:{...c,case:'P'}}:frame));
    assert(!it.render(frame));
    assert.equal(renderer.disposed,1);
  }
  assert.equal(failed.length,1);assert(failed[0]);assert.equal(box.children.length,0);
  assert.equal(box.ownerDocument.handlers.size,0);
  context.THREE.WebGLRenderer=Renderer;
}
console.log('PASS R 3D | Three r'+T.REVISION+', '+frames.length+' RC1 frames. Real meshes and transforms, simulated DOM and renderer.');
console.log(JSON.stringify({triangles,drawables,maxScreen,maxErrorIncludingFloat32Geometry:err,cameraWidths:3,controlledFailures:5,actualWebGL:false}));
