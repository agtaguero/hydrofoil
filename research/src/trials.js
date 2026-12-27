/* FoilLab • Offline, synchronized, single-run CSV. No network or dependencies.
   Registration is explicit. Validation of experimental provenance is always human. */
(() => {
  'use strict';
  const metaFields = [
    'run_id','kind','source_id','usage','case_id','load_id','setup_id','mass_kg',
    'clock_id','sample_hz','sync_bound_s','roll_ref','height_ref','draft_m',
    'speed_ref','contact_ref','roll_bound_deg','height_bound_m','u_bound_mps'
  ];
  const columns = [...metaFields,'t_s','roll_deg','height_m','u_mps','hull_contact'];
  const channels = ['roll','height','u'];
  const uncertainty = {roll:'roll_bound_deg', height:'height_bound_m', u:'u_bound_mps'};
  const fail = msg => { throw new Error('航次数据　' + msg); };
  const finite = x => Number.isFinite(x) && Math.abs(x) < 1e12;
  // This tolerance only reconciles floating-point representations of the same timestamp.
  const eps = (a,b) => 16 * Number.EPSILON * Math.max(1,Math.abs(a),Math.abs(b));
  const same = (a,b) => Math.abs(a-b) <= eps(a,b);
  function number(s,key,line,optional=false) {
    if (optional && s==='') return null;
    if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(s) || !finite(Number(s)))
      fail('第 '+line+' 行 '+key+' 需要有限的十进制数');
    return Number(s);
  }
  // Quoted fields and doubled quotes. Multiline records are deliberately unsupported.
  function fields(line,n) {
    let a=[], s='', quoted=false, closed=false;
    for (let i=0; i<line.length; i++) {
      const c=line[i];
      if(quoted) {
        if(c!=='"') s+=c;
        else if(line[i+1]==='"'){s+='"';i++}
        else {quoted=false;closed=true}
      } else if(c===',') {a.push(s.trim());s='';closed=false}
      else if(c==='"' && !s && !closed) quoted=true;
      else if(c==='"'||(closed&&c.trim())) fail('第 '+n+' 行引号格式错误');
      else s+=c;
      if(a.length>columns.length || s.length>160) fail('第 '+n+' 行字段过多或过长');
    }
    if(quoted) fail('第 '+n+' 行引号未闭合或存在跨行字段');
    a.push(s.trim());
    return a;
  }
  function metadata(raw,line) {
    const m={...raw};
    for(const k of ['run_id','source_id','case_id','load_id','setup_id','clock_id']) {
      if(!/^[\p{L}\p{N}_][\p{L}\p{N}_.:@+\/ -]{0,95}$/u.test(m[k]))
        fail(k+' 只能使用简短的标识符，首位为文字、数字或下划线');
    }
    const enums={
      kind:['synthetic','measured'], usage:['debug','fit','holdout'],
      roll_ref:['starboard_down','port_down'],
      height_ref:['keel_clearance','rise_local'],
      speed_ref:['through_water','ground'], contact_ref:['sensor','video','none','synthetic']
    };
    for(const [k,values] of Object.entries(enums)) if(!values.includes(m[k]))
      fail(k+' 需取 '+values.join(' / '));
    if(m.contact_ref!=='none' && ((m.kind==='synthetic') !== (m.contact_ref==='synthetic')))
      fail('实测与合成接触记录不得混用');
    if(m.kind==='measured' && [m.run_id,m.source_id,m.setup_id].some(s=>/^SYNTHETIC/i.test(s)))
      fail('合成样例标识不可用作实测证据');
    for(const k of ['mass_kg','sample_hz']) {
      m[k]=number(m[k],k,line);
      if(!(m[k]>0))fail(k+' 必须为正数');
    }
    if(m.sample_hz>1e6)fail('sample_hz 超出导入器范围');
    for(const k of ['draft_m','sync_bound_s',...Object.values(uncertainty)]) {
      m[k]=number(m[k],k,line,true);
      if(m[k]!==null && m[k]<0)fail(k+' 不应为负');
    }
    if(m.height_ref==='rise_local' && !(m.draft_m>0))fail('rise_local 需要本航次实测静吃水 draft_m');
    return m;
  }
  const parsedRecords=new WeakSet();
  function parse(csv) {
    if(typeof csv!=='string' || csv.length>16*1024*1024)fail('需要不超过 16 Mi 字符的 CSV 文本');
    const lines=csv.replace(/^\uFEFF/,'').replace(/\r\n?/g,'\n').split('\n');
    if(lines.length>100004)fail('单个 CSV 限 100000 个采样点');
    const header=fields(lines[0],1);
    if(header.length!==columns.length || new Set(header).size!==header.length || columns.some(k=>!header.includes(k)))
      fail('表头需与模板相同，列可换序，不可增删、重复或改变单位');
    let raw=null, meta=null, gaps=0, irregular=0;
    const rows=[],warnings=[];
    for(let i=1;i<lines.length;i++) {
      if(!lines[i].trim())continue;
      const line=i+1, f=fields(lines[i],line);
      if(f.length!==columns.length)fail('第 '+line+' 行列数与表头不同');
      const row=Object.fromEntries(header.map((k,j)=>[k,f[j]]));
      if(!raw) {
        raw=Object.fromEntries(metaFields.map(k=>[k,row[k]]));
        meta=metadata(raw,line);
      } else for(const k of metaFields) if(row[k]!==raw[k])fail('第 '+line+' 行 '+k+' 变化，请按航次和配置拆分文件');
      const t=number(row.t_s,'t_s',line);
      if(Math.abs(t)>1e6)fail('t_s 需为相对事件的秒数，不能直接输入纪元时间戳');
      let gap=false;
      if(rows.length) {
        const previous=rows[rows.length-1].t,dt=t-previous;
        if(!(dt>eps(t,previous)))fail('第 '+line+' 行时间倒序或重复');
        if(dt>1.5/meta.sample_hz+eps(t,previous)){gaps++; gap=true}
        if(dt<.5/meta.sample_hz-eps(t,previous))irregular++;
      }
      const maybe=k=>number(row[k],k,line,true);
      let roll=maybe('roll_deg'), height=maybe('height_m');
      const speed=maybe('u_mps'),contact=maybe('hull_contact');
      if(roll!==null){
        if(Math.abs(roll)>180)fail('横摇角需在 ±180° 内');
        if(meta.roll_ref==='port_down')roll=-roll;
      }
      if(height!==null&&meta.height_ref==='rise_local')height-=meta.draft_m;
      if(contact!==null && (meta.contact_ref==='none'||(contact!==0&&contact!==1)))
        fail('第 '+line+' 行接触量应为 1 或 0，并注明独立记录来源');
      rows.push(Object.freeze({t,roll,height,u:meta.speed_ref==='through_water'?speed:null,
        ground:meta.speed_ref==='ground'?speed:null,contact,gap}));
    }
    if(rows.length<2 || rows.length>100000)fail('需要 2 至 100000 个严格递增的时间样本');
    if(!channels.some(k=>rows.some(r=>r[k]!==null)))fail('没有可用的横摇、净空或对水前速记录');
    if(gaps)warnings.push('检测到 '+gaps+' 处采集间断，未插补观测值。');
    if(irregular)warnings.push('检测到 '+irregular+' 处间隔小于标称周期一半，请核实采样率。');
    if(meta.speed_ref==='ground')warnings.push('对地速度仅保留，不与模型的对水前速比较。');
    if(meta.height_ref==='rise_local')warnings.push('已按本航次吃水将相对局部水面的升高量换算为龙骨净空。');
    const record=Object.freeze({meta:Object.freeze(meta),rows:Object.freeze(rows),warnings:Object.freeze(warnings),gaps,irregular});
    parsedRecords.add(record);
    return record;
  }
  function firstDry(record,shift) {
    const {meta:m,rows}=record;
    const unknown=reason=>({firstDry_s:null,bracket_s:null,expanded_s:null,reason,source:m.contact_ref});
    if(m.contact_ref==='none')return unknown('无独立接触记录');
    for(let i=0;i<rows.length;i++) {
      const p=rows[i];
      if(p.gap||p.contact===null)return unknown('首次离水前有缺测或时间间断');
      if(p.contact===0) {
        if(i===0)return unknown('记录开始时已离水，首次事件不可定位');
        const a=rows[i-1].t+shift,b=p.t+shift,d=m.sync_bound_s;
        return {firstDry_s:b,bracket_s:[a,b],expanded_s:d===null?null:[a-d,b+d],
          source:m.contact_ref,reason:'首次观察到艇底全干，事件位于前一湿样本与该干样本之间'};
      }
    }
    return unknown('记录中未观察到艇底完全离水');
  }
  function checkSim(sim) {
    const series=sim?.samples;
    if(!Array.isArray(series)||series.length<2)fail('仿真样本不足');
    const steps=[];
    for(let i=0;i<series.length;i++){
      const p=series[i];
      if(!p||!finite(p.t)||Math.abs(p.t)>1e6||!channels.every(k=>finite(p[k])))
        fail('仿真第 '+(i+1)+' 点存在无效值或缺测');
      if(i){
        const delta=p.t-series[i-1].t;
        if(delta<=eps(p.t,series[i-1].t))fail('仿真时间必须严格递增');
        steps.push(delta);
      }
    }
    steps.sort((a,b)=>a-b);
    return steps[Math.floor((steps.length-1)/2)];
  }
  function lower(series,t){
    let lo=0,hi=series.length;
    while(lo<hi){const mid=Math.floor((lo+hi)/2);if(series[mid].t<t)lo=mid+1;else hi=mid}
    return lo;
  }
  const values=p=>({roll:p.roll,height:p.height,u:p.u});
  function estimate(series,t,gap){
    const j=lower(series,t),a=series[j-1],b=series[j];
    if(b&&same(b.t,t))return values(b);
    if(a&&same(a.t,t))return values(a);
    if(!a||!b||b.t-a.t>gap+eps(a.t,b.t))return null;
    const f=(t-a.t)/(b.t-a.t);
    return Object.fromEntries(channels.map(k=>[k,a[k]+f*(b[k]-a[k])]));
  }
  // Exact extrema of the linear reconstruction over [t-d,t+d].
  // Large uncertainty outside the sampled interval remains unknown, never extrapolated.
  function envelope(series,t,d,gap) {
    if(d===null)return null;
    const a=estimate(series,t-d,gap),b=estimate(series,t+d,gap);
    if(!a||!b)return null;
    const range={};
    function add(p){
      for(const k of channels) {
        if(!range[k])range[k]=[p[k],p[k]];
        else {range[k][0]=Math.min(range[k][0],p[k]);range[k][1]=Math.max(range[k][1],p[k])}
      }
    }
    add(a);add(b);
    const first=lower(series,t-d),last=lower(series,t+d);
    if(last-first>10000)return null;
    for(let j=first;j<last;j++){
      if(j>first && series[j].t-series[j-1].t>gap+eps(series[j].t,series[j-1].t))return null;
      add(series[j]);
    }
    if(last>first&&last<series.length&&series[last].t-series[last-1].t>gap+eps(series[last].t,series[last-1].t))return null;
    return range;
  }
  function stats(aligned,k) {
    let n=0,sum=0,abs=0,sq=0,max=0,known=0,outside=0,inside=0;
    let duration=0, integral=0, prev=null;
    for(const row of aligned) {
      const e=row.error[k],x=row.extra[k];
      if(e===null){prev=null;continue}
      if(prev && !row.breakBefore){
        const dt=row.t-prev.t;
        duration+=dt;
        integral+=.5*dt*(prev.error[k]**2+e*e);
      }
      prev=row;
      n++;sum+=e;abs+=Math.abs(e);sq+=e*e;max=Math.max(max,Math.abs(e));
      if(x!==null){known++;outside+=x*x;inside+=Number(x===0)}
    }
    return {n,bias:n?sum/n:null,mae:n?abs/n:null,rmse:n?Math.sqrt(sq/n):null,maxAbs:n?max:null,
      duration_s:duration,rmseTime:duration>0?Math.sqrt(integral/duration):null,
      boundsKnown:known,withinBound:inside,rmseOutside:known?Math.sqrt(outside/known):null};
  }
  function compare(sim,input,options={}) {
    const record=typeof input==='string'?parse(input):input;
    if(!parsedRecords.has(record))fail('请传入 CSV 文本或同一实例的 parse 返回值');
    const {meta,rows}=record;
    const keys=['timeShift_s','maxSimGap_s','sync_id','case_id','load_id','mass_kg','setup_id','clock_id'];
    if(!options||typeof options!=='object'||Array.isArray(options)||Object.keys(options).some(k=>!keys.includes(k)))
      fail('对齐选项格式错误或存在未识别字段');
    if(options.sync_id!=null && (typeof options.sync_id!=='string'||!options.sync_id.trim()))fail('sync_id 需为非空字符串');
    const warnings=[...record.warnings],blockers=[];
    const nominalStep=checkSim(sim),cfg=sim.config||{};
    const shift=options.timeShift_s??0, maxGap=options.maxSimGap_s??Math.min(.1,nominalStep*1.5);
    if(!finite(shift)||Math.abs(shift)>1e6||!finite(maxGap)||maxGap<=0)
      fail('无效对时偏移或仿真插值间隔');
    const simOver=sim.metrics?.over;
    if(simOver!=null && !finite(simOver))fail('仿真越界时刻无效');
    const limitPoint=sim.samples.find(p=>Math.abs(p.roll)>20||p.valid===false||
      (sim.mode==='research'&&finite(p.pitch)&&Math.abs(p.pitch)>12));
    const hasLimit=simOver!=null||!!limitPoint||sim.metrics?.invalid===true;
    if(simOver!=null&&(simOver<sim.samples[0].t||simOver>sim.samples[sim.samples.length-1].t))
      fail('仿真越界时刻在记录范围之外');
    if(simOver===undefined)blockers.push('未提供原生步长越界记录。');
    if(shift!==0&&!options.sync_id)blockers.push('外部时移缺少独立同步记录标识。');
    const expected={};
    for(const [name,v] of Object.entries({case_id:cfg.case??cfg.case_id,load_id:cfg.load_id,
      setup_id:cfg.setup_id,mass_kg:cfg.mass??cfg.mass_kg,clock_id:cfg.clock_id})) {
      if(v!=null && options[name]!=null && v!==options[name])fail('不得用选项覆盖仿真 '+name);
      expected[name]=v??options[name]??null;
    }
    if(expected.case_id==='R'&&expected.load_id==='nominal'+expected.mass_kg)blockers.push('默认名义质量编号缺少独立装载记录。');
    if(sim.mode==='baseline'||expected.case_id==='F'||expected.case_id==='P')blockers.push('演示基线不可作为实艇对照候选。');
    if(meta.kind==='synthetic')blockers.push('合成数据只用于检查管线。');
    if(meta.usage!=='holdout')blockers.push('记录未声明为独立留出航次。');
    if(hasLimit)blockers.push('仿真存在越界，越界后不参加残差统计。');
    for(const [k,label] of Object.entries({case_id:'工况',load_id:'装载',setup_id:'设置',mass_kg:'总质量',clock_id:'共同触发事件'})){
      if(expected[k]===null)blockers.push('缺少仿真侧'+label+'标识或数值。');
      else if(meta[k]!==expected[k])blockers.push(label+'与仿真不匹配。');
    }
    if(meta.sync_bound_s===null||channels.some(k=>meta[uncertainty[k]]===null))
      blockers.push('同步或测量误差界不全。');
    if(meta.sync_bound_s!==null&&meta.sync_bound_s>1/meta.sample_hz)
      blockers.push('同步误差界超过一个观测周期。');
    if(record.gaps||record.irregular)blockers.push('时标间断或采样间隔异常。');
    if(meta.speed_ref!=='through_water')blockers.push('缺少对水前速。');
    if(shift!==0)warnings.push('已应用外部给定时移 '+shift+' s，需保留独立同步依据。');
    if(cfg.validated!==true)warnings.push('该仿真配置仍待实测验证。');
    const event=firstDry(record,shift);
    if(event.firstDry_s===null)warnings.push(event.reason+'。');
    if(meta.contact_ref==='none'||rows.some(r=>r.contact===null))blockers.push('缺少完整独立接触时历，无法核对事件。');
    const cutoff=hasLimit&&simOver==null&&!limitPoint ? sim.samples[0].t
      : Math.min(finite(simOver)?simOver:Infinity,limitPoint?.t??Infinity);
    const series=sim.samples.filter(p=>p.t<cutoff);
    const samples=[];
    const gaps=[];
    for(let j=1;j<series.length;j++){
      const a=series[j-1].t,b=series[j].t;
      if(b-a>maxGap+eps(a,b) && b>rows[0].t+shift && a<rows[rows.length-1].t+shift)
        gaps.push({a,b});
    }
    if(gaps.length)blockers.push('仿真覆盖时段含 '+gaps.length+' 处超阈值采样间隔。');
    let matched=0,gapIndex=0;
    for(const row of rows) {
      const t=row.t+shift;
      const pred=estimate(series,t,maxGap);
      const range=pred?envelope(series,t,meta.sync_bound_s,maxGap):null;
      const error={},extra={};
      for(const k of channels) {
        error[k]=pred&&row[k]!==null?pred[k]-row[k]:null;
        const b=meta[uncertainty[k]];
        extra[k]=error[k]!==null&&range&&b!==null?
          Math.max(0,range[k][0]-row[k]-b,row[k]-range[k][1]-b):null;
      }
      if(channels.every(k=>error[k]!==null))matched++;
      const prev=samples[samples.length-1];
      while(prev&&gapIndex<gaps.length&&gaps[gapIndex].b<=prev.t)gapIndex++;
      const crossGap=!!prev && gapIndex<gaps.length && gaps[gapIndex].a<t;
      samples.push({t,observed:values(row),predicted:pred,error,extra,breakBefore:row.gap||crossGap});
    }
    const metrics=Object.fromEntries(channels.map(k=>[k,stats(samples,k)]));
    if(matched!==rows.length)blockers.push('存在未覆盖、缺失或越界的对齐点。');
    if(channels.some(k=>metrics[k].n>metrics[k].boundsKnown))
      warnings.push('部分时刻的完整误差界不可计算，未做区间外推。');
    if(channels.some(k=>!metrics[k].boundsKnown))blockers.push('存在无可评估误差界的通道。');
    if(meta.contact_ref!=='none' && rows[0].contact===0)blockers.push('起点已离水，首次离水事件不明。');
    const eligible=blockers.length===0;
    // Keep model hull contact separate from the one-second foil-flight rule.
    // The four model clearances are a surrogate, even if their timing agrees.
    event.modelBracket_s=null;
    event.modelMinusObserved_s=null;
    const td=sim.metrics?.firstDry, H=cfg.H;
    if(sim.mode==='research' && Number.isSafeInteger(H) && H>0 && finite(td) &&
       sim.samples[0].dry===false && td-1/H>=sim.samples[0].t && td<cutoff &&
       td<=sim.samples[sim.samples.length-1].t) {
      event.modelBracket_s=[td-1/H,td];
      if(eligible && event.expanded_s && event.expanded_s[0]>=series[0].t &&
         event.expanded_s[1]<=series[series.length-1].t &&
         td-1/H>=rows[0].t+shift && td<=rows[rows.length-1].t+shift)
        event.modelMinusObserved_s=[td-1/H-event.expanded_s[1],td-event.expanded_s[0]];
    }
    const status=meta.kind==='synthetic'?'合成演示 · 不构成实测验证':eligible?
      '用户声明实测 · 待人工核对来源和独立性':'用户声明实测 · 不满足对照条件';
    return {kind:meta.kind,meta,expected,eligible,validated:false,status,matched,inputCount:rows.length,
      coverage:matched/rows.length,metrics,event,warnings,blockers,alignment:{timeShift_s:shift,maxSimGap_s:maxGap,
        sync_id:options.sync_id??null,interpolation:'linear',cutoff_s:Number.isFinite(cutoff)?cutoff:null},samples};
  }
  function template(){return columns.join(',')+'\n'}
  function demo(){
    const m=['SYNTHETIC01','synthetic','SYNTHETIC-analytic','debug','F','demo12','SYNTHETIC-setup',12,
      'launch_trigger',10,.01,'starboard_down','keel_clearance','','through_water','synthetic',.15,.003,.03];
    const lines=[];
    for(let i=0;i<=100;i++){
      const t=i/10;
      const h=-.065+.205/(1+Math.exp(-1.7*(t-4.5)));
      lines.push([...m,t,(4*Math.sin(1.7*t)*Math.exp(-t/6)).toFixed(8),h.toFixed(8),
        (3.3*(1-Math.exp(-t/3))).toFixed(8),i<44?1:0].join(','));
    }
    return template()+lines.join('\n')+'\n';
  }
  globalThis.Trials=Object.freeze({parse,compare,template,demo});
})();
