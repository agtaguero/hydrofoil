// Extract the exact embedded scripts for headless checks; no script is run in this module.
'use strict';
const fs=require('node:fs'),path=require('node:path'),legacy=require('./legacy.cjs');
const html=()=>fs.readFileSync(path.resolve(__dirname,'..','FoilLab_2_RC2_2.html'),'utf8');
function bundle(){
 const data=html().split('<script type="application/json" id="embedded">')[1].split('</script>')[0];
 return JSON.parse(data);
}
function mode(k){
 const bank=bundle();
 if(!['classic','research'].includes(k))throw Error('unknown mode');
 return bank[k].replace('/*THREE_LOCAL*/',()=>bank.three);
}
function scripts(k){
 const s={};
 for(const m of mode(k).matchAll(/<script data-fl="([^"]+)">([\s\S]*?)<\/script>/g)){
  if(m[1] in s)throw Error('duplicate script');s[m[1]]=m[2];
 }
 return s;
}
function classic(){
 const files=scripts('classic');
 const source=mode('classic').replace(/<script data-fl="pulse.js">[\s\S]*?<\/script>/,'');
 files['index.html']=source.replace(/<style data-fl="style.css">([\s\S]*?)<\/style>/,(_,css)=>{
  files['style.css']=css;
  return '<link rel="stylesheet" href="style.css">';
 }).replace(/<script data-fl="([^"]+)">[\s\S]*?<\/script>/g,(_,k)=>'<script src="'+k+'"></script>');
 files['lab.js']=legacy.restore(files['lab.js']);
 return files;
}
module.exports={html,bundle,mode,scripts,classic};
