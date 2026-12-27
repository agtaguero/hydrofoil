'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),vm=require('node:vm');
const root=path.resolve(__dirname,'..'),legacy=require('./legacy.cjs'),extract=require('./extract.cjs');
const text=p=>fs.readFileSync(path.join(root,p),'utf8');
function single(s,a,b){if(s.indexOf(a)<0||s.indexOf(a)!==s.lastIndexOf(a))throw Error('Unexpected template '+a);return s.replace(a,()=>b)}
function script(name,body){
 if(/<\/script/i.test(body))throw Error('unescaped inline '+name);
 new vm.Script(body,{filename:name});return '<script data-fl="'+name+'">'+body+'</script>';
}
function build(v1){
 const src=v1?Object.fromEntries(fs.readdirSync(v1).map(n=>[n,fs.readFileSync(path.join(v1,n),'utf8')])):extract.classic();
 src['three-LICENSE.txt']=text('THREE-LICENSE.txt');
 for(const row of text('tools/v1.sha256').trim().split('\n')){
  const [digest,key]=row.split('  dist/');if(!key)continue;
  if(crypto.createHash('sha256').update(src[key]).digest('hex')!==digest)throw Error('Wrong v1 source '+key);
 }
 let classic=src['index.html'].replace('<link rel="stylesheet" href="style.css">',()=>'<style data-fl="style.css">'+src['style.css']+'</style>');
 src['lab.js']=legacy.integrate(src['lab.js']);
 const three=src['three.min.js'];script('three.min.js',three);src['three.min.js']='/*THREE_LOCAL*/';
 classic=classic.replace(/<script src="([^"]+)"><\/script>/g,(_,k)=>script(k,src[k]));
 classic=single(classic,'</head>',script('pulse.js',text('src/pulse.js'))+'</head>');
 const research=require('./research.cjs')({text,single,script});
 const bank=JSON.stringify({classic,research,three}).replaceAll('<','\\u003c');
 let html=text('src/index.html');
 for(const [t,s] of [['THEME',text('src/theme.css')],['BRIDGE',text('src/bridge.js')],['SHELL',text('src/shell.js')],['DATA',bank]])html=single(html,'/*'+t+'*/',s);
 return html;
}
if(require.main===module){
 const result=build(process.argv[2]);
 if(process.argv[3]==='--check'||!process.argv[2]){
  if(result!==extract.html())throw Error('packaged version differs');
  console.log('PASS byte-identical build');
 }else{
  fs.writeFileSync(path.join(root,'FoilLab_2_RC2_2.html'),result);console.log('built',Buffer.byteLength(result));
 }
}
module.exports={build};
