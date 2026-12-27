/*
 * Straight-run benchmark for FoilLab. Self-contained implementation of the
 * two 12 kg audit cases only. See docs/基线.md before interpreting results.
 * No v1 source injection or network. This preserves historical approximations,
 * including the unbounded individual rear angles and staggered flight test.
 */
(function publishBenchmark() {
  'use strict';

  const R = Math.PI / 180, D = 180 / Math.PI;
  const G = 9.81, M = 12, BM = 1.6, WEIGHT = G * M, AREA = 0.065;
  const OBS = 120, LIMIT = 3.4 * R;
  const clip = (x, low, high) => Math.max(low, Math.min(x, high));
  const bound = (x, high) => clip(x, -high, high);
  const fade = value => {
    const u = clip(value, 0, 1);
    return u * u * (3 - 2 * u);
  };

  // Exact tick scheduling. The numerical model itself retains v1's t += dt
  // solely to match phase accumulation when comparing old trajectories.
  function configure(options) {
    if (!options || typeof options !== 'object' || Array.isArray(options))
      throw new TypeError('基线参数必须是对象');
    const fixed = {mass:M,load_id:'demo12',validated:false};
    for (const key of Object.keys(fixed)) {
      if (Object.prototype.hasOwnProperty.call(options,key) && options[key]!==fixed[key])
        throw new RangeError('基线不可改写 '+key);
    }
    const tag = options.case === undefined ? 'F' : options.case;
    if (tag !== 'F' && tag !== 'P') throw new RangeError('case 必须为 F 或 P');
    const {H = 960, C = 120, Z = C, A = 120, F = 120, duration = 20,
           throttle = tag === 'F' ? 0.70 : 0.72,
           offset = tag === 'F' ? 0.001 : 0.008} = options;
    if (!Number.isSafeInteger(H) || H <= 0 || H % OBS)
      throw new RangeError('H 必须是 120 Hz 的正整数倍');
    for (const [label, rate] of Object.entries({C, Z, A, F})) {
      if (!Number.isSafeInteger(rate) || rate <= 0 || H % rate)
        throw new RangeError(label + ' 必须为能整除 H 的正整数 Hz');
    }
    if (!Number.isInteger(duration) || duration < 1 || duration > 180 || H * duration > 4e6)
      throw new RangeError('duration 须为 1 至 180 的整数秒，每组最多 400 万步');
    if (!Number.isFinite(offset) || Math.abs(offset) > 0.035)
      throw new RangeError('offset 单位 m，范围 ±0.035');
    if (!Number.isFinite(throttle) || throttle < 0 || throttle > 1)
      throw new RangeError('throttle 须在 [0,1] 之间');
    return Object.freeze({case: tag, H, C, Z, A, F, duration, offset, throttle,...fixed});
  }

  // Two deterministic wave components. kx lateral, kz forward; positive roll
  // lowers the +x side. No yaw dynamics are needed at zero rudder and yaw.
  function mode(w, azimuth) {
    const k = w * w / G;
    return {w, k, kx: k * Math.sin(azimuth), kz: k * Math.cos(azimuth)};
  }
  const omega = 2 * Math.PI / 1.8;
  const sea1 = mode(omega, 35 * R);
  const sea2 = mode(1.37 * omega, 35 * R + 1.17);

  const planePhase = (wave, b) => wave.kx * b.x + wave.kz * b.z + wave.w * b.t;
  const elevation = (p1,p2) => 0.012 * (0.78 * Math.sin(p1) + 0.22 * Math.sin(p2));
  const surface = b => elevation(planePhase(sea1,b), planePhase(sea2,b));
  const dyn = u => 500 * u * u;

  // Actuator states in degrees, except rail position in metres.
  const servos = [
    ['diff', 0.060, 85],
    ['ballast', 0.14, 0.36],
    ['front', 0.045, 90],
    ['rear', 0.045, 90]
  ];
  function controller(c) {
    const pos = {diff: 0, ballast: 0, front: 0, rear: 0, ix: M * 0.034};
    const target = {...pos};
    const dt = 1 / c.A;
    const drives = servos.map(([name, tau, speed]) => ({
      name, gain: 1 - Math.exp(-dt/tau), maxChange: speed * dt
    }));
    const sampling = 1 / c.C, filterGain = 1 - Math.exp(-(1 / c.F) / 0.45);
    const count = {C:0, Z:0, A:0, F:0};
    let waveLevel = 0, rollInt = 0, massInt = 0;
    function sampleRoll(b) {
      const e = b.roll;
      const pd = 1.5*e + 0.48*b.p;
      const trial = pd + 0.22*rollInt;
      if (Math.abs(trial) < LIMIT || trial*e < 0)
        rollInt = bound(rollInt + sampling*e, 0.24);
      target.diff = bound(pd + 0.22*rollInt, LIMIT) / R;
      if (c.case === 'P') {
        const pdMass = 0.72*e + 0.06*b.p;
        const trialMass = pdMass + 0.32*massInt;
        if (Math.abs(trialMass) < 0.16 || trialMass*e < 0)
          massInt = bound(massInt + sampling*e, 0.48);
        target.ballast = bound(-(pdMass + 0.32*massInt), 0.16);
      }
    }
    function sampleLongitudinal(b) {
      const err = 0.14 + waveLevel - b.y;
      const support = clip(1 + (26*err - 6.8*b.w) / G, 0.28, 1.7);
      const qArea = Math.max(1, dyn(b.u) * AREA);
      const feed = WEIGHT*support / (qArea * 4.9 * Math.max(0.8, Math.cos(b.roll)));
      const alpha = feed - b.pitch + 0.91 * Math.atan2(b.w, Math.max(b.u, 0.6));
      const corr = bound(1.65*b.pitch + 0.055*b.q, 0.14);
      target.front = clip((alpha - 0.85*corr) / R, -5, 12);
      target.rear = clip((alpha + 1.275*corr) / R, -5, 12);
    }
    function tick(k, b) {
      if (k % (c.H/c.F) === 0) {
        waveLevel += filterGain * (surface(b) - waveLevel);
        count.F++;
      }
      if (k % (c.H/c.C) === 0) { sampleRoll(b); count.C++; }
      if (k % (c.H/c.Z) === 0) { sampleLongitudinal(b); count.Z++; }
      if (k % (c.H/c.A) === 0) {
        // v1 evaluates inertia before advancing the rail. Hold old inertia
        // throughout this actuator period; moment uses the new position.
        pos.ix = M*0.034 + BM*pos.ballast*pos.ballast;
        for (const d of drives) {
          const key = d.name;
          pos[key] += bound((target[key] - pos[key])*d.gain, d.maxChange);
        }
        count.A++;
      }
    }
    return {pos, count, tick};
  }

  const patches = [
    [-0.16,-0.43], [0.16,-0.43], [-0.16,0.43], [0.16,0.43]
  ];
  const elements = [
    [-0.195,0.32,0.30], [0.195,0.32,0.30],
    [-0.25,-0.48,0.20], [0.25,-0.48,0.20]
  ];
  // Pure force evaluation, used both by the integrator and aligned logger.
  function loads(b, a, c) {
    const sinPhi = Math.sin(b.roll), cosPhi = Math.cos(b.roll);
    const sinPitch = Math.sin(b.pitch), cosPitch = Math.cos(b.pitch);
    const p1 = planePhase(sea1,b), p2 = planePhase(sea2,b);
    const enc1 = sea1.w + sea1.kx*b.v + sea1.kz*b.u;
    const enc2 = sea2.w + sea2.kx*b.v + sea2.kz*b.u;
    let staticForce = 0, buoy = 0, rollMoment = 0, pitchMoment = 0;
    for (const [x,z] of patches) {
      const phase1 = p1 + sea1.kx*x + sea1.kz*z;
      const phase2 = p2 + sea2.kx*x + sea2.kz*z;
      const h = elevation(phase1,phase2) - b.y - z*sinPitch + x*sinPhi;
      if (h <= 0) continue;
      const surfaceRate = 0.012*(0.78*enc1*Math.cos(phase1) + 0.22*enc2*Math.cos(phase2));
      const dh = surfaceRate - b.w - z*b.q + x*b.p;
      const B0 = (WEIGHT / 0.065 / 4) * h;
      const B = Math.max(0, B0 + 32*fade(h/0.025)*dh);
      staticForce += B0;
      buoy += B;
      rollMoment -= x*B;
      pitchMoment += z*B;
    }
    let lift = 0, side = 0, foil = 0, strut = 0, climb = 0;
    const pressure = dyn(b.u), qS = pressure * AREA;
    for (const [x,z,share] of elements) {
      const phase1 = p1 + sea1.kx*x + sea1.kz*z;
      const phase2 = p2 + sea2.kx*x + sea2.kz*z;
      const h = elevation(phase1,phase2) - b.y - z*sinPitch + x*sinPhi + 0.33*cosPhi*cosPitch;
      if (h <= 0) continue;
      const particleRate = 0.012*(
        0.78*sea1.w*Math.cos(phase1)*Math.exp(-sea1.k*h) +
        0.22*sea2.w*Math.cos(phase2)*Math.exp(-sea2.k*h));
      const gamma = Math.atan2(b.w + z*b.q - x*b.p - particleRate, Math.max(b.u, 0.6));
      const incidence = z > 0 ? a.front : a.rear + Math.sign(x)*a.diff/2;
      const cl = clip((R*incidence + b.pitch - gamma)*4.9, -0.85, 0.97);
      const fraction = fade(h/0.115);
      const normal = qS * share * cl * fraction * Math.cos(gamma);
      lift += normal * cosPhi;
      side += normal * sinPhi;
      climb += normal * Math.sin(gamma);
      rollMoment -= x*normal;
      pitchMoment += z*normal;
      foil += qS * share * (0.016 + 0.052*cl*cl) * fraction;
      strut += pressure * 0.0021 * share * Math.min(h, 0.33);
    }
    const wet = clip(staticForce / WEIGHT, 0, 1.5);
    const hull = wet * (1.3*b.u + 2.8*b.u*b.u);
    const thrust = 24 * c.throttle * Math.max(0, 1 - b.u/8);
    const lateral = -(5 + 42*b.u + 26*wet)*b.v;
    rollMoment += G*(BM*a.ballast + M*c.offset)*cosPhi - 0.42*b.p;
    rollMoment -= 0.16*lateral;
    pitchMoment += 0.41*(thrust - foil) - 0.23*strut - 0.11*hull - 1.3*b.q;
    return {lift, buoy, thrust, drag:hull+foil+strut, climb, sway:lateral+side, rollMoment, pitchMoment};
  }

  function advance(b, a, force, dt) {
    b.u = Math.max(0, b.u + dt*((force.thrust - force.drag - force.climb)/M));
    b.v += dt*(force.sway/M);
    b.w += dt*((force.lift + force.buoy - WEIGHT)/(1.2*M));
    b.p += dt*force.rollMoment/a.ix;
    b.q += dt*force.pitchMoment/(M*0.148);
    b.roll += dt*b.p;
    b.pitch += dt*b.q;
    b.x += dt*b.v;
    b.z += dt*b.u;
    b.y += dt*b.w;
    b.t += dt;
  }

  function isFlying(rollDeg, clearance, verticalLift) {
    return clearance > 0.06 && Math.abs(rollDeg) < 20 && verticalLift / WEIGHT > 0.8;
  }
  function tracker(hz, duration) {
    const window = Math.min(duration, 5);
    const n = window * hz;
    let streak = 0, sumSquare = 0, sumU = 0, count = 0;
    let first = null, over = null, peak = -1, tpeak = null, top = 0, low = 0, sat = 0;
    let maxRear = -Infinity, minRear = Infinity;
    function update(j, b, a, h, lift) {
      const angle = Math.abs(b.roll)*D;
      if (angle > peak) { peak = angle; tpeak = j/hz; }
      if (angle > 20 && over === null) over = j/hz;
      const fly = isFlying(angle, h, lift);
      streak = fly ? streak+1 : 0;
      if (first === null && streak === hz) first = (j - hz + 1)/hz;
      if (j > (duration-window)*hz) {
        count += Number(fly);
        sumSquare += angle*angle;
        sumU += b.u;
      }
      const upper = a.rear + Math.abs(a.diff)/2, lower = a.rear - Math.abs(a.diff)/2;
      maxRear = Math.max(maxRear, upper);
      minRear = Math.min(minRear, lower);
      top += Number(upper > 12.0001);
      low += Number(lower < -0.0001);
      sat += Number(Math.abs(a.diff) >= 3.4-0.0001);
    }
    function result() {
      return {peak,tpeak,over,first,occupancy:count/n,rms:Math.sqrt(sumSquare/n),meanU:sumU/n,
        invalid:over!==null, flyEnd:count, nEnd:n, window,
        maxRear,minRear,above12_s:top/hz,below0_s:low/hz,diffSat_s:sat/hz};
    }
    return {update,result};
  }
  function sample(t,b,a,f,h) {
    const roll = b.roll * D;
    return {t,roll,height:h,u:b.u,rate:b.p*D,pitch:b.pitch*D,
      lift:f.lift,buoy:f.buoy,diff:a.diff,ballast:a.ballast,front:a.front,
      aftL:a.rear-a.diff/2,aftR:a.rear+a.diff/2,flight:isFlying(roll,h,f.lift),
      drag:f.drag,thrust:f.thrust,climb:f.climb,ix:a.ix,rear:a.rear};
  }

  // Optional onStep receives a compact native-step observation. liftStart is
  // from the force call before integration; samples[] always use end-state loads.
  function execute(config, onStep, replaySource) {
    const {H, duration} = config;
    const b = {x:0, y:-0.065, z:0, u:0, v:0, w:0, p:0, q:0, roll:0, pitch:0, t:0};
    const loop = controller(config);
    const a = loop.pos;
    const primary = tracker(H,duration), aligned = tracker(OBS,duration);
    const samples = [sample(0,b,a,loads(b,a,config),b.y-surface(b))];
    const stride = H/OBS;
    for (let k = 0; k < H*duration; k++) {
      if (!replaySource) loop.tick(k,b);
      else if (k % stride === 0) {
        // Each value at t_j refers to the applied actuator on (t_{j-1},t_j].
        const row = replaySource.samples[k/stride+1];
        for (const key of ['diff','ballast','front','rear','ix']) a[key] = row[key];
      }
      const f = loads(b,a,config);
      advance(b,a,f,1/H);
      const j = k+1, height = b.y - surface(b);
      if (!Number.isFinite(b.roll+b.pitch+b.u+b.w+height+f.lift))
        throw new RangeError('非有限状态，步号 '+j);
      primary.update(j,b,a,height,f.lift);
      if (onStep) onStep({t:j/H, roll:b.roll*D, height, u:b.u, pitch:b.pitch*D, rate:b.p*D,
        liftStart:f.lift, buoyStart:f.buoy, diff:a.diff, ballast:a.ballast, front:a.front, rear:a.rear});
      if (j % stride === 0) {
        const end = loads(b,a,config);
        aligned.update(j/stride,b,a,height,end.lift);
        samples.push(sample(j/H,b,a,end,height));
      }
    }
    return {config,samples,metrics:primary.result(),aligned:aligned.result(),
      counts:loop.count,mode:replaySource ? 'replay' : 'closed'};
  }
  function run(options = {}, onStep) {
    return execute(configure(options), onStep, null);
  }
  function replay(reference, H, duration=8) {
    if (!reference || reference.mode !== 'closed' || reference.config.A !== OBS ||
        duration > reference.config.duration || reference.samples.length < duration*OBS+1)
      throw new RangeError('回放要求 120 Hz 执行器的闭环参考，且参考覆盖整个时段');
    return execute(configure({...reference.config,H,duration}), null, reference);
  }

  // Compare identical flight phases on the shared output grid. Raw residuals
  // survive out-of-range events for diagnosis; acceptance is withheld.
  function distance(low, high) {
    if (low.samples.length !== high.samples.length) throw new RangeError('轨迹长度不相等');
    const values = {};
    for (const key of ['roll','height','u']) {
      let max = 0, sq = 0;
      for(let j=1; j<low.samples.length; j++) {
        const err = low.samples[j][key] - high.samples[j][key];
        max = Math.max(max, Math.abs(err));
        sq += err*err;
      }
      values[key] = {max,rms:Math.sqrt(sq/(low.samples.length-1))};
    }
    const a = low.metrics, b = high.metrics;
    const firstGap = a.first == null || b.first == null ? null : Math.abs(a.first-b.first);
    const sustained = m => m.first !== null && m.occupancy >= 0.9;
    const pass = !a.invalid && !b.invalid && sustained(a) === sustained(b) &&
      firstGap !== null && firstGap <= 0.02 && values.roll.max <= 0.2 && values.height.max <= 0.001;
    return {H:low.config.H,next:high.config.H,...values,firstGap,pass};
  }
  function refine(options={}, grid=[120,240,480,960,1920,3840,7680,15360]) {
    if (!Array.isArray(grid) || grid.length < 3 || grid.some((h,k) => k && h!==grid[k-1]*2))
      throw new RangeError('至少需要三个依次加倍的积分频率');
    const pairs=[], runs=[];
    let prev;
    for (const H of grid) {
      const result = run({...options,H});
      runs.push({config:result.config,metrics:result.metrics});
      if (prev) pairs.push(distance(prev,result));
      prev=result;
    }
    for (let k=0;k<pairs.length-1;k++) {
      const a=pairs[k], b=pairs[k+1];
      const valid=runs.slice(k,k+3).every(r=>!r.metrics.invalid);
      a.pRoll=valid && a.roll.rms>0 && b.roll.rms>0 ? Math.log2(a.roll.rms/b.roll.rms) : null;
    }
    return {runs,pairs,passedLastTwo:pairs.slice(-2).every(r=>r.pass)};
  }
  globalThis.Baseline = Object.freeze({run,replay,refine});
})();
