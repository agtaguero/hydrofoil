'use strict';
module.exports=({text,single})=>{
 const {values,design}=JSON.parse(text('results/sensitivity/design.json'));
 const data=JSON.parse(text('results/sensitivity/details.json'));
 const audit=JSON.parse(text('results/balance/summary.json'));
 const esc=s=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('"','&quot;');
 let form=text('src/comparison.html');
 const controls=values.map(s=>'<div class="sc-input"><label for="sc_'+s.key+'">'+esc(s.name)+' <small>'+esc(s.unit)+'</small></label><input id="sc_'+s.key+'" type="number" step="any" min="'+s.min+'" max="'+s.max+'" value="'+s.value+'" required aria-describedby="bounds_'+s.key+'"><span id="bounds_'+s.key+'">'+s.min+' 至 '+s.max+' · 名义 '+s.value+'</span></div>').join('\n');
 form=single(form,'<!--FIELDS-->',controls);
 const groups={nominal:'名义基线',single:'单参数',pair:'双参数',factorial:'六因素联合'};
 const options=design.map(({id,group,p})=>{
  const edits=values.filter(s=>s.value!==p[s.key]).map(s=>s.name+' '+p[s.key]);
  return '<option value="'+esc(id)+'">'+esc(id+' · '+groups[group]+(group==='factorial'?'':(' '+edits.join(' / '))))+'</option>';
 }).join('');
 form=single(form,'<!--OPTIONS-->',options);
 const catalog=data.map(({id,group,mode,pass,runs:[r]})=>({id,group,mode,pass,type:r.type,dry:r.times.firstDry,first:r.times.first,
  height:r.metrics.meanHeight,gap:r.stats.peakMinGap,margin:r.trim.frontMargin,pitch:r.tail.pitch,trim:r.trim.ok,speed:r.metrics.meanU}));
 if(catalog.length!==218||!audit.dryNominal)throw Error('incomplete study');
 const payload=JSON.stringify({catalog,dry:audit.dryNominal,tail:audit.rows[0].tailMean,work:audit.rows[0].work}).replaceAll('<','\\u003c');
 return {form,script:'globalThis.FoilCatalog='+payload+';\n'};
};
