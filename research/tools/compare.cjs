#!/usr/bin/env node
'use strict';
const fs=require('node:fs');
require('../src/trials.js');
try {
  const args=process.argv.slice(2),strict=args.includes('--strict');
  const files=args.filter(x=>x!=='--strict');
  if(files.length<2||files.length>3)throw new Error('用法　node tools/compare.cjs sim.json trial.csv [options.json] [--strict]');
  const read=p=>fs.readFileSync(p,'utf8').replace(/^\uFEFF/,'');
  const sim=JSON.parse(read(files[0])), csv=read(files[1]), opts=files[2]?JSON.parse(read(files[2])):{};
  const result=globalThis.Trials.compare(sim,csv,opts);
  process.stdout.write(JSON.stringify(result,null,2)+'\n');
  if(strict&&!result.eligible)process.exitCode=2;
} catch(e){console.error(e.message);process.exitCode=1}
