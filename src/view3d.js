/* FoilLab R • display only. No simulation, no import, no animation clock.
   Three coordinates are starboard +X, up +Y, bow −Z. All distances in m.
   The scene translates with the boat. See docs/三维.md for the affine stations. */
(() => {
'use strict';
const {sin,cos,PI,max,min,abs,hypot}=Math,rad=PI/180;
const clamp=(x,a,b)=>min(b,max(a,x));
const fields=['frontArm','rearArm','frontArea','rearArea','halfTrack','cg','depth','waterX','waterY','railH','stroke','podAbove'];
const stateKeys=['t','x','y','z','u','phi','theta','psi','ballast','incidence','aftIncidence','diff'];
const presets={
  orbit:[1.02,.31,1],side:[PI/2,0,1],follow:[0,.28,1],under:[-1.05,-.285,1]
};
const hex={pearl:0xf4faf9,deck:0xe6f0ec,ice:0x98c3ca,graphite:0x132e40,blue:0x285577,
  navy:0x071e30,green:0x00b8aa,mint:0x7cffe3,amber:0xff852f,brass:0xffca65,steel:0x8faab9};
function group(T,parent,name){
  const o=new T.Group();o.name=name;parent.add(o);return o;
}
function mesh(T,parent,name,geometry,material){
  const o=new T.Mesh(geometry,material);o.name=name;parent.add(o);return o;
}
function release(root,extras=[]){
  const geometries=new Set(),materials=new Set(extras);
  root.traverse(o=>{
    if(o.geometry)geometries.add(o.geometry);
    if(o.material)for(const m of [].concat(o.material))materials.add(m);
  });
  for(const m of materials)m.dispose();
  for(const g of geometries)g.dispose();
  root.removeFromParent();root.clear();
}
// Static pieces are baked into a single vertex-coloured surface per moving group.
// No canvas textures, CDN, GLTF loader, individual fastener draw calls or shadow map.
function parts(T,parent,name,material){
  const xyz=[],normal=[],color=[];
  function add(g,tint,x=0,y=0,z=0,rx=0,ry=0,rz=0){
    const col=new T.Color(tint);
    if(rx||ry||rz)g.applyMatrix4(new T.Matrix4().makeRotationFromEuler(new T.Euler(rx,ry,rz)));
    if(!g.attributes.normal)g.computeVertexNormals();
    const p=g.attributes.position,n=g.attributes.normal,indices=g.index;
    for(let i=0;i<(indices?indices.count:p.count);i++){
      const j=indices?indices.getX(i):i;
      xyz.push(x+p.getX(j),y+p.getY(j),z+p.getZ(j));
      normal.push(n.getX(j),n.getY(j),n.getZ(j));color.push(col.r,col.g,col.b);
    }
    g.dispose();
  }
  const box=(c,x,y,z,w,h,d,rx=0,ry=0,rz=0)=>add(new T.BoxGeometry(w,h,d),c,x,y,z,rx,ry,rz);
  const cyl=(c,x,y,z,r,h,rx=0,rz=0)=>add(new T.CylinderGeometry(r,r,h,14),c,x,y,z,rx,0,rz);
  function quad(tint,a,b,c,d){
    const g=new T.BufferGeometry();
    g.setAttribute('position',new T.Float32BufferAttribute([...a,...b,...d,...d,...b,...c],3));
    add(g,tint);
  }
  function finish(){
    const g=new T.BufferGeometry();
    for(const [key,data] of [['position',xyz],['normal',normal],['color',color]])
      g.setAttribute(key,new T.Float32BufferAttribute(data,3));
    g.computeBoundingBox();g.computeBoundingSphere();
    return mesh(T,parent,name,g,material);
  }
  return {add,box,cyl,quad,finish};
}
function buildHull(T,root,c,paint){
  const hull=group(T,root,'R.hull'),p=parts(T,hull,'R.shell',paint);
  const {pearl,navy,ice,green,mint,graphite,steel,deck,blue,amber}=hex;
  const y=h=>h-c.cg;
  // Longitudinal stations [forward, half-beam, local keel rise, deck height].
  // Broad flat aft run, flared shoulder forward and a rail well at frame zero.
  const stations=[[-.75,.195,.018,.245],[-.66,.215,.004,.249],[-.45,.231,0,.249],
    [-.12,.238,0,.249],[.12,.238,0,.249],[.36,.219,0,.249],[.48,.201,.012,.249],
    [.58,.154,.044,.249],[.67,.094,.094,.249],[.725,.046,.166,.249],[.75,.006,.224,.249]];
  const skin=[[0,0,blue],[.71,.087,blue],[.89,.21,ice],[.973,.50,green],
              [.977,.55,pearl],[1,.84,navy],[1,.90,green],[1,.935,pearl],[.98,1,deck]];
  function pt(i,k,side){
    const [X,b,keel,top]=stations[i], [width,h]=skin[k];
    return [side*b*width,y(keel+(top-keel)*h),-X];
  }
  for(let i=1;i<stations.length;i++){
    const last=skin.length-1;
    for(const side of [-1,1]){
      for(let j=1;j<=last;j++)p.quad(skin[j-1][2],pt(i-1,j-1,side),pt(i,j-1,side),pt(i,j,side),pt(i-1,j,side));
      if(i===4){
        const e=side*min(.222,c.stroke+.061);
        p.quad(deck,pt(3,last,side),pt(4,last,side),[e,y(.249),-.12],[e,y(.249),.12]);
        p.box(graphite,e,y(.19),0,.006,.116,.237);
      }
    }
    if(i!==4)p.quad(deck,pt(i-1,last,-1),pt(i,last,-1),pt(i,last,1),pt(i-1,last,1));
  }
  for(const i of [0,stations.length-1])for(let j=1;j<skin.length;j++)
    p.quad(skin[j-1][2],pt(i,j-1,-1),pt(i,j-1,1),pt(i,j,1),pt(i,j,-1));
  p.box(graphite,0,y(.135),0,.425,.008,.243);
  for(const dir of [-1,1])p.box(graphite,0,y(.19),dir*.12,.42,.116,.006);
  // Fore electronics cover with overhanging lip, recessed instrumentation and vents.
  p.box(navy,0,y(.26),-.277,.302,.021,.278);
  p.box(blue,0,y(.294),-.277,.267,.055,.239);
  p.box(pearl,0,y(.328),-.277,.29,.016,.265);
  p.box(green,0,y(.337),-.277,.038,.003,.263);
  for(let j=0;j<6;j++)p.box(graphite,.081,y(.339),-.202-j*.026,.064,.004,.012);
  p.box(steel,-.08,y(.338),-.266,.059,.004,.14);
  p.box(navy,-.08,y(.341),-.263,.046,.004,.099);
  p.box(mint,-.08,y(.344),-.277,.031,.003,.005);
  // Aft service panels, lifting handle and navigation lights.
  for(const dir of [-1,1]){
    p.box(ice,dir*.095,y(.258),.273,.163,.016,.244);
    p.box(graphite,dir*.095,y(.271),.273,.147,.015,.227);
    for(let j=0;j<5;j++)p.box(steel,dir*.095,y(.28),.204+j*.034,.102,.004,.008);
    p.cyl(steel,dir*.083,y(.286),.625,.009,.069);
    p.box(navy,dir*.141,y(.261),.668,.048,.024,.067);
    p.box(dir<0?0xff5755:mint,dir*.141,y(.275),.668,.04,.009,.043);
    p.box(green,dir*.051,y(.251),-.523,.022,.004,.145);
  }
  p.cyl(navy,0,y(.322),.625,.012,.186,0,PI/2);
  p.cyl(graphite,0,y(.31),.508,.015,.116);
  p.cyl(pearl,0,y(.375),.508,.034,.021);
  p.cyl(green,0,y(.365),.508,.0345,.008);
  p.cyl(amber,0,y(.388),.508,.009,.006);
  // Matched wing support spars and compact pod support cross member.
  for(const X of [c.frontArm,-c.rearArm,.083]){
    p.box(graphite,0,y(.269),-X,2*c.halfTrack+.056,.029,.056);
    p.box(steel,0,y(.287),-X,2*c.halfTrack+.03,.008,.038);
    for(const dir of [-1,1]){
      p.box(navy,dir*c.halfTrack,y(.267),-X,.063,.06,.082);
      p.cyl(green,dir*c.halfTrack,y(.302),-X,.023,.013);
      p.cyl(steel,dir*c.halfTrack,y(.312),-X,.012,.009);
      p.cyl(navy,dir*.171,y(.295),-X,.011,.012);
    }
  }
  p.finish();
  return hull;
}
function buildFoil(T,pivot,chord,span,side,paint){
  // Rectangular horizontal planforms. Thin symmetric lenticular section is illustrative.
  const p=parts(T,pivot,'R.blade',paint),half=span*.5;
  const bands=[-half,-.86*half,-.79*half,-.12*half,.12*half,.79*half,.86*half,half];
  for(let i=0;i<18;i++){
    const start=i*2*PI/18,end=(i+1)*2*PI/18;
    function point(x,r){
      return [x,chord*.063*sin(r)*(1-.24*cos(r)),.5*chord*cos(r)];
    }
    for(let j=1;j<bands.length;j++){
      const col=j===1||j===7?(side>0?hex.mint:0xff7355):
        j===2||j===6?hex.navy:j===4?hex.steel:cos(start)<-.8?hex.ice:hex.green;
      const l=bands[j-1],r=bands[j];
      p.quad(col,point(l,start),point(r,start),point(r,end),point(l,end));
    }
    for(const d of [-1,1]){
      const x=d*half;
      p.quad(hex.ice,[x,0,0],point(x,start),point(x,end),[x,0,0]);
    }
  }
  p.finish();
}
function model(T,c){
  const root=new T.Group();root.name='R.geometry';
  const paint=new T.MeshPhongMaterial({vertexColors:true,side:T.DoubleSide,shininess:36,specular:0x354854});
  const hull=buildHull(T,root,c,paint);
  const track=group(T,root,'R.rail'),slider=group(T,track,'R.slider');
  const rail=parts(T,track,'R.track',paint),block=parts(T,slider,'R.mass',paint);
  for(const d of [-1,1]){
    rail.cyl(hex.steel,0,c.railH,d*.044,.009,2*c.stroke+.082,0,PI/2);
    rail.box(hex.graphite,d*(c.stroke+.044),c.railH,0,.018,.046,.135);
    rail.box(hex.amber,d*(c.stroke+.044),c.railH+.025,0,.021,.006,.093);
  }
  for(let j=-6;j<=6;j++)rail.box(hex.ice,c.stroke*j/6,c.railH-.01,.074,.003,.004,j%3 ? .014 : .026);
  block.box(hex.amber,0,0,0,.074,.059,.123);
  block.box(hex.brass,0,.031,0,.058,.005,.1);
  block.box(hex.graphite,0,.035,0,.006,.003,.102);
  for(const x of [-.022,.022])for(const z of [-.04,.04])block.cyl(hex.navy,x,.034,z,.004,.004);
  rail.finish();block.finish();
  const strutGeo=new T.BoxGeometry(1,1,1),strutMat=new T.MeshPhongMaterial({color:0xa0c2d1,shininess:54});
  const lineMat=new T.MeshBasicMaterial({color:0x17354a});
  const joints=[],pods=[];
  for(const front of [true,false])for(const side of [-1,1]){
    const X=front?c.frontArm:-c.rearArm,b=side*c.halfTrack;
    const key=(front?'front':'aft')+(side<0?'L':'R');
    const anchor=group(T,root,'R.hinge.'+key),blade=group(T,anchor,'R.incidence.'+key);
    const chord=front ? .093 : .134,span=(front?c.frontArea:c.rearArea)/(2*chord);
    buildFoil(T,blade,chord,span,side,paint);
    const hinge=parts(T,anchor,'R.axis',paint);
    hinge.cyl(hex.graphite,0,0,0,.013,.068,0,PI/2);
    hinge.cyl(hex.brass,0,0,0,.008,.073,0,PI/2);
    hinge.finish();
    const mast=mesh(T,root,'R.strut.'+key,strutGeo,strutMat);
    const spine=mesh(T,root,'R.edge.'+key,strutGeo,lineMat);
    joints.push({X,b,front,side,anchor,blade,mast,spine});
  }
  for(const side of [-1,1]){
    const pod=group(T,root,'R.pod.'+side),kit=parts(T,pod,'R.podHousing',paint);
    kit.cyl(hex.graphite,0,0,0,.032,.145,PI/2);
    kit.cyl(hex.amber,0,0,.047,.033,.019,PI/2);
    kit.add(new T.SphereGeometry(.032,14,8),hex.steel,0,0,-.073);
    kit.cyl(hex.steel,0,0,.094,.008,.049,PI/2);
    kit.add(new T.TorusGeometry(.058,.005,8,24),hex.ice,0,0,.108);
    for(let j=0;j<3;j++){
      const a=j*PI*2/3;
      kit.box(hex.graphite,.029*cos(a),.029*sin(a),.108,.047,.012,.009,0,0,a);
    }
    kit.finish();
    pods.push({side,pod,mast:mesh(T,root,'R.podStrut.'+side,strutGeo,lineMat)});
  }
  // Always-visible contact glyphs report the affine probe, independent of the shell.
  const tint=col=>new T.MeshBasicMaterial({color:col,transparent:true,depthWrite:false,depthTest:false});
  const outer=tint(hex.navy),dry=tint(hex.mint),wet=tint(0xffad43);
  const dots=[],dotGeo=new T.SphereGeometry(.014,12,8);
  for(const X of [c.waterX,-c.waterX])for(const b of [-c.waterY,c.waterY]){
    const dot=group(T,root,'R.contact.'+dots.length);
    const edge=mesh(T,dot,'outline',dotGeo,outer);edge.scale.setScalar(1.43);edge.renderOrder=20;
    const pin=mesh(T,dot,'probe',dotGeo,wet);pin.renderOrder=21;
    dots.push({X,b,dot,pin});
  }
  const up=new T.Vector3(0,1,0),start=new T.Vector3(),axis=new T.Vector3(),delta=new T.Vector3();
  function connect(strut,b,X,end,width,chord,offset=0){
    start.set(b,.26-c.cg,-X).applyQuaternion(hull.quaternion).add(hull.position);
    axis.subVectors(start,end);
    strut.scale.set(width,axis.length(),chord);
    strut.quaternion.setFromUnitVectors(up,axis.normalize());
    strut.position.copy(end).lerp(start,.5);
    if(offset)strut.position.add(delta.set(0,0,offset).applyQuaternion(strut.quaternion));
  }
  function affine(s,X,b,k,obj){
    obj.position.set(b,s.y+c.cg+k+X*s.theta-b*s.phi,-X+k*s.theta);
    obj.rotation.set(s.theta,0,-s.phi,'XYZ');
  }
  function update(s){
    hull.position.set(0,s.y+c.cg,0);
    hull.rotation.set(s.theta,0,-s.phi,'XYZ');
    track.position.copy(hull.position);track.rotation.z=-s.phi;
    slider.position.set(s.ballast,c.railH,0);
    for(const j of joints){
      affine(s,j.X,j.b,-c.cg-c.depth,j.anchor);
      j.blade.rotation.x=(j.front?s.incidence:s.aftIncidence+j.side*s.diff*.5)*rad;
      connect(j.mast,j.b,j.X,j.anchor.position,.019,.062);
      connect(j.spine,j.b,j.X,j.anchor.position,.020,.014,.026);
    }
    for(const {side,pod,mast} of pods){
      const b=side*c.halfTrack;
      affine(s,.083,b,-c.cg-c.depth+c.podAbove,pod);
      connect(mast,b,.083,pod.position,.015,.049);
    }
    let count=0;
    for(const {X,b,dot,pin} of dots){
      const gap=s.y+X*s.theta-b*s.phi;
      dot.position.set(b,gap,-X-c.cg*s.theta);
      pin.material=gap>0?dry:wet;
      if(gap<=0)count++;
    }
    return count;
  }
  return {root,update,dispose(){release(root,[dry,wet])}};
}
// One static level surface. The graduations scroll by recorded travel, never wall time.
const waterFragment=[
  'varying vec3 world;',
  'uniform vec2 shift;',
  'uniform float drive;',
  'uniform float below;',
  'float stripe(float u, float w){',
  '  return 1.-smoothstep(.35*w,w,abs(fract(u+.5)-.5));',
  '}',
  'void main(){',
  '  vec2 p=world.xz + shift;',
  '  float r=length(world.xz);',
  '  float nearField=1.-smoothstep(1.,7.,r);',
  '  float px=clamp(length(cameraPosition-world)*.0018,.0025,.012);',
  '  float major=max(stripe(p.x,1.6*px),stripe(p.y,1.6*px));',
  '  float minor=max(stripe(p.x*4.,4.*px),stripe(p.y*4.,4.*px));',
  '  float lane=stripe(abs(p.x)*.3125-.375,.0035)*step(.28,fract(p.y*1.25));',
  '  float shadow=exp(-5.*dot(world.xz*vec2(1.48,.66),world.xz*vec2(1.48,.66)));',
  '  vec3 deep=mix(vec3(.013,.14,.18),vec3(.018,.19,.20),.5+.5*sin(2.7*p.x+1.2*p.y));',
  '  vec3 base=mix(deep,vec3(.055,.33,.38),below);',
  '  vec3 color=mix(base,vec3(.024,.105,.15),smoothstep(4.,24.,r))*(1.-.48*shadow);',
  '  float line=nearField*(.16*major+.038*minor+.26*lane);',
  '  const vec3 white=vec3(.47,.98,.88);',
  '  vec2 aft=world.xz-vec2(0.,.64);',
  '  float trace=exp(-50.*abs(abs(aft.x)-.25-.12*aft.y))*smoothstep(0.,.27,aft.y)',
  '       *(1.-smoothstep(.25,2.2,aft.y))*(.55+.45*sin(26.*p.y));',
  '  color+=white*(line+.16*drive*trace);',
  '  float alpha=mix(.24,.93,smoothstep(.7,2.1,r));',
  '  gl_FragColor=vec4(color,min(.99,alpha+.65*line+.17*drive*trace));',
  '  #include <colorspace_fragment>',
  '}'
].join('\n');
const skyFragment=[
  'varying vec3 world;',
  'uniform float below;',
  'void main(){',
  '  vec3 d=normalize(world-cameraPosition);',
  '  vec3 sky=mix(vec3(.12,.34,.43),vec3(.008,.039,.097),smoothstep(-.06,.36,d.y));',
  '  vec3 floorColor=mix(vec3(.004,.028,.058),vec3(.013,.161,.185),smoothstep(-.72,.06,d.y));',
  '  vec3 c=mix(floorColor,sky,smoothstep(-.14,.04,d.y));',
  '  c=mix(c,mix(vec3(.003,.022,.051),vec3(.038,.22,.253),smoothstep(-.38,.51,d.y)),below*.8);',
  '  gl_FragColor=vec4(c,1.);',
  '  #include <colorspace_fragment>',
  '}'
].join('\n');
function environment(T,scene){
  const uniforms={shift:{value:new T.Vector2()},drive:{value:0},below:{value:0}};
  const vertexShader='varying vec3 world; void main(){ vec4 p=modelMatrix*vec4(position,1.0); world=p.xyz; gl_Position=projectionMatrix*viewMatrix*p; }';
  const sky=mesh(T,scene,'R.horizon',new T.SphereGeometry(45,32,16),
    new T.ShaderMaterial({side:T.BackSide,vertexShader,fragmentShader:skyFragment,uniforms,depthWrite:false}));
  sky.renderOrder=-5;sky.frustumCulled=false;
  const surface=mesh(T,scene,'R.stillWater',new T.PlaneGeometry(60,60),new T.ShaderMaterial({
    side:T.DoubleSide,transparent:true,depthWrite:false,vertexShader,fragmentShader:waterFragment,uniforms
  }));
  surface.rotation.x=-PI/2;surface.renderOrder=3;surface.material.forceSinglePass=true;
  // An orthographic side view sees the water plane edge-on; show a precise datum instead.
  const datum=mesh(T,scene,'R.sideDatum',new T.BoxGeometry(.002,.0045,8),
    new T.MeshBasicMaterial({color:0x83ffdf,transparent:true,opacity:.7,depthTest:false,depthWrite:false}));
  datum.position.x=.84;datum.renderOrder=4;
  scene.add(new T.HemisphereLight(0xedfcff,0x6ba7c5,1.68));
  for(const [x,y,z,tint,intensity] of [[3,6,-3,0xfff1d4,2.05],[-4,1,3,0xb5eafc,1.25],[0,-4,2,0x78d2ff,.63]]){
    const key=new T.DirectionalLight(tint,intensity);
    key.position.set(x,y,z);scene.add(key);
  }
  return function drawWater(s,cam,side){
    uniforms.shift.value.set(s.x,-s.z);uniforms.drive.value=clamp(s.u/2.8,0,1);
    uniforms.below.value=side?0:clamp(-cam.position.y*4,0,1);
    datum.visible=side;surface.visible=!side;
  };
}
function create(host,onFailure){
  const T=globalThis.THREE;
  let alive=true,renderer,scene,craft,canvas,readout,observer,drawWater,perspective,ortho;
  let signature='',state=null,cfg=null,lastSize='',dirty=false,wet=-1,mode='orbit';
  let shownWet,shownDry;
  let [az,el,zoom]=presets.orbit;
  const pointers=new Map(),listeners=[];
  function dispose(){
    if(!alive)return;
    alive=false;
    if(observer)observer.disconnect();
    for(const fn of listeners)fn();
    listeners.length=0;pointers.clear();
    if(canvas)canvas.remove();
    if(readout)readout.remove();
    try{if(craft)craft.dispose();if(scene)release(scene)}catch(_){}
    try{if(renderer)renderer.dispose()}catch(_){}
    state=cfg=scene=craft=renderer=null;
  }
  function fail(reason){
    if(!alive)return false;
    dispose();
    if(typeof onFailure==='function')onFailure(String(reason&&reason.message||reason||'WebGL 不可用'));
    return false;
  }
  function listen(target,name,fn,options){
    target.addEventListener(name,fn,options);
    listeners.push(()=>target.removeEventListener(name,fn,options));
  }
  function visible(){
    return host.clientWidth>0&&host.clientHeight>0&&host.isConnected!==false&&
      !host.hidden&&!host.ownerDocument.hidden;
  }
  function draw(){
    if(!alive)return false;
    try{
      if(!state||!visible())return true;
      const w=host.clientWidth,h=host.clientHeight,aspect=w/h;
      const dpr=min(1.65,max(1,globalThis.devicePixelRatio||1),Math.sqrt(1400000/(w*h)));
      const size=w+'x'+h+'@'+dpr;
      if(size!==lastSize){
        renderer.setPixelRatio(dpr);renderer.setSize(w,h,false);
        lastSize=size;
      }
      const next=fields.map(k=>cfg[k]).join('|');
      if(signature!==next){
        if(craft)craft.dispose();
        craft=model(T,cfg);
        scene.add(craft.root);signature=next;dirty=true;
      }
      if(dirty){
        const count=craft.update(state);dirty=false;
        if(count!==wet){
          wet=count;shownWet.textContent='● 触水 '+wet+'/4　';
          shownDry.textContent='● 离水 '+(4-wet)+'/4';
        }
      }
      const side=mode==='side',cam=side?ortho:perspective;
      const target=state.y+(.29-cfg.depth)/2-.08*sin(el);
      const width=max(1.85,2*cfg.halfTrack+cfg.rearArea/.268+.16);
      const height=max(1.06,cfg.depth+.62);
      if(side){
        const half=max(height,width/aspect)*.5*zoom;
        cam.left=-half*aspect;cam.right=half*aspect;cam.top=half;cam.bottom=-half;
        cam.position.set(4,target,0);
      }else{
        const depth=max(2.02,(height+abs(sin(el))*.94)*1.83+.26*max(0,sin(az)*cos(el)),
          (width+.15)*1.56/aspect)*zoom;
        cam.position.set(depth*cos(el)*sin(az),target+depth*sin(el),depth*cos(el)*cos(az));
        cam.aspect=aspect;
      }
      cam.lookAt(0,target,0);cam.updateProjectionMatrix();
      drawWater(state,cam,side);
      if(renderer.getContext().isContextLost())return fail('WebGL 上下文丢失');
      renderer.render(scene,cam);
      return true;
    }catch(e){return fail(e)}
  }
  function render(frame){
    if(!alive)return false;
    try{
      const {s,c}=frame;
      if(!s||!c||c.case&&c.case!=='R')throw Error('三维视图只接受 R 工况');
      // Keep only the numeric values needed to repaint while paused.
      if(!state){state={};cfg={}}
      for(const [keys,src,dst] of [[stateKeys,s,state],[fields,c,cfg]])for(const k of keys){
        if(!Number.isFinite(src[k]))throw Error('三维轨迹字段无效 '+k);
        dst[k]=src[k];
      }
      if(s.psi!==0)throw Error('R 直航视图不支持艏摇');
      dirty=true;return draw();
    }catch(e){return fail(e)}
  }
  function camera(key){
    if(!alive)return false;
    if(key==='reset')key='orbit';
    if(!Object.prototype.hasOwnProperty.call(presets,key))return false;
    mode=key;[az,el,zoom]=presets[key];return draw();
  }
  function rotate(dx,dy){
    mode='orbit';az-=dx;el=clamp(el+dy,-1.4,1.4);
  }
  function dolly(factor){zoom=clamp(zoom*factor,.58,2.8)}
  try{
    if(!T||!T.WebGLRenderer)throw Error('缺少 Three.js');
    if(!host||!host.ownerDocument)throw Error('缺少三维容器');
    canvas=host.ownerDocument.createElement('canvas');
    canvas.style.cssText='display:block;width:100%;height:100%;touch-action:none;cursor:grab;border-radius:10px';
    canvas.tabIndex=0;canvas.setAttribute('role','img');
    canvas.setAttribute('aria-label','R 工况三维轨迹。拖动或方向键旋转，滚轮、双指或加减键缩放，双击或 Home 复位。');
    renderer=new T.WebGLRenderer({canvas,antialias:true,alpha:false,powerPreference:'low-power',preserveDrawingBuffer:false});
    renderer.outputColorSpace=T.SRGBColorSpace;
    renderer.setClearColor(0x102d40);
    if(renderer.debug){
      renderer.debug.checkShaderErrors=true;
      renderer.debug.onShaderError=()=>{throw Error('着色器编译失败')};
    }
    scene=new T.Scene();drawWater=environment(T,scene);
    perspective=new T.PerspectiveCamera(36,1,.018,90);
    ortho=new T.OrthographicCamera(-2,2,1,-1,.018,90);
    readout=host.ownerDocument.createElement('span');
    readout.style.cssText='position:absolute;left:10px;bottom:9px;border:1px solid #85c3c52e;border-radius:7px;padding:3px 8px;background:#062233da;color:#dafff5;font:500 11px/1.55 system-ui,sans-serif;pointer-events:none';
    readout.title='四个仿射艇底点与静水面比较，净空 ≤ 0 计入触水';
    shownWet=host.ownerDocument.createElement('span');shownWet.style.color='#ffce76';
    shownDry=host.ownerDocument.createElement('span');shownDry.style.color='#93ffe2';
    readout.appendChild(shownWet);readout.appendChild(shownDry);
    host.appendChild(canvas);host.appendChild(readout);
    listen(canvas,'webglcontextlost',e=>{e.preventDefault();fail('WebGL 上下文丢失')});
    listen(canvas,'pointerdown',e=>{
      if(e.pointerType==='mouse'&&e.button!==0||pointers.size>=2)return;
      pointers.set(e.pointerId,[e.clientX,e.clientY]);canvas.style.cursor='grabbing';
      try{canvas.setPointerCapture(e.pointerId)}catch(_){}
    });
    listen(canvas,'pointermove',e=>{
      const old=pointers.get(e.pointerId);if(!old)return;
      const point=[e.clientX,e.clientY];pointers.set(e.pointerId,point);
      if(pointers.size===1)rotate((point[0]-old[0])*.009,(point[1]-old[1])*.008);
      else{
        const other=[...pointers.values()].find(v=>v!==point);
        const d=p=>hypot(other[0]-p[0],other[1]-p[1]);
        if(d(point)>4&&d(old)>4)dolly(d(old)/d(point));
      }
      draw();
    });
    for(const name of ['pointerup','pointercancel','lostpointercapture'])listen(canvas,name,e=>{
      pointers.delete(e.pointerId);if(!pointers.size)canvas.style.cursor='grab';
    });
    listen(canvas,'dblclick',()=>camera('reset'));
    listen(canvas,'wheel',e=>{
      if(!e.deltaY)return;e.preventDefault();
      dolly(Math.exp(clamp(e.deltaY*(e.deltaMode===0 ? .0014 : .04),-.32,.32)));draw();
    },{passive:false});
    listen(canvas,'keydown',e=>{
      if(e.altKey||e.ctrlKey||e.metaKey)return;
      const op={ArrowUp:()=>rotate(0,.09),ArrowDown:()=>rotate(0,-.09),
        ArrowRight:()=>rotate(.10,0),ArrowLeft:()=>rotate(-.10,0),
        '+':()=>dolly(.88),'=':()=>dolly(.88),'-':()=>dolly(1/.88),Home:()=>camera('reset')};
      if(Object.prototype.hasOwnProperty.call(op,e.key)){e.preventDefault();op[e.key]();if(e.key!=='Home')draw()}
    });
    if(globalThis.ResizeObserver){observer=new globalThis.ResizeObserver(draw);observer.observe(host)}
    else if(globalThis.addEventListener)listen(globalThis,'resize',draw);
    listen(host.ownerDocument,'visibilitychange',draw);
    return Object.freeze({render,camera,dispose});
  }catch(e){fail(e);return null}
}
globalThis.ResearchView=Object.freeze({create});
})();
