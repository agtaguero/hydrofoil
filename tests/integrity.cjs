'use strict';
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),assert=require('node:assert/strict'),crypto=require('node:crypto');
const root=path.join(__dirname,'..');
const read=p=>fs.readFileSync(path.join(root,p),'utf8');
const ex=require('../tools/extract.cjs'),b=require('../tools/build.cjs'),legacy=require('../tools/legacy.cjs');
const sha=x=>crypto.createHash('sha256').update(x).digest('hex');
assert(b.build()===ex.html());assert.equal(sha(read('research/FoilLab_2.html')),'c050500d0e9819209b0aa51b04e5c56bdede273a6e2c5d21149c52c112a4567f');
for(const mode of ['classic','research']){
 const raw=ex.mode(mode),parts=ex.scripts(mode);
 assert(!/<link |<script [^>]*src=|<iframe|<object /i.test(raw));
 assert(!raw.includes('/*THREE_LOCAL*/'));
 for(const [k,body] of Object.entries(parts)){
  new vm.Script(body,{filename:mode+'/'+k});
  if(k!=='three.min.js')assert(!/\bfetch\(|XMLHttpRequest|WebSocket|sendBeacon/.test(body));
 }
 const head=raw.split('<script data-fl="three.min.js"')[0];
 const ids=Array.from(head.matchAll(/\bid="([^"]+)"/g),m=>m[1]);
 assert.equal(ids.length,new Set(ids).size);
 assert(parts['pulse.js']===read('src/pulse.js'));
 const c=vm.createContext({});vm.runInContext(parts['pulse.js'],c);
 const m=c.FoilPulse;assert(!m.read());let time=0;
 m.tick(time,'classic');
 for(let i=0;i<220;i++){time+=i<200?16:64;m.tick(time,'classic')}
 let r=m.read();assert.equal(r.n,180);assert.equal(r.median,16);assert.equal(r.p95,64);assert.equal(r.above50,20);
 m.pause();m.tick(1e8,'classic');assert.deepEqual(m.read(),r);
 m.tick(1e8+20,'race');assert(!m.read());m.tick(1e8+39,'race');assert.equal(m.read().median,19);
 m.reset();assert(!m.read());
}
const old=ex.classic(),cl=ex.scripts('classic'),res=ex.scripts('research');
assert.equal(cl['lab.js'],legacy.integrate(old['lab.js']));
assert.throws(()=>legacy.integrate('obsolete'));
assert(!cl['craft.js']&&!res['dynamics.js']&&!res['pilot.js']&&!res['experiments.js']);
for(const k of ['study','trials','baseline','craft','trim']){
 assert(res[k+'.js']===read('research/src/'+k+'.js'));
}
for(const n of ['jobs','accuracy','batch','view3d','bridge','scenario-craft','dry-trim','sensitivity'])assert(res[n+'.js']===read('src/'+n+'.js'));
console.log('PASS integrity | v1 bytes restored from build, research solver identities, isolated globals, offline dependencies, deterministic rebuild, frame timer bounds and suspended gap.');
