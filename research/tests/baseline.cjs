/* Standalone regression suite; only reads fixtures and optional archived source.
   node tests/baseline.cjs [optional/path/to/v1/dist/dynamics.js] [--json] [--python-csv=file.csv] */
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
require('../src/baseline.js');
const {run, refine, replay} = globalThis.Baseline;

const fixture = name => fs.readFileSync(path.join(__dirname,'golden',name),'utf8');
function csv(name) {
  const chosen = process.argv.slice(2).find(a=>a.startsWith('--python-csv='));
  const body = chosen && name==='reference_full.csv' ? fs.readFileSync(chosen.slice(13),'utf8') : fixture(name);
  const [header,...rows] = body.trim().split(/\r?\n/);
  const keys=header.split(',');
  return rows.map(line => {
    const values=line.split(',');
    assert.equal(values.length, keys.length);
    return Object.fromEntries(keys.map((k,i) => [k,values[i] === '' ? null :
        (Number.isFinite(Number(values[i])) ? Number(values[i]) : values[i])]));
  });
}

const report={runtime:process.version, reference:'353db2f6e484c467fad308e35d42c0e294c4c028',
  nativeSteps:0, closed:0, python:0, playback:0, maxDelta:{}, refinement:{}, original:null};
function match(group, label, actual, expected, tol=1e-9) {
  const delta=actual===expected ? 0 : actual===null || expected===null ? Infinity : Math.abs(actual-expected);
  assert.ok(delta<=tol, group+' '+label+' actual='+actual+' expected='+expected);
  report.maxDelta[group]=Math.max(report.maxDelta[group] || 0, delta);
}

// Fixtures retain all raw simulation diagnostics, even beyond the roll boundary.
const audit=csv('metrics.csv');
assert.equal(audit.length,82);
const lookup = new Map();
for (const row of audit) {
  const c={case:row.tag,H:row.hz,C:row.C,Z:row.Z,A:row.A,F:row.F};
  const r=run(c);
  assert.equal(r.samples.length,2401);
  assert.equal(r.samples[0].height,-0.065);
  assert.equal(r.samples[0].lift,0);
  assert.equal(r.samples[2400].t,20);
  assert.deepEqual(r.counts,{C:row.nCtrl,Z:row.nZ,A:row.nAct,F:row.nFil});
  for (const [prefix, result] of [['',r.metrics],['a_',r.aligned]]) {
    for (const [source,field] of [
      ['peak','peak'],['tpeak','tpeak'],['first','first'],['over','over'],['flyEnd','flyEnd'],
      ['nEnd','nEnd'],['occupancy','occupancy'],['rms','rms'],['uMean','meanU'],
      ['mxRear','maxRear'],['minRear','minRear'],['above12_s','above12_s'],
      ['below0_s','below0_s'],['diffSat_s','diffSat_s']
    ]) {
      const discrete=['first','over','flyEnd','nEnd','tpeak','occupancy'].includes(field);
      match('closed',row.id+' '+prefix+source, result[field], row[prefix+source], discrete?0:1e-9);
    }
  }
  assert.equal(r.metrics.invalid,row.over!==null);
  const alignedCount=r.samples.slice(-600).reduce((n,v)=>n+Number(v.flight),0);
  assert.equal(alignedCount,r.aligned.flyEnd);
  assert.ok(r.metrics.maxRear>12);
  assert.equal(lookup.has(row.id),false);
  lookup.set(row.id,r.metrics);
  report.nativeSteps+=row.hz*20;
  report.closed++;
}
assert.equal(report.nativeSteps,4598400);

// Independent Python implementation from the previous audit.
const pyKeys=new Set();
for (const p of csv('reference_full.csv')) {
  const key=[p.case==='pid'?'P':'F',p.H,p.C,p.A,p.F].join('-');
  assert(!pyKeys.has(key)); pyKeys.add(key);
  const m=lookup.get(key);
  assert(m);
  for(const [field,value] of [['peak',p.peak_deg],['rms',p.tail_rms_deg],['meanU',p.tail_speed_mps]])
    match('python',key+' '+field,m[field],value,1e-8);
  assert.deepEqual([m.tpeak,m.first,m.over,m.flyEnd,m.nEnd],
                   [p.peak_s,p.takeoff_s,p.first_over20_s,p.tail_count,p.tail_steps]);
  report.python++;
}
assert.equal(report.python,34);

// Open-loop replay from the 7680 Hz closed-loop trace with held 120 Hz actuators.
const replayRows=JSON.parse(fixture('replay.json'));
for(const tag of ['F','P']){
  const ref=run({case:tag,H:7680});
  for(const row of replayRows.filter(q=>q.tag===tag)){
    const rb=replay(ref,row.hz);
    let sq=0,mx=0;
    for(let j=1;j<rb.samples.length;j++){
      const d=rb.samples[j].roll-ref.samples[j].roll;
      sq+=d*d;mx=Math.max(mx,Math.abs(d));
    }
    match('replay',tag+' peak',rb.metrics.peak,row.peak);
    match('replay',tag+' phi8',rb.samples.at(-1).roll,row.phi8);
    match('replay',tag+' rms',Math.sqrt(sq/960),row.rmsVs7680);
    match('replay',tag+' max',mx,row.maxVs7680);
    assert.equal(rb.metrics.over,row.over);
    if(row.hz===7680)assert.deepEqual(rb.samples,ref.samples.slice(0,961));
    report.playback++;
  }
  const result=refine({case:tag});
  assert.equal(result.passedLastTwo,true);
  const last=result.pairs.at(-1);
  assert.equal(last.next,15360);
  assert(last.roll.max<0.2 && last.height.max<0.001 && last.firstGap<=.02);
  assert(result.pairs.at(-2).pRoll>0.9 && result.pairs.at(-2).pRoll<1.15);
  if(tag==='F'){
    assert.equal(result.runs[0].metrics.over,9.725);
    assert.equal(result.runs[0].metrics.occupancy,0);
    assert.equal(result.runs[1].metrics.occupancy,1);
    assert.equal(result.pairs[0].pass,false);
    assert.equal(result.pairs[0].pRoll,null);
    assert.equal(result.pairs.at(-3).pass,false);
  }
  report.refinement[tag]=result;
}
assert.equal(report.playback,14);

// Frequency validation, scheduling and lack of shared mutable state.
for(const bad of [{H:0},{H:199},{C:70},{Z:NaN},{A:0},{F:13},{duration:1.5},{offset:1},
                  {throttle:Infinity},{throttle:-.01},{case:'X'},{mass:41.7},{validated:true},{load_id:'real'}])
  assert.throws(()=>run(bad),RangeError);
assert.throws(()=>refine({},[120,240,360]),RangeError);
assert.throws(()=>replay(run({A:240}),120),RangeError);
const special={case:'P',H:960,C:30,Z:60,F:40,A:120,offset:0,throttle:0,duration:2};
const dry=run(special);
assert.deepEqual(dry.counts,{C:60,Z:120,F:80,A:240});
assert.equal(dry.metrics.first,null);
assert.equal(dry.metrics.occupancy,0);
assert.equal(dry.metrics.nEnd,1920);
assert.deepEqual(run(special),dry);
const a=run({case:'F',H:3840,C:10,Z:120});
const b=run({case:'F',H:3840,C:120,Z:10});
assert(a.metrics.peak>10 && b.metrics.peak<3.2);

// Optional same-clock direct check, never used when starting the application.
const originalPath=process.argv.slice(2).find(x=>!x.startsWith('--'));
if(originalPath) {
  const src=path.resolve(originalPath);
  const hash=crypto.createHash('sha256').update(fs.readFileSync(src,'utf8').replaceAll('\r\n','\n')).digest('hex');
  assert.equal(hash,'d02aa04d3795821a88c8f2238f1c9bc4908478e7ec5b8c5e123ef3179fd3d2ab','v1 仿真源不符');
  require(src);
  const O=globalThis.Hydro, deg=180/Math.PI;
  let count=0;
  for(const tag of ['F','P'])for(const H of [120,240,480,960]){
    const p={...O.defaults,...(tag==='F' ? {control:'foil',offset:.001,throttle:.7} : {control:'pid',offset:.008})};
    const state=O.initial(p,false);
    run({case:tag,H,C:H,Z:H,F:H,A:H},v=>{
      O.step(state,p,1/H);
      for(const [k,value] of [
        ['roll',state.phi*deg],['rate',state.rollRate*deg],['u',state.u],['pitch',state.theta*deg],
        ['height',state.height],['liftStart',state.lift],['buoyStart',state.buoyancy],['diff',state.diff],
        ['ballast',state.ballast], ['front',state.incidence],['rear',state.aftIncidence]
      ]) match('original',k,v[k],value);
      count++;
    });
  }
  assert.equal(count,72000);
  report.original={sha256:hash,comparedSteps:count,fieldsPerStep:11};
}
report.result='PASS';
if (process.argv.includes('--json')) console.log(JSON.stringify(report,null,2));
else {
  console.log('PASS | '+report.closed+' closed, '+report.nativeSteps+' steps, '+report.python+
    ' Python, '+report.playback+' replay, mixed clocks, invalid inputs, 2 consecutive refinements');
  console.log('Maximum absolute differences:',report.maxDelta);
  if(report.original) console.log('Direct v1 checks:',report.original.comparedSteps,'steps × 11 fields');
  else console.log('Optional direct v1 comparison skipped (no path supplied).');
  for(const tag of ['F','P']) {
    console.log(tag,'last two grid pairs. Time s, height m, roll deg');
    console.table(report.refinement[tag].pairs.slice(-2).map(p=>({
      H:p.H,next:p.next,rollMax:p.roll.max,rollRms:p.roll.rms,heightMax:p.height.max,firstGap:p.firstGap,pass:p.pass
    })));
  }
}
