/* Pure SI/display adapters. State ownership stays in the producing engine. */
(() => {
'use strict';
const rad=Math.PI/180;
const bounded=(n,a,b)=>Number.isFinite(n)&&n>=a&&n<=b;
function frame(c,r){
 if(!c||c.case!=='R'||c.validated!==false||!r)throw Error('三维研究回放只接受 R 轨迹');
 for(const k of ['t','travel','height','u','roll','pitch','ballast','front','aftL','aftR','diff','minGap'])
   if(!Number.isFinite(r[k]))throw Error('缺少有限的轨迹字段 '+k);
 if(r.t<0||r.t>c.duration||Math.abs(r.t*120-Math.round(r.t*120))>1e-8)throw Error('回放时标错误');
 const mean=.5*(r.aftL+r.aftR),d=r.aftR-r.aftL;
 if(Math.abs(d-r.diff)>1e-9||Math.abs(d)>c.diffMax+1e-8||
   ![r.front,r.aftL,r.aftR].every(x=>bounded(x,c.wingMin-1e-8,c.wingMax+1e-8))||Math.abs(r.ballast)>c.stroke+1e-8)throw Error('执行器记录不一致');
 if(r.dry!==(r.minGap>0)||r.flight&&(!r.valid||!r.dry))throw Error('接触记录不一致');
 // The render DTO deliberately contains no command, solver, energy or invented heading.
 const s=Object.freeze({t:r.t,x:0,y:r.height,z:r.travel,u:r.u,phi:r.roll*rad,theta:r.pitch*rad,psi:0,
   ballast:r.ballast,incidence:r.front,aftIncidence:mean,diff:d});
 return Object.freeze({s,c:Object.freeze({...c}),sample:Object.freeze({...r})});
}
function eventAt(r,k){
 if(!r||!r.config||!['firstDry','first','recontact','over','tpeak'].includes(k))throw Error('未知事件');
 if(r.config.case!=='R'&&(k==='firstDry'||k==='recontact'))return null;
 const t=r.metrics[k];
 if(t==null)return null;
 if(!bounded(t,0,r.config.duration)||Math.abs(t*r.config.H-Math.round(t*r.config.H))>1e-7)throw Error('原生事件时钟不一致');
 // First public sample at or after the native event. It need not still satisfy the event.
 const i=Math.ceil(Math.round(t*r.config.H)*120/r.config.H);
 const s=r.samples[i];
 if(!s||Math.abs(s.t-i/120)>1e-10)throw Error('回放时标缺失');
 return Object.freeze({key:k,tNative:t,index:i,tDisplay:s.t,lag:s.t-t});
}
const exact=Object.freeze({rudder:0,target:.14,wave:.012,period:1.8,heading:35,mass:12,area:.065,cd0:.016,
 limit:3.4,ballastMass:1.6,kp:1.5,ki:.22,kd:.48,trim:0,shift:0});
function offer(p){
 if(!p||typeof p!=='object'||Array.isArray(p))return {ok:false,reason:'请先回到经典「航行实验」。驾驶挑战和对照试验没有可直接复算的实时舵量序列。'};
 const labels={rudder:'舵量',target:'高度',wave:'波幅',period:'波周期',heading:'来波角',mass:'质量',area:'翼面积',cd0:'阻力系数',limit:'差动限幅',ballastMass:'配重质量',kp:'Kp',ki:'Ki',kd:'Kd',trim:'手动差动',shift:'配重指令'};
 for(const k of Object.keys(p))if(!Object.hasOwn(exact,k)&&!['control','offset','throttle'].includes(k))return {ok:false,reason:'含有研究基线不识别的参数。'};
 const bad=Object.keys(exact).filter(k=>p[k]!==exact[k]).map(k=>labels[k]);
 if(!['pid','foil'].includes(p.control))bad.push('控制方式');
 if(!bounded(p.throttle,0,1)||Math.abs(p.throttle*100-Math.round(p.throttle*100))>1e-7)bad.push('油门');
 if(!bounded(p.offset,-.035,.035)||Math.abs(p.offset*1e4-Math.round(p.offset*1e4))>1e-7)bad.push('横移');
 if(bad.length)return {ok:false,reason:'无法等价映射，请核对'+bad.join('、')+'。仅支持 12 kg 默认艇、默认波况与增益、零舵量、双 PID 或仅后翼 PID。可单独改变油门和偏置。'};
 return {ok:true,config:Object.freeze({case:p.control==='pid'?'P':'F',H:120,C:120,Z:120,A:120,F:120,duration:20,offset:p.offset,throttle:p.throttle})};
}
globalThis.FoilBridge=Object.freeze({frame,eventAt,offer});
})();
