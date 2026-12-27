'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
assert(require('./variant.cjs')()===fs.readFileSync(path.join(__dirname,'../src/scenario-craft.js'),'utf8'));
for(const n of ['craft','study'])require('../research/src/'+n+'.js');
for(const n of ['accuracy','scenario-craft','dry-trim','sensitivity'])require('../src/'+n+'.js');
module.exports=FoilSensitivity;
