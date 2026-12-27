/*
 * FoilLab • 静水纵向配平。SI。坐标 x 向前，z 向上，抬艏为正。
 * 输入为两对水平翼的总平面面积。只作必要条件及假设敏感性检查。
 * 不依赖站点或第三方包。在普通浏览器或 Node 中使用 globalThis.Trim。
 */
(() => {
  'use strict';
  const defaults = Object.freeze({
    mass:41.7, g:9.81, rho:1000, u:2.6,
    frontArea:2*.279*.093, rearArea:2*.536*.134,
    frontArm:.60, rearArm:.45, moment:0, buoy:0, buoyX:0,
    cap:.97, floor:0, cd0:.016, k:.052, extraDrag:0,
    eta:null, thrustLimit:null
  });
  const eps = 128*Number.EPSILON;
  const own=(o,k)=>Object.prototype.hasOwnProperty.call(o,k);
  function object(input,label) {
    if(!input || typeof input!=='object' || Array.isArray(input))
      throw new TypeError(label+' 需要对象');
  }
  function numeric(o,label='') {
    for(const [k,v] of Object.entries(o))
      if(!Number.isFinite(v)) throw new RangeError(label+k+' 需要有限数值');
  }
  function validate(options) {
    object(options,'参数');
    for(const k of Object.keys(options))
      if(!own(defaults,k)) throw new TypeError('未知参数 '+k);
    const p=Object.freeze({...defaults,...options});
    const {eta,thrustLimit,...finite}=p;
    numeric(finite);
    for(const key of ['mass','g','rho','u','frontArea','rearArea','frontArm','rearArm','cap'])
      if(!(p[key]>0))throw new RangeError(key+' 必须大于 0');
    if(p.floor>0 || p.buoy<0 || p.buoy>p.mass*p.g ||
       p.k<0 || p.cd0<0 || p.extraDrag<0)
      throw new RangeError('须满足 floor ≤ 0、0 ≤ buoy ≤ mg、k 与 cd0 和 extraDrag 非负');
    if(eta!==null&&(!Number.isFinite(eta)||eta<=0||eta>1))
      throw new RangeError('eta 需在 (0,1] 内或为 null');
    if(thrustLimit!==null&&(!Number.isFinite(thrustLimit)||thrustLimit<0))
      throw new RangeError('thrustLimit 必须非负或为 null');
    return p;
  }
  function common(options) {
    const p=validate(options), weight=p.mass*p.g, q=.5*p.rho*p.u*p.u;
    const f=q*p.frontArea,r=q*p.rearArea,R=weight-p.buoy;
    const area=p.frontArea+p.rearArea, d=p.frontArm+p.rearArm;
    const frontMin=f*p.floor,rearMin=r*p.floor,frontMax=f*p.cap,rearMax=r*p.cap;
    const M0=p.rearArm*R-p.buoy*p.buoyX;
    numeric({weight,q,f,r,area,d,frontMin,rearMin,frontMax,rearMax,M0,total:f+r});
    if(Math.min(weight,q,f,r,frontMax,rearMax)<=0)
      throw new RangeError('数值下溢，请检查单位');
    const forceTol=eps*Math.max(weight,frontMax,rearMax,Math.abs(frontMin),Math.abs(rearMin));
    const lower=Math.max(frontMin,R-rearMax),upper=Math.min(frontMax,R-rearMin);
    const totalOK=lower<=upper+forceTol;
    // Allow a touching interval to collapse to one point under roundoff.
    const lo=lower>upper && totalOK ? .5*(lower+upper):lower;
    const hi=lower>upper && totalOK ? lo:upper;
    const minMoment=totalOK ? M0-d*hi : null;
    const maxMoment=totalOK ? M0-d*lo : null;
    const exposed={
      config:p,area,frontArea:p.frontArea,rearArea:p.rearArea,weight,q,
      neededLift:R,frontMin,frontMax,rearMin,rearMax,
      minLift:frontMin+rearMin,maxLift:frontMax+rearMax,
      totalOK,minMoment,maxMoment
    };
    numeric(Object.fromEntries(Object.entries(exposed).filter(([,v])=>typeof v==='number')));
    return {p,f,r,d,R,M0,lo,hi,forceTol,exposed};
  }

  function minimumSpeed(lift,area,p) {
    if(lift===0)return 0;
    const limit=lift>0?p.cap:p.floor;
    return limit===0 ? null:Math.sqrt(2*lift/(p.rho*area*limit));
  }
  // Lift demands are never clipped. Infeasibility is observable in ok and warnings.
  function evaluate(m,Lf,arms=null) {
    const {p,f,r,d,R,M0,forceTol,exposed}=m;
    const Lr=R-Lf, frontCL=Lf/f,rearCL=Lr/r;
    const frontDrag=f*(p.cd0+p.k*frontCL**2),rearDrag=r*(p.cd0+p.k*rearCL**2);
    const foilDrag=frontDrag+rearDrag, drag=foilDrag+p.extraDrag;
    const thrust=drag,power=p.u*thrust;
    const shaftPower=p.eta===null?null:power/p.eta;
    const thrustOK=p.thrustLimit===null?null:thrust<=p.thrustLimit*(1+eps);
    const armMoment=arms ? (arms.frontZ-arms.thrustZ)*frontDrag+
      (arms.rearZ-arms.thrustZ)*rearDrag+(arms.extraZ-arms.thrustZ)*p.extraDrag:0;
    const netMoment=p.moment+armMoment;
    const momentResidual=p.frontArm*Lf-p.rearArm*Lr+p.buoy*p.buoyX+netMoment;
    const forceResidual=Lf+Lr+p.buoy-exposed.weight;
    const frontOK=Lf<=exposed.frontMax+forceTol&&Lf>=exposed.frontMin-forceTol;
    const rearOK=Lr<=exposed.rearMax+forceTol&&Lr>=exposed.rearMin-forceTol;
    const eqTol=eps*Math.max(Math.abs(M0),Math.abs(p.moment),Math.abs(armMoment),
      d*(Math.abs(Lf)+Math.abs(Lr)),exposed.weight*d,Math.abs(p.buoy*p.buoyX));
    const closuresOK=Math.abs(forceResidual)<=forceTol&&Math.abs(momentResidual)<=eqTol;
    const ok=exposed.totalOK&&frontOK&&rearOK&&closuresOK;
    const uF=minimumSpeed(Lf,p.frontArea,p),uR=minimumSpeed(Lr,p.rearArea,p);
    // For coupled arms the required moment itself depends on u.
    const minSpeed=arms||uF===null||uR===null ? null:Math.max(uF,uR);
    const warnings=[];
    if(!exposed.totalOK)warnings.push('总翼力区间不含所需升力');
    if(!frontOK)warnings.push('前翼所需 CL 超出设定范围');
    if(!rearOK)warnings.push('后翼所需 CL 超出设定范围');
    if(!closuresOK)warnings.push('力或力矩残差超出舍入容差');
    if(!ok)warnings.push('配平条件未满足，阻力与功率仅为假设极线外推');
    if(thrustOK===false)warnings.push('给定可用推力不足');
    // Same polar, fixed total lift. Both bounds omit non-foil resistance.
    const polarLower=2*Math.sqrt(p.k*p.cd0)*Math.abs(R);
    const areaLower=(f+r)*p.cd0+p.k*R*(R/(f+r));
    const result={...exposed,frontLift:Lf,rearLift:Lr,frontCL,rearCL,
      frontOK,rearOK,ok,minSpeed,frontDrag,rearDrag,foilDrag,drag,thrust,
      power,shaftPower,thrustOK,forceResidual,momentResidual,armMoment,netMoment,
      polarLower,areaLower,warnings};
    numeric(Object.fromEntries(Object.entries(result).filter(([,v])=>typeof v==='number')));
    return result;
  }
  function solve(options={}) {
    const m=common(options);
    return evaluate(m,(m.M0-m.p.moment)/m.d);
  }

  /*
   * Incl. thrust/drag heights. Solve on the closed admissible interval in
   * t=(Lf-lo)/(hi-lo), not by fragile iteration started at one trim guess.
   * moment is now the external moment EXCLUDING the propulsor and drag.
   * Returned minMoment/maxMoment constrain this independent external moment.
   */
  function solveArms(options={},arms={}) {
    const m=common(options),{p,f,r,d,R,lo,hi,M0,exposed}=m;
    object(arms,'垂向臂');
    const keys=['thrustZ','frontZ','rearZ','extraZ'];
    if(Object.keys(arms).some(k=>!keys.includes(k)))throw new TypeError('未知垂向臂');
    const z=Object.freeze({...arms});
    numeric(z);
    for(const key of keys)if(!own(z,key))throw new TypeError('需明确指定 '+key);
    const result={config:p,arms:z,totalOK:exposed.totalOK,roots:[],minMoment:null,maxMoment:null,
      frontRange:exposed.totalOK?[lo,hi]:null,status:'no-total-lift'};
    if(!exposed.totalOK)return result;
    const af=z.frontZ-z.thrustZ, ar=z.rearZ-z.thrustZ, span=hi-lo;
    const A=span*span*p.k*(af/f+ar/r);
    const B=span*(d+2*p.k*(af*(lo/f)-ar*((R-lo)/r)));
    const C0=d*lo-M0+af*f*(p.cd0+p.k*(lo/f)**2)+
      ar*r*(p.cd0+p.k*((R-lo)/r)**2)+(z.extraZ-z.thrustZ)*p.extraDrag;
    const C=C0+p.moment;
    numeric({A,B,C0,C});
    // Range of external moment is the negative of the internal quadratic.
    const bounds=[-C0,-(A+B+C0)];
    if(A!==0){
      const t=-B/(2*A);
      if(t>0&&t<1)bounds.push(-((A*t+B)*t+C0));
    }
    result.minMoment=Math.min(...bounds);
    result.maxMoment=Math.max(...bounds);
    const candidates=[];
    const scale=Math.max(Math.abs(A),Math.abs(B),Math.abs(C));
    const tiny=eps*Math.max(scale,Math.abs(M0),Math.abs(p.moment),d*exposed.weight);
    if(span===0)candidates.push(0);
    else if(Math.abs(A)+Math.abs(B)<=tiny){
      if(Math.abs(C)<=tiny)return {...result,status:'indeterminate'};
    } else if(Math.abs(A)<=eps*Math.abs(B)){
      candidates.push(-C/B);
    } else {
      const a=A/scale,b=B/scale,c=C/scale;
      const disc=b*b-4*a*c;
      const tol=eps*(b*b+Math.abs(4*a*c));
      if(disc>=-tol){
        const h=-.5*(b+(b>=0?1:-1)*Math.sqrt(Math.max(0,disc)));
        if(h===0)candidates.push(-b/(2*a));
        else candidates.push(h/a,c/h);
      }
    }
    for(const t of candidates.sort((x,y)=>x-y)){
      if(!Number.isFinite(t)||t< -eps||t>1+eps)continue;
      const Lf=lo+span*Math.max(0,Math.min(1,t));
      const root=evaluate(m,Lf,z);
      if(!root.ok||result.roots.some(v=>Math.abs(v.frontLift-Lf)<=m.forceTol))continue;
      root.minMoment=result.minMoment;
      root.maxMoment=result.maxMoment;
      result.roots.push(root);
    }
    result.status=['no-root','unique','multiple'][result.roots.length];
    return result;
  }

  // Finite Cartesian sensitivity grid, no statistical interpretation or extrapolation.
  function scan(options={},axes={}) {
    validate(options);
    object(axes,'扫描轴');
    let cases=[{...options}];
    for(const [key,values] of Object.entries(axes)){
      if(!own(defaults,key)||!Array.isArray(values)||!values.length)
        throw new TypeError('参数轴必须为已知变量的非空数组');
      if(cases.length*values.length>20000)throw new RangeError('扫描最多 20000 种组合');
      cases=cases.flatMap(c=>values.map(v=>({...c,[key]:v})));
    }
    return cases.map(solve);
  }
  globalThis.Trim=Object.freeze({defaults,solve,solveArms,scan});
})();
