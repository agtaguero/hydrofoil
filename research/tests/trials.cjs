// All records here, including stubs exercising the "measured" parser branch, are synthetic tests.
'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const {spawnSync}=require('node:child_process');
const path=require('node:path');
const root=path.resolve(__dirname,'..');
require('../src/trials.js');
const {parse,compare,demo,template}=globalThis.Trials;
let count=0;
function test(name,fn){try{fn();count++}catch(e){console.error('FAIL '+name);throw e}}
const near=(a,b,tol=1e-12)=>assert.ok(Math.abs(a-b)<tol, a+' != '+b);
const header=template().trim().split(',');
const ctr={run_id:'test-only-1',source_id:'test-only-source',kind:'measured',usage:'holdout',
  load_id:'fixture',setup_id:'fixture',mass_kg:'41.7',case_id:'R',clock_id:'trigger',
  sample_hz:10,sync_bound_s:.01,roll_bound_deg:.1,height_bound_m:.01,u_bound_mps:.01,
  roll_ref:'starboard_down',height_ref:'keel_clearance',draft_m:'',speed_ref:'through_water',
  contact_ref:'sensor'};
const rows=[.05,.15,.25].map((t,i)=>({t_s:t,roll_deg:t*10,height_m:t,u_mps:2*t,hull_contact:i===0?1:0}));
function trial(changes={},points=rows) {
  return template()+points.map(r=>header.map(k=>({...ctr,...changes,...r})[k]).join(',')).join('\n')+'\n';
}
function model(){
  return {config:{mass:41.7,load_id:'fixture',case:'R',setup_id:'fixture',clock_id:'trigger',validated:false},
    metrics:{over:null}, samples:[0,.1,.2,.3].map(t=>({t,roll:10*t,height:t,u:2*t}))};
}
const fix=(i,k,value)=>rows.map((r,j)=>i===j?{...r,[k]:value}:r);
const result=(overrides={},obs=rows,opt={})=>compare(model(),trial(overrides,obs),opt);
test('empty files, header only, one point, all blanks',()=>{
  for(const f of ['',template(),trial({},rows.slice(1,2)),trial({},rows.map(r=>({...r,u_mps:'',roll_deg:'',height_m:''})))])
    assert.throws(()=>parse(f));
});
test('strict CSV and support for quoted fields, BOM and CRLF',()=>{
  assert.equal(parse('\ufeff'+trial().replaceAll('test-only-1','"test-only-1"').replaceAll('\n','\r\n')).rows.length,3);
  for(const bad of [trial().replace('run_id','kind'),trial().replace('u_mps','u_kts'),trial().replace('fixture','"fixture'),trial().replace('fixture','fi,xture')])
    assert.throws(()=>parse(bad));
});
test('data schema rejects nonfinite, blank timestamps, unknown units and mixed runs',()=>{
  for(const x of ['NaN','Inf','0x10','1e800','',-1,.05])assert.throws(()=>parse(trial({},fix(1,'t_s',x))));
  for(const meta of [{mass_kg:-1},{sync_bound_s:-1},{load_id:'=1+2'},{kind:'real'},{case_id:'<b>'},
    {roll_ref:'rad'},{height_ref:'rise_local'},{speed_ref:'kts'},{sample_hz:0},{contact_ref:'none'},{contact_ref:'synthetic'}])
    assert.throws(()=>parse(trial(meta)));
  assert.throws(()=>parse(trial({},fix(2,'run_id','second'))));
  assert.throws(()=>parse(trial({},fix(0,'hull_contact',2))));
  assert.throws(()=>parse(trial({},fix(1,'roll_deg',181))));
});
test('linear reconstruction, full overlap, prior bounds and status',()=>{
  const r=result();
  assert.equal(r.coverage,1);assert.equal(r.matched,3);assert.equal(r.eligible,true);
  assert.equal(r.validated,false);
  for(const k of ['roll','u','height']){
    near(r.metrics[k].rmse,0);near(r.metrics[k].rmseTime,0);
    assert.equal(r.metrics[k].withinBound,3);near(r.metrics[k].duration_s,.2);
  }
  assert.deepEqual(r.event.bracket_s,[.05,.15]);near(r.event.expanded_s[0],.04);near(r.event.expanded_s[1],.16);
  assert.equal(r.event.firstDry_s,.15);
});
test('sample metrics, signed bias, trapezoidal weighting, absolute error envelope',()=>{
  const m=result({},fix(1,'roll_deg',.5)).metrics.roll;
  near(m.rmse,Math.sqrt(1/3));near(m.rmseTime,Math.sqrt(.5));
  near(m.bias,1/3);near(m.mae,1/3);near(m.maxAbs,1);
  near(m.rmseOutside,.8/Math.sqrt(3));assert.equal(m.withinBound,2);
});
test('uncertainty includes every interior simulation knot',()=>{
  const s=model();s.samples[1].roll=5;
  const r=compare(s,trial({sync_bound_s:.06},fix(1,'roll_deg',5)));
  assert.equal(r.metrics.roll.boundsKnown,1);near(r.samples[1].extra.roll,0);
  assert.equal(r.samples[0].extra.roll,null); // No extrapolation for uncertainty.
});
test('seat frame, datum, ground speed and missing channels',()=>{
  const points=rows.map(r=>({...r,roll_deg:-r.roll_deg,height_m:r.height_m+.15}));
  const q=result({roll_ref:'port_down',height_ref:'rise_local',draft_m:.15},points);
  near(q.metrics.roll.rmse,0);near(q.metrics.height.rmse,0);
  const g=result({speed_ref:'ground'}); assert.equal(g.matched,0);assert.equal(g.eligible,false);
  assert.equal(g.metrics.u.n,0);assert.equal(g.metrics.u.rmse,null);
  const h=result({},fix(1,'height_m',''));assert.equal(h.eligible,false);
  near(h.coverage,2/3);assert.equal(h.metrics.height.n,2);assert.equal(h.metrics.height.rmseTime,null);
});
test('no inference of dry event from height or flight, no events over contact gaps',()=>{
  for(const r of [result({contact_ref:'none'},rows.map(v=>({...v,hull_contact:''}))),
    result({},fix(0,'hull_contact',0)),result({},fix(1,'hull_contact','')),result({sample_hz:20})]){
    assert.equal(r.event.firstDry_s,null);assert.equal(r.eligible,false);
  }
  assert.equal(result({},rows.map(r=>({...r,hull_contact:1}))).event.firstDry_s,null);
});
test('strictly no extrapolation or bridging of absent simulation data',()=>{
  const r=result({},rows,{timeShift_s:.1});assert.equal(r.matched,2);assert.equal(r.samples[2].predicted,null);
  const s=model();s.samples.splice(1,1);
  const gap=compare(s,trial());assert.equal(gap.matched,1);assert.equal(gap.eligible,false);
  assert.equal(gap.metrics.u.rmseTime,null);
  const before=result({},rows,{timeShift_s:-1});assert.equal(before.metrics.u.rmse,null);
  assert.equal(before.metrics.u.boundsKnown,0);assert.equal(before.coverage,0);
});
test('explicit metadata constraints and no override',()=>{
  for(const meta of [{load_id:'other'},{setup_id:'other'},{mass_kg:41.6},{case_id:'other'},
    {clock_id:'other'},{usage:'fit'},{roll_bound_deg:''},{sync_bound_s:''},{sync_bound_s:.2}])
    assert.equal(result(meta).eligible,false);
  const sim=model();delete sim.config.setup_id;
  assert.equal(compare(sim,trial()).eligible,false);
  assert.equal(compare(sim,trial(),{setup_id:'fixture'}).eligible,true);
  for(const opts of [{setup_id:'bad'},{timeShift_s:Infinity},{typo:2},{maxSimGap_s:-1}])assert.throws(()=>result({},rows,opts));
  const obs=rows.map(r=>({...r,t_s:r.t_s-.01}));
  assert.equal(result({},obs,{timeShift_s:.01}).eligible,false);
  const shifted=result({},obs,{timeShift_s:.01,sync_id:'trigger-trace'});
  assert.equal(shifted.eligible,true);near(shifted.metrics.roll.rmse,0);
});
test('model validity cutoff and invalid input',()=>{
  const s=model();s.metrics.over=.2;
  const r=compare(s,trial());assert.equal(r.eligible,false);assert.equal(r.matched,1);
  assert.equal(r.samples[1].predicted,null); // No interpolation through a violating endpoint.
  s.metrics.over=null;s.samples[2].roll=21;assert.equal(compare(s,trial()).matched,1);
  s.samples[1].u=NaN;assert.throws(()=>compare(s,trial()));
  assert.throws(()=>compare({samples:[]},trial()));
  const copied=JSON.parse(JSON.stringify(parse(trial())));assert.throws(()=>compare(model(),copied));
  const q=model();q.metrics={};assert.equal(compare(q,trial()).eligible,false);
  q.metrics.invalid=true;assert.equal(compare(q,trial()).matched,0);
  q.metrics={over:null};q.mode='research';q.samples[2].pitch=12.01;
  assert.equal(compare(q,trial()).matched,1);
  q.metrics.over=.5;assert.throws(()=>compare(q,trial()));
});
test('model dry vs independent contact interval, never ordinary flight time',()=>{
  const s=model();s.mode='research';s.config.H=200;s.samples[0].dry=false;s.metrics.first=.26;
  assert.equal(compare(s,trial()).event.modelBracket_s,null);
  s.metrics.firstDry=.125;
  const e=compare(s,trial()).event;
  near(e.modelBracket_s[0],.12);near(e.modelBracket_s[1],.125);
  near(e.modelMinusObserved_s[0],.12-.16);near(e.modelMinusObserved_s[1],.125-.04);
  assert.equal(compare(s,trial({usage:'fit'})).event.modelMinusObserved_s,null);
  s.metrics.over=.12;assert.equal(compare(s,trial()).event.modelBracket_s,null);
});
test('packaged fixtures and CLI exit codes',()=>{
  const file=f=>fs.readFileSync(path.join(root,'examples',f),'utf8');
  assert.equal(template(),file('trial_template.csv'));assert.equal(demo(),file('trial_synthetic.csv'));
  const args=['tools/compare.cjs','examples/trial_analytic_sim.json','examples/trial_synthetic.csv'];
  const call=a=>spawnSync(process.execPath,a,{cwd:root,encoding:'utf8'});
  const r=call(args);assert.equal(r.status,0,r.stderr);
  const out=JSON.parse(r.stdout);
  assert.equal(out.kind,'synthetic');assert.equal(out.eligible,false);assert.equal(out.validated,false);
  assert.equal(out.matched,101);near(out.metrics.roll.rmse,1.8854987864353583);
  assert.equal(call([...args,'--strict']).status,2);assert.equal(call(args.slice(0,-1)).status,1);
});
test('baseline interface, no simulation mutation',()=>{
  require('../src/baseline.js');
  const sim=Baseline.run({case:'F',H:120}),snap=JSON.stringify(sim);
  const r=compare(sim,demo());assert.equal(r.kind,'synthetic');assert.equal(r.matched,98);
  near(r.alignment.cutoff_s,9.725);assert.equal(snap,JSON.stringify(sim));
});
console.log('PASS',count,'trial QC test groups including CLI and baseline integration · synthetic fixtures only');
