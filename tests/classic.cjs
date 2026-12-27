// The classic model is tested from the delivered app, or from a pinned v1 archive.
// Usage and scope: docs/原版回归.md. No external dependencies, no output files.
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const crypto = require('node:crypto');
const os = require('node:os');
const {performance} = require('node:perf_hooks');

const args = process.argv.slice(2);
const inputs = args.filter(a => !a.startsWith('--'));
const emit = args.includes('--emit-golden');
const json = args.includes('--json');
assert(inputs.length <= 1 && args.every(a => !a.startsWith('--') || ['--json','--emit-golden'].includes(a))
  && (!emit || (inputs.length && !json)), 'Usage: node tests/classic.cjs [path/to/v1/dist] [--json] | path/to/v1/dist --emit-golden');
const dist = inputs[0];
const embedded = dist ? null : require('../tools/extract.cjs').classic();
const hashes = {
  'dynamics.js':'d02aa04d3795821a88c8f2238f1c9bc4908478e7ec5b8c5e123ef3179fd3d2ab',
  'experiments.js':'8899ddf60d44bac2b221b72809e0a1d7ecd73971d4e1b00e5d6f40b8e733f7a3',
  'pilot.js':'0376932b8b305ac953e1aca4d4076aa5253cc2a95330970677730b60b4cd6130',
  'lab.js':'d068cf991661189f15ad26dd96db4341a0c21e41d525d28d3b554ff4411dd46c'
};
const src = {};
for (const [name,sha] of Object.entries(hashes)) {
  const file = dist ? fs.readFileSync(path.join(dist,name)) : (embedded[name] ?? embedded.get?.(name));
  assert(typeof file==='string' || Buffer.isBuffer(file),name);
  assert.equal(crypto.createHash('sha256').update(file).digest('hex'),sha,name+' differs from v1');
  src[name] = file.toString('utf8');
}
const ctx = vm.createContext({});
for (const filename of ['dynamics.js','experiments.js','pilot.js'])
  vm.runInContext(src[filename],ctx,{filename});
const { Hydro:H, Trials:T, Pilot } = ctx;
const hz = 120, dt = 1/hz, deg = 180/Math.PI;
const stats = {hydroSteps:0,stress:0,comparedSamples:0,pilotSteps:0,gateEdges:0,goldenLeaves:0};
const report = {schema:1,sha256:hashes,defaults:H.defaults};
function near(x,y,tol=1e-8,label='') {
  if (!Number.isFinite(x) || !Number.isFinite(y) || Math.abs(x-y)>tol)
    assert.fail(label+' actual '+x+' expected '+y+' ± '+tol);
}
function metrics(run) {
  const {s,peak,airborne} = run;
  const {t,x,y,z,phi,theta,psi,u,height,lift,drag,power,energy,diff,ballast} = s;
  return {t,x,y,z,phi,theta,psi,u,height,lift,drag,power,energy,diff,ballast,peak,airborne};
}
function flight(p={},seconds=20,cruise=false,Hz=hz,command,log=false) {
  p={...H.defaults,...p};
  const s=H.initial(p,cruise), h=1/Hz;
  const samples=log ? [{t:0,roll:0,speed:s.u,height:s.height}] : null;
  let peak=0,airborne=0,Wh=0;
  for(let i=1;i<=seconds*Hz;i++){
    if (command) command(p,s);
    H.step(s,p,h);
    peak=Math.max(peak,Math.abs(s.phi)*deg);
    Wh+=s.power*h/3600;
    // This is the historical hydro-test diagnostic, different from Trials.fly.
    if(s.height>.06 && Math.abs(s.phi)<.35 && s.liftRatio>.8) airborne+=h;
    if(log && i%(Hz/10)===0) samples.push({t:i/Hz,roll:s.phi*deg,speed:s.u,height:s.height});
    if((i-1)%17===0 || i===seconds*Hz){
      assert(Object.values(s).every(Number.isFinite));
      near(s.drag,s.hullDrag+s.strutDrag+s.foilDrag+s.turnDrag);
      near(s.height,s.y-H.water(s.x,s.z,s.t,p));
      assert(Math.abs(s.diff)<=p.limit+1e-10 && Math.abs(s.ballast)<=.16+1e-10);
      assert(s.power>=0 && s.drag>=0 && s.buoyancy>=0 && s.u>=0);
    }
  }
  stats.hydroSteps+=seconds*Hz;
  near(Wh,s.energy); near(s.t,seconds);
  return {s,peak,airborne,samples};
}
function checkHydro(){
  for(const mass of [8,12,18]){
    const {s}=flight({mass,throttle:0,wave:0},10);
    near(s.height,-.065*mass/12);near(s.buoyancy,mass*9.81);
    for(const k of ['phi','theta','lift','energy']) near(s[k],0);
  }
  const normal=flight(), calm=flight({wave:0},30), fine=flight({wave:0},30,false,240);
  assert(normal.s.u>3 && normal.s.u<3.6 && normal.airborne>14 && normal.peak<2);
  near(normal.s.height,.14,.02); near(calm.s.height,.14,.0002);near(calm.s.liftRatio,1,.001);
  near(calm.s.thrust,calm.s.drag,.01);
  const q=500*calm.s.u**2,CL=12*9.81/(q*.065);
  near(calm.s.ld,12*9.81/(q*(.065*(.016+.052*CL**2)+.0021*(.33-.14))),.01);
  near(fine.s.u,calm.s.u,.002); near(fine.s.z,calm.s.z,.1);
  assert.equal(flight({wave:0,throttle:.45}).airborne,0);
  const right=flight({wave:0,rudder:1},10,true),left=flight({wave:0,rudder:-1},10,true);
  for(const k of ['x','phi','psi','v','yawRate','diff','ballast']) near(right.s[k],-left.s[k]);
  for(const k of ['y','z','u','theta','power']) near(right.s[k],left.s[k]);
  const radius=right.s.u/right.s.yawRate;
  assert(right.s.psi>0 && radius>4 && radius<6);
  const coast=flight({},30,true,120,(p,s)=>{if(s.t>3)p.throttle=0});
  assert(coast.s.u<.2 && coast.s.height<0);
  const manual=flight({control:'manual',trim:8,shift:-.16,wave:0},1);
  near(manual.s.diff,3.4,.001);near(manual.s.ballast,-.16,.003);
  // Integrator clearing is mode-dependent; a state switch is not a cold restart.
  const a=H.initial();
  a.iMass=.3; a.iRoll=.15; H.step(a,{control:'foil'});
  near(a.iMass,0);near(a.iRoll,.15);
  for(const control of ['lqr','manual']) {
    a.iRoll=.1; a.iMass=.25; H.step(a,{control});
    near(a.iRoll,0); near(a.iMass,0);
  }
  report.hydro={radius};
  for(const [k,v] of Object.entries({normal,calm,fine,right,left,coast,manual})) report.hydro[k]=metrics(v);

  for (const [I,k,d,b,m] of [[.4,0,25,80,15],[.42,46,3,1,15],[.7,0,11,25,0]]){
    const {kp,kd,fd,fb}=H.lqr(I,k,d,b,m);
    const h=(b*.055)**2+(m*.16)**2,p12=I*kp/h,p22=I*kd/h;
    const p11=(k*p22+d*p12)/I+h*p12*p22/I**2;
    near(-2*k*p12/I-h*(p12/I)**2+1/.06**2,0);
    near(2*p12-2*d*p22/I-h*(p22/I)**2+4,0);
    near(p11-(k*p22+d*p12)/I-h*p12*p22/I**2,0);
    near(b*fd+m*fb,1); assert(k+kp>0 && d+kd>0 && p11*p22>p12*p12);
  }
  for(const gain of Object.values(H.lqr(.4,0,1,0,0))) near(gain,0);

  // Independent expression in polar projection. Change the cached heading and period repeatedly.
  report.water=[];
  for(const [wave,period,heading] of [[.012,1.8,35],[.1,.8,360],[.09,.3,-25],[0,2,77],[.012,1.8,35]]){
    const p={wave,period,heading},w=2*Math.PI/Math.max(.5,period);
    for (const [x,z,t] of [[.7,-3,0],[-2,1.4,.83],[0,8,14.3]]){
      const phase=(omega,angle)=>omega**2/9.81*(x*Math.sin(angle)+z*Math.cos(angle))+omega*t;
      const eta=H.water(x,z,t,p),h=heading/deg;
      near(eta,wave*(.78*Math.sin(phase(w,h))+.22*Math.sin(phase(1.37*w,h+1.17))),1e-12);
      assert(Math.abs(eta)<=wave+1e-12);report.water.push(eta);
    }
  }

  let seed=1337;
  const u=(a,b)=>a+(b-a)*((seed=seed*16807%2147483647)/2147483647);
  for(let i=0;i<120;i++){
    const p={
      wave:u(0,.10),period:u(.8,4),heading:u(0,360),target:u(.05,.21),
      mass:u(8,18),area:u(.045,.095),cd0:u(.008,.035),limit:u(0,8),
      ballastMass:u(0,3),kp:u(0,4),ki:u(0,1),kd:u(0,1.5),
      trim:u(-8,8),shift:u(-.16,.16),offset:u(-.035,.035),
      rudder:u(-1,1),throttle:u(.2,1),control:['pid','foil','lqr','manual'][i%4]
    };
    const {s}=flight(p,12,i%3===0);
    assert(Math.abs(s.phi)<Math.PI/2 && Math.abs(s.theta)<Math.PI/2);
    stats.stress++;
  }
}
function checkTrials(){
  const p=Object.freeze({...H.defaults,offset:.008});
  const off={};
  for(const control of ['pid','lqr','foil','manual'])
    off[control]=flight({...p,control},20,false,hz,null,true);
  assert(off.pid.airborne>14 && off.lqr.airborne>14);
  assert(off.foil.peak>20 && off.pid.peak<8); near(off.foil.s.ballast,0);
  report.offsetManual=metrics(off.manual);
  const comparison=T.compare(p);
  assert.equal(comparison.length,3);assert.deepEqual(comparison,T.compare(p));
  report.compare=[];
  for(const [i,control] of ['pid','foil','lqr'].entries()){
    const {samples,...r}=comparison[i],ref=off[control];
    assert.equal(r.control,control); assert.equal(samples.length,201);
    near(r.peak,ref.peak); near(r.energy,ref.s.energy);
    for(const [j,a] of samples.entries()){
      assert.equal(a.t,j/10);
      for(const key of ['speed','height','roll']) near(a[key],ref.samples[j][key]);
      stats.comparedSamples++;
    }
    assert.equal(r.limitExceeded,i===1);
    if(i===1) assert.equal(r.takeoff,null); else assert(r.takeoff>4 && r.takeoff<5);
    report.compare.push({...r,checkpoints:[0,40,48,80,150,200].map(j=>samples[j])});
  }
  for(const row of T.compare({throttle:0,wave:0})){
    assert.equal(row.takeoff,null);
    for (const k of ['speed','ld','energy']) near(row[k],0);
  }
  const sweep=T.sweep();assert.equal(sweep.length,13);
  for(const [i,row] of sweep.entries()){
    near(row.throttle,.40+i*.05);
    assert(row.speed>0 && row.power>0 && row.ld<=row.foilLD);
    if(i<=2) assert(!row.valid);
    if(i>=4) assert(row.valid);
  }
  const matched=T.compare({throttle:.7})[0];
  near(matched.rms,sweep[6].roll);near(matched.ld,sweep[6].ld);near(matched.speed,sweep[6].speed);
  assert(T.sweep({target:.05,wave:0})[8].valid);
  report.sweep=sweep;
}

function race(id,mode) {
  const game=new Pilot(id),s=game.s;
  assert.equal(game.state,'ready');game.step(dt,1,1);near(s.t,0);
  game.state='run';
  let ticks=0;
  const events=[];
  while(game.state==='run'){
    assert(++ticks<=hz*(game.route.time+1),'race termination');
    const i=game.next,g=game.gates[i];
    const yaw=Math.atan2(g.x-s.x,Math.max(3,g.z-s.z));
    const target=(yaw-s.psi)*3.9-s.yawRate*.87;
    const cmd=mode==='track'?Math.max(-1,Math.min(1,target)):mode==='depart' && s.psi<.8 ? 1 : 0;
    const n=game.trace.length;
    game.step(dt,cmd,mode==='brake'?-1:0);
    if(game.trace.length!==n){
      const e=game.trace[n];
      near(e.t,s.t);near(e.cmdThrottle,game.p.throttle);near(e.cmdRudder,cmd);
      near(e.t,Math.max(dt,n/10),dt+1e-9);
    }
    if(game.next!==i) events.push([i+1,ticks,game.hits,game.points]);
  }
  stats.pilotSteps+=ticks;
  const {hits,next,points,reason,completed,flight,bonus,trace}=game;
  assert.equal(game.state,'end');
  assert.equal(reason,({track:'完美通关',brake:'时间到',depart:'驶离航道',straight:'抵达终点'})[mode]);
  if(mode==='track') {
    assert.equal(hits,game.gates.length);
    assert(completed && flight>10);
  }
  if(mode==='straight') assert(completed && hits<Math.ceil(game.gates.length*.7));
  if(mode==='brake') near(s.t,game.route.time,dt+1e-9);
  if(mode==='depart') assert(s.x>23 && !completed);
  near(s.t,ticks*dt);
  const snapshot=JSON.stringify(game);
  game.step(dt,-1,-1);assert.equal(JSON.stringify(game),snapshot);
  return {game,summary:{route:game.route.title,mode,reason,completed,ticks,hits,next,points,bonus,flight,
    t:s.t,x:s.x,z:s.z,energy:s.energy,samples:trace.length,events}};
}
function checkGates(id){
  const start=()=>{
    const g=new Pilot(id);g.state='run';g.p.wave=0;
    g.s=H.initial(g.p,true);g.s.z=g.gates[0].z-.01;
    return g;
  };
  for(const side of [-1,1]){
    for(const delta of [-1e-7,0,1e-7]){
      const g=start();g.s.x=side*(g.gates[0].width/2+delta);g.step(dt);
      assert.equal(g.hits,Number(delta<=0));assert.equal(g.next,1);
      assert.equal(g.points,delta<=0 ? 150 : 0);stats.gateEdges++;
    }
    const g=start(); g.s.x=side*(g.gates[0].width/2-.002); g.s.v=side*.5;
    g.step(dt);
    // Endpoint misses. Interpolation at the plane still puts the boat inside.
    assert(Math.abs(g.s.x)>g.gates[0].width/2);assert.equal(g.hits,1);
    for(const dx of [0,1e-7]){
      const b=start();b.s.x=side*(23+dx);b.step(dt);
      assert.equal(b.state,dx?'end':'run');
      if(dx) assert.equal(b.reason,'驶离航道');
    }
  }
  for(const dz of [0,1e-7]){
    const g=start();g.p.throttle=0;g.s=H.initial(g.p);g.s.z=-6-dz;g.step(dt);
    assert.equal(g.state,dz?'end':'run');
    if(dz) assert.equal(g.reason,'驶离航道');
  }
  const past=start();past.s.z=past.gates[0].z;past.step(dt);assert.equal(past.next,0);
  const n=start().gates.length, pass=Math.ceil(.7*n);
  for(const [hits,reason] of [[pass-1,'抵达终点'],[pass,'挑战成功'],[n,'完美通关']]){
    const g=start();g.next=n-1;g.hits=hits-1;
    g.s.z=g.gates[n-1].z-.01;g.s.x=g.gates[n-1].x;g.step(dt);
    assert.equal(g.reason,reason);assert.equal(g.completed,true);assert.equal(g.hits,hits);
    assert.equal(g.bonus,hits>=pass?Math.round(4*(g.route.time-dt)):0);
    assert.equal(g.points,200+g.bonus);
  }
  const over=start();over.s.t=over.route.time-dt;over.step(dt);
  assert.equal(over.reason,'时间到');assert.equal(over.hits,1);
  const hold=start();hold.state='pause';hold.step(dt,-1,-1);near(hold.s.t,0);
}
function checkRace(){
  report.races=[];
  let replay;
  for(const id of [0,1,2]){
    for(const mode of ['track','brake','straight','depart']){
      const trial=race(id,mode);
      report.races.push(trial.summary);
      if(id===2 && mode==='track') replay=trial.game;
    }
    checkGates(id);
  }
  return replay;
}

// Execute only the original clock, buffers, step callbacks and CSV serializer.
// No HTML layout, real key events, rendering, wall clock or file downloads here.
function legacyClock(){
  const lab=src['lab.js'];
  function slice(a,b){
    const start=lab.indexOf(a),end=lab.indexOf(b,start+1);
    assert(start>=0 && end>start,'v1 lab section '+a);
    return lab.slice(start,end);
  }
  return vm.runInContext([
    '(()=>{"use strict";',
    'const noop=()=>{},panel=noop, refresh=noop, drawGraph=noop, raceMeters=noop, gamePanel=noop;',
    'const toast=noop, requestAnimationFrame=noop, setTimeout=noop, scene={update:noop}, empty=[];',
    'const document={hidden:false,createElement:()=>({click:noop})}, modal={open:false};',
    'const localStorage={getItem:()=>null,setItem:noop}; let prev=0,last=0,csv="";',
    'class Blob { constructor(parts){csv=parts.join("")} } const URL={createObjectURL:noop};',
    slice('const rad=','const modeNames='),
    slice('let p={...Hydro.defaults}', 'const setCam='),
    slice('function download()', 'function about()'),
    slice('function gameTick()', 'function switchPage('),
    slice('function animate(now)', 'launch(8);'),
    'return {launch,simStep,animate,current,branch,',
    'get(){return {hist,p,s,buf,ticks,replay,running,game}},',
    'seek(i){replay=i;running=false}, speed(x){speed=x},',
    'race(r){page="race";game=r;buf=0}, command(k){keys=k;gameTick()},',
    'analysis(kind){page="analysis";experiment=kind;results=Trials[kind](testP);return results},',
    'download(){csv="";download();return csv}}})()'
  ].join('\n'),ctx,{filename:'v1-clock-and-csv'});
}
function readCsv(clock,rows){
  const raw=clock.download();
  assert(raw.startsWith('\uFEFF'));
  const [header,...table]=raw.slice(1).split('\r\n').map(line=>line.split(','));
  assert.equal(table.length,rows); assert.equal(new Set(header).size,header.length);
  for(const r of table) assert.equal(r.length,header.length);
  return (idx,col)=>{
    const j=header.indexOf(col);
    assert(j>=0,col);return table[idx][j];
  };
}
function checkClock(replay){
  const clock=legacyClock();
  clock.launch(8);
  const warm=clock.get();
  assert.equal(warm.ticks,960);assert.equal(warm.hist.length,81);
  for(const [j,v] of warm.hist.entries()) near(v.s.t,j/10);
  const lab=readCsv(clock,81);
  for(const [j,v] of warm.hist.entries()){
    for(const [col,key] of [['time_s','t'],['roll_rad','phi'],['height_m','height'],['diff_deg','diff'],['energy_Wh','energy']])
      near(+lab(j,col),v.s[key],5.01e-8);
    near(+lab(j,'input_throttle'),v.p.throttle);
  }
  // Rewind to 4 seconds and check that a restored state gives exactly the original endpoint.
  const end={...warm.s};
  warm.p.throttle=.1;
  clock.seek(40);near(clock.current().t,4);clock.branch();
  assert.equal(clock.get().ticks,480);assert.equal(clock.get().hist.length,41);
  near(clock.get().p.throttle,.72);
  for(let i=0;i<480;i++) clock.simStep();
  assert.deepEqual({...clock.current()},end);
  clock.launch();
  const reset=clock.get();
  assert.equal(reset.hist.length,1);assert.equal(reset.ticks,0);assert.equal(reset.buf,0);
  assert.deepEqual(reset.s,H.initial());
  clock.animate(101);const first=clock.get().ticks;assert.equal(first,12);
  clock.speed(2);clock.animate(201);const doubled=clock.get().ticks-first;assert.equal(doubled,24);
  clock.speed(1);clock.animate(3201);const clipped=clock.get().ticks-first-doubled;assert.equal(clipped,50);
  clock.launch(601);
  const span=clock.get().hist;
  assert.equal(span.length,6001);near(span[0].s.t,1);near(span[6000].s.t,601);
  report.clock={first,doubled,clipped,history:span.length,start:span[0].s.t,end:span[6000].s.t};

  const compare=clock.analysis('compare'),comp=readCsv(clock,603);
  for(const [i,r] of compare.entries()){
    for(const [j,a] of r.samples.entries()){
      const n=i*201+j;
      assert.equal(comp(n,'control'),r.control);
      for(const [col,key] of [['t_s','t'],['roll_deg','roll'],['height_m','height'],['speed_m_s','speed']])
        near(+comp(n,col),a[key],5.01e-8);
      near(+comp(n,'input_offset'),.008);
      if(i===1) assert.equal(comp(n,'takeoff'),'');
    }
  }
  const sweep=clock.analysis('sweep'),tab=readCsv(clock,13);
  for(const [i,r] of sweep.entries()){
    near(+tab(i,'throttle'),r.throttle);near(+tab(i,'ld'),r.ld,5.01e-8);
    assert.equal(tab(i,'valid'),String(r.valid));
  }
  // Feed the command flags directly. DOM-to-key mapping belongs to integration tests.
  const g=new Pilot();g.state='run';clock.race(g);
  for(const [flags,steer,throttle] of [[{a:1,w:1},-1,.784],[{s:1,d:1},1,.78],[{a:1,d:1,w:1,s:1},0,.78]]){
    clock.command(flags);near(g.p.rudder,steer);near(g.p.throttle,throttle);
  }
  for(let i=0;i<300;i++) clock.command({s:1});
  near(g.p.throttle,0);
  for(let i=0;i<300;i++) clock.command({w:1});
  near(g.p.throttle,1);
  near(g.s.t,603*dt);
  clock.race(replay);
  const trace=replay.trace,raceCsv=readCsv(clock,trace.length);
  for(const [i,r] of trace.entries()){
    near(+raceCsv(i,'time_s'),r.t,5.01e-8);
    near(+raceCsv(i,'input_rudder'),r.cmdRudder,5.01e-8);
    near(+raceCsv(i,'input_throttle'),r.cmdThrottle,5.01e-8);
    near(+raceCsv(i,'roll_rad'),r.phi,5.01e-8);
  }
  report.clock.raceStart=trace.slice(0,5).map(row=>row.t);
  report.clock.raceEnd=trace[trace.length-1].t;
  report.clock.csvRows={lab:81,compare:603,sweep:13,race:trace.length};
}

function compareGolden(value,expected,label='classic'){
  if(expected!==null && typeof expected==='object'){
    assert(value && typeof value==='object',label);
    assert.equal(Array.isArray(value),Array.isArray(expected),label);
    assert.deepEqual(Object.keys(value).sort(),Object.keys(expected).sort(),label);
    for(const k of Object.keys(expected)) compareGolden(value[k],expected[k],label+'.'+k);
  } else {
    if(typeof expected==='number' && !Number.isInteger(expected)) near(value,expected,1e-8,label);
    else assert.equal(value,expected,label);
    stats.goldenLeaves++;
  }
}
function benchmark(){
  const jobs={
    hydro20s(){const s=H.initial();for(let i=0;i<2400;i++)H.step(s,H.defaults,dt);return s.t},
    compare8mm(){return T.compare({offset:.008}).length},
    sweep13(){return T.sweep().length},
    race20s(){const g=new Pilot(0);g.state='run';for(let i=0;i<2400;i++)g.step(dt,0,0);return g.s.t}
  };
  const result={runtime:process.version,os:process.platform,arch:process.arch,cpu:os.cpus()[0]?.model,
    warmup:2,repeats:7,timing:{}};
  for(const [name,job] of Object.entries(jobs)){
    const expected=({hydro20s:20,compare8mm:3,sweep13:13,race20s:20})[name];
    const ms=[];
    for(let i=-result.warmup;i<result.repeats;i++){
      const start=performance.now(),n=job(),elapsed=performance.now()-start;
      near(n,expected);
      if(i>=0) ms.push(elapsed);
    }
    const ordered=ms.slice().sort((a,b)=>a-b);
    result.timing[name]={ms,medianMs:ordered[Math.floor(ms.length/2)],minMs:ordered[0],maxMs:ordered[ms.length-1]};
  }
  return result;
}
checkHydro();
checkTrials();
checkClock(checkRace());
if(emit) {
  process.stdout.write(JSON.stringify(report,null,2)+'\n');
} else {
  compareGolden(report,JSON.parse(fs.readFileSync(path.join(__dirname,'classic-golden.json'),'utf8')));
  const perf=benchmark(),source=dist?'archive':'embedded';
  if(json) {
    process.stdout.write(JSON.stringify({pass:true,source,stats,report,perf},null,2)+'\n');
  } else {
    console.log('PASS classic',source,JSON.stringify(stats));
    console.log('Track',report.races.filter(r=>r.mode==='track').map(r=>r.route+' '+r.hits+'/'+r.next+' '+r.points+' pt '+r.t.toFixed(4)+' s').join(' | '));
    console.log('CSV',JSON.stringify(report.clock.csvRows));
    console.log('Node VM median ms',Object.entries(perf.timing).map(([k,v])=>k+' '+v.medianMs.toFixed(3)).join(' | '));
  }
}
