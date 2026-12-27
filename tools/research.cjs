'use strict';
module.exports=({text,single,script})=>{
 const panel=require('./comparison-page.cjs')({text,single});
 if(require('./variant.cjs')()!==text('src/scenario-craft.js'))throw Error('Stale scenario variant');
 let page=text('research/src/shell.html'),ui=text('research/src/ui.js');
 function change(a,b){page=single(page,a,b)}
 function patch(a,b){ui=single(ui,a,b)}
 function chunk(a,z,b){
  const start=ui.indexOf(a),end=ui.indexOf(z,start);
  if(start<0||end<0)throw Error('UI chunk missing '+a);
  ui=ui.slice(0,start)+b+ui.slice(end);
 }
 change("connect-src 'none';","connect-src 'none'; worker-src blob:;");
 change('2.0 RC1','2.0 RC2.2');
 change('id="speed" type="number" value="2.6" min=".5" max="4" step=".1"', 'id="speed" type="number" value="2.6" min=".5" max="4" step=".01"');
 change('<button data-page="conv">','<button id="scOpen" data-page="scenarios">参数对比</button><button data-page="conv">');
 change('<section id="conv" hidden>',panel.form+'<section id="conv" hidden>');
 change('<h2>诊断记录</h2>', '<h2>诊断记录</h2><button data-page="scenarios">对比 R 名义参数 →</button>');
 patch("for(const k of ['lab','conv','trim','paper','guide'])", "if(id!=='scenarios'&&pendingKind==='sensitivity')cancelJob();for(const k of ['lab','conv','trim','paper','guide','scenarios'])");
 patch("json?JSON.stringify(s,null,2):s", "json?JSON.stringify(s,null,2):excelText(s)");
 change('/*STYLES*/',text('src/comparison.css')+'\n'+text('research/src/style.css')+'\n'+text('src/research-plus.css'));
 change('R 细化至 1920 Hz，F / P 至 15360 Hz。','R 从当前 H 连续翻倍两次，另与起始档直接比较。H 为 480 时可追加六档复核，计算较久，前台回退时页面可能短时无响应。F / P 仍按原表至 15360 Hz。');
 change('若两组均未发生某事件，仅检查事件同为缺失。','R 还要求纵摇最大差 ≤ 0.2°、四点最小净空差 ≤ 1 mm、事件转换顺序一致，含确认的各时差均 ≤ 20 ms，所有相邻及起始档对照均通过。两侧都缺失只核对缺失一致，无时间误差可报。');
 change('<button id="sweep">','<button id="deep" hidden>六档复核 · 480–15360 Hz</button><button id="sweep">');
 patch("$('replay').disabled=r;", "$('replay').disabled=r;$('deep').hidden=!r||c.H!==480;");
 patch("msg('convTitle',name+'　'+clock(c))","msg('convTitle',name+(r?'　目标 '+fmt(c.speed,2)+' m/s　'+c.scheme:'')+'　'+clock(c))");
 patch('未标定模型，升力受限时间 ','未标定模型，分配器总升力请求受限步数占比 ');
 patch("if(c.speed!==2.6||c.mass!==41.7)notes.push('速度或质量已偏离论文名义点。');","notes.push(precisionNote(c,m));");
 change('<main>',`<main>
 <div id="scopeR"><strong>直航研究 · 未实船验证</strong>R 为静水四自由度加移动配重，不含横移和艏摇。F、P 仅供旧版数值回归。</div>
 <div id="activity" hidden><span role="status" id="jobLabel"></span><button id="stopJob">取消计算</button></div>`);
 change('<div id="rfields">','<div id="rfields"><div class="shortcuts"><button id="nominalPreset">基准 2.6 m/s</button><button id="touchPreset">回触 2.64 m/s</button><button id="fastPreset">翼航 2.8 m/s</button></div>');
 change('<div class="tools"><button id="run"','<div class="pin"><div class="tools"><button id="run"');
 change('id="pending" role="status" class="note"></p></aside>','id="pending" role="status" class="note"></p></div></aside>');
 change('<svg id="boat"',text('src/research-plus.html')+'<svg id="boat"');
 change('<div class="scrub">','<div id="vpNote"></div><div class="scrub">');
 change('<div id="live"',`<div id="stepRow"><div><button id="firstRow">回到开始</button> <button id="backRow">−1 帧</button> <button id="nextRow">+1 帧</button></div><span id="pose"></span></div><div id="live"`);
 change('<div id="live" class="live"></div>','<div id="live" class="live"></div><div id="events"></div><span id="evNote"></span>');
 patch('window.scrollTo(0,0);',"shown=id;if(id==='lab')repaint();window.scrollTo(0,0);");
 patch("msg('now',fmt(s.t,2)+' s');","msg('now',fmt(s.t,3)+' s');");
 patch(' scene(s);',' display(s);evNote(i);');
 chunk('function launch(){',"bind('scenario'",`async function launch(){
 pause();cancelJob();const next=config();
 const result=next.H>960&&next.case==='R'?await runJob('run',next):Study.run(next);
 if(!result||!enabled)return;
 accept(next,result,Math.round(result.config.duration*.54*120));
}
`);
 patch("bind('scenario',()=>{preset();launch()}","bind('scenario',()=>{preset();return launch()}");
 patch("bind('reset',()=>{preset();launch()});","bind('reset',()=>{preset();return launch()});");
 patch("e.addEventListener('input',()=>msg('pending','设置已变更，请运行实验。当前图表仍显示上一次结果。'))","e.addEventListener('input',()=>{if(pendingKind==='run')cancelJob();msg('pending','设置已变更，请运行实验。当前图表仍显示上一次结果。')})");
 patch(" set('arm',f);"," if(pendingKind==='run')cancelJob();set('arm',f);");
 patch('function pause(){','function pause(){FoilPulse.pause();');
 patch('function tick(now){','function tick(now){\n if(!enabled||shown!==\'lab\'){pause();return}FoilPulse.tick(now,sim.config.case+(wants3D&&view&&sim.config.case===\'R\'?\' 三维回放\':\' 示意回放\'));');
 chunk('function report(kind){',"   if(kind==='refine'){",`async function report(kind){
 cancelJob();const job=++ticket;
 msg('sResult','正在本地计算…');$('exportStudy').disabled=true;
 const p=active;
 let data;
 try{data=await runJob(kind,p)}catch(e){msg('sResult','计算未完成，请检查参数。');throw e}
 if(!data||job!==ticket||!enabled)return;
 let html='';
`);
 patch('     data=Study.refine(p);','');
 patch("   if(kind==='refine'){", "   if((kind==='refine'||kind==='deep')&&p.case==='R'){html=auditHtml(data)}else if(kind==='refine'){");
 patch('   html+=tbl(names,data.runs.map(', "   if(!((kind==='refine'||kind==='deep')&&p.case==='R'))html+=tbl(names,data.runs.map(");
 patch("'峰值 °','起飞 s','末窗占比'", "'峰值 °',p.case==='R'?'翼航回记 s':'起飞 s','末窗占比'");
 patch('     data={runs:Study.clocks(p,p.H)};','');
 chunk('     const ref=Study.run({...p,H:7680', '     html=\'<p class="warn">断开反馈','');
 patch(' }),40);','');
 patch('guard(()=>{preset();launch();solve();paper()})();',text('src/research-plus.js')+'\n'+text('src/comparison-ui.js')+"\nguard(async()=>{preset();await launch();solve();paper()})();");
 const src=[['three.min.js','/*THREE_LOCAL*/']];
 for(const name of ['baseline','craft','trim','trials','study'])src.push([name+'.js',text('research/src/'+name+'.js')]);
 src.push(['plots.js',text('research/evidence/plots.js')]);
 for(const n of ['bridge','accuracy','batch','scenario-craft','dry-trim','sensitivity','jobs','pulse','view3d'])src.push([n+'.js',text('src/'+n+'.js')]);
 src.push(['scenario-data.js',panel.script]);src.push(['ui.js',ui]);change('<script>/*CODE*/</script>',src.map(([name,s])=>script(name,s)).join('\n'));
 return page;
};
