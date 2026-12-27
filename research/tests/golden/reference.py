#!/usr/bin/env python3
"""FoilLab v1 双工况独立复算，Python 3.8+，无依赖。

python reference.py > small.csv
python reference.py --full > full.csv
python reference.py --case foil --H 3840 --C 10 > single.csv

仅实现这两个固定零舵、零初始航向的实验。偏航恒为零，横移参与遇波计算。
每个执行器周期冻结更新前的横摇惯量。判据沿用步前翼力和步后姿态。
角度内部为弧度，执行器差动和均角为度。所有输出来自数学模型。
"""
import argparse
import csv
import math as m
import sys
from dataclasses import dataclass

G, MASS, MB, AREA = 9.81, 12.0, 1.6, 0.065
F = A = 120                      # 水面滤波、执行器更新率
CASES = {"foil": (0.001, 0.70), "pid": (0.008, 0.72)}  # 横向偏移 m、油门
RATES = (10, 20, 30, 40, 60, 120)
STEPS = (120, 240, 480, 960, 1920, 3840, 7680)
W = 2 * m.pi / 1.8
D = m.radians(35)
# 频率、波向、相对振幅；深水波数 k = w²/g
WAVES = [(w, w*w/G*m.sin(d), w*w/G*m.cos(d), f)
         for w, d, f in [(W, D, .78), (W*1.37, D+1.17, .22)]]
# 横坐标、纵坐标、参考面积份额
HULL = [(x, z) for z in (-.43, .43) for x in (-.16, .16)]
FOILS = [(x, .32, .30) for x in (-.195, .195)] + [(x, -.48, .20) for x in (-.25, .25)]


def clip(x, lo, hi):
    return max(lo, min(hi, x))


def ramp(x):
    a = clip(x, 0., 1.)
    return a*a*(3.-2.*a)


@dataclass
class Body:
    x: float = 0.               # 横向
    y: float = -.065            # 龙骨相对静水面高度
    z: float = 0.               # 前向
    u: float = 0.
    v: float = 0.
    w: float = 0.
    roll: float = 0.
    pitch: float = 0.
    p: float = 0.               # 横摇角速度
    q: float = 0.               # 纵摇角速度
    t: float = 0.

    def surface(self):
        return .012 * sum(f*m.sin(kx*self.x+kz*self.z+om*self.t)
                          for om, kx, kz, f in WAVES)


class Control:
    def __init__(self, dual):
        self.dual = dual
        self.ir = self.ib = self.filtered = 0.
        # 后翼差动角、配重横移、前翼角、后翼均角
        self.pos = [0., 0., 0., 0.]
        self.command = self.pos[:]

    def sample(self, b, period):
        e = b.roll
        pd = 1.5*e + .48*b.p
        before = pd + .22*self.ir
        if abs(before) < m.radians(3.4) or before*e < 0.:
            self.ir = clip(self.ir + period*e, -.24, .24)
        diff = clip(m.degrees(pd+.22*self.ir), -3.4, 3.4)
        rail = 0.
        if self.dual:
            base = .72*e + .06*b.p
            if abs(base+.32*self.ib) < .16 or (base+.32*self.ib)*e < 0.:
                self.ib = clip(self.ib+period*e, -.48, .48)
            rail = clip(-base-.32*self.ib, -.16, .16)
        # 与横摇控制同时采样、同时保持的高度和纵摇控制
        target = .14 + self.filtered - b.y
        support = clip(1.+(26.*target-6.8*b.w)/G, .28, 1.7)
        alpha = MASS*G*support/(max(1.,500.*b.u*b.u*AREA)*4.9*max(.8,m.cos(e)))
        alpha += .91*m.atan2(b.w,max(b.u,.6))-b.pitch
        trim = clip(1.65*b.pitch+.055*b.q, -.14, .14)
        self.command = [diff, rail, clip(m.degrees(alpha-.85*trim),-5.,12.),
                        clip(m.degrees(alpha+1.275*trim),-5.,12.)]

    def tick(self, b, refresh, rate):
        self.filtered += (b.surface()-self.filtered)*(1.-m.exp(-1./F/.45))
        if refresh:
            self.sample(b, 1./rate)
        for j, (tau, vmax) in enumerate([(.06,85.),(.14,.36),(.045,90.),(.045,90.)]):
            change = (self.command[j]-self.pos[j])*(1.-m.exp(-1./A/tau))
            self.pos[j] += clip(change,-vmax/A,vmax/A)


def advance(b, actuators, ix, offset, throttle, dt):
    """更新一次刚体。每个子步按当前姿态、速度重算外力，返回步前竖直翼力。"""
    diff, rail, front, rear = actuators
    sr, cr, sp, cp = m.sin(b.roll), m.cos(b.roll), m.sin(b.pitch), m.cos(b.pitch)
    wave = [(om, kx, kz, f, om*b.t+kx*b.x+kz*b.z, om+kx*b.v+kz*b.u)
            for om, kx, kz, f in WAVES]
    hydrostatic = buoyancy = mx = my = 0.
    for x, z in HULL:
        elev = slope = 0.
        for om, kx, kz, f, phase, encounter in wave:
            arg = phase+kx*x+kz*z
            elev += f*m.sin(arg)
            slope += f*encounter*m.cos(arg)
        immersion = .012*elev - b.y-z*sp+x*sr
        if immersion > 0.:
            rate = .012*slope - b.w-z*b.q+x*b.p
            static = MASS*G/.065/4*immersion
            force = max(0.,static+32*ramp(immersion/.025)*rate)
            hydrostatic += static
            buoyancy += force
            mx -= x*force
            my += z*force
    wet = clip(hydrostatic/(MASS*G),0.,1.5)
    dynamic = 500.*b.u*b.u
    lift = lateral = foil_drag = strut_drag = climb = 0.
    for x,z,fraction in FOILS:
        phases = [(om,f,phase+kx*x+kz*z) for om,kx,kz,f,phase,_ in wave]
        surface = .012 * sum(f*m.sin(arg) for om,f,arg in phases)
        h = surface-b.y-z*sp+x*sr+.33*cr*cp
        if h <= 0.:
            continue
        up = .012 * sum(f*om*m.cos(arg)*m.exp(-om*om/G*h) for om,f,arg in phases)
        flow = m.atan2(b.w+z*b.q-x*b.p-up,max(.6,b.u))
        wing = front if z>0. else rear+(diff/2 if x>0. else -diff/2)
        cl = clip(4.9*(m.radians(wing)+b.pitch-flow),-.85,.97)
        qs = dynamic*AREA*fraction
        active = ramp(h/.115)
        normal = qs*cl*active*m.cos(flow)
        lift += normal*cr
        lateral += normal*sr
        climb += normal*m.sin(flow)
        mx -= x*normal
        my += z*normal
        foil_drag += qs*(.016+.052*cl*cl)*active
        strut_drag += dynamic*.0021*fraction*min(.33,h)
    resistance = wet*(1.3*b.u+2.8*b.u*b.u)
    damping = -(5.+42.*b.u+26.*wet)*b.v
    thrust = 24.*throttle*max(0.,1.-b.u/8.)
    mx += G*(MB*rail+MASS*offset)*cr-.42*b.p
    mx -= .16*damping
    my += .41*(thrust-foil_drag)-.23*strut_drag-.11*resistance-1.3*b.q
    # 半隐式欧拉：先更新速度，再推进位姿
    b.u = max(0.,b.u+dt*(thrust-(resistance+foil_drag+strut_drag)-climb)/MASS)
    b.v += dt*(damping+lateral)/MASS
    b.w += dt*(lift+buoyancy-MASS*G)/(1.2*MASS)
    b.p += dt*mx/ix
    b.q += dt*my/(.148*MASS)
    b.roll += dt*b.p
    b.pitch += dt*b.q
    b.x += dt*b.v
    b.z += dt*b.u
    b.y += dt*b.w
    b.t += dt
    return lift


def simulate(case, H, C):
    if H % A or A % C:
        raise ValueError("要求 H 是 120 的倍数，C 整除 120")
    b, controller = Body(), Control(case=="pid")
    offset, throttle = CASES[case]
    count = tail = i = 0
    peak = square = speed = 0.
    start = crossed = None
    for k in range(20*A):
        # 使用更新前配重计算的惯量，在整个 1/A 秒内保持
        ix = MASS*.034 + MB*controller.pos[1]**2
        controller.tick(b,k%(A//C)==0,C)
        for _ in range(H//A):
            lift = advance(b,controller.pos,ix,offset,throttle,1./H)
            i += 1
            phi = abs(m.degrees(b.roll))
            if phi > peak:
                peak, peak_at = phi, i/H
            if phi>20. and crossed is None:
                crossed = i/H
            # 高度阈值为 min(0.06, 0.60*0.14)，原模型翼航判据
            flying = b.y-b.surface()>.06 and phi<20. and lift>.8*MASS*G
            count = count+1 if flying else 0
            if count==H and start is None:
                start = (i-H+1)/H
            if i>15*H:
                tail += int(flying)
                square += phi*phi
                speed += b.u
    return dict(case=case,H=H,C=C,F=F,A=A,peak_deg=peak,peak_s=peak_at,
                first_over20_s=crossed,takeoff_s=start,tail_count=tail,tail_steps=5*H,
                tail_fraction=tail/(5*H),tail_rms_deg=m.sqrt(square/(5*H)),
                tail_speed_mps=speed/(5*H))


def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--full",action="store_true",help="全部积分细化和两组控制时钟扫描")
    ap.add_argument("--case",choices=tuple(CASES))
    ap.add_argument("--H",type=int,choices=STEPS)
    ap.add_argument("--C",type=int,choices=RATES)
    args = ap.parse_args()
    if args.H or args.C:
        pairs = [(args.H or 3840,args.C or 120)]
    elif args.full:
        pairs = [(h,120) for h in STEPS] + [(h,c) for h in (3840,7680) for c in RATES if c!=120]
    else:
        pairs = [(120,120),(240,120),(3840,120),(3840,10)]
    writer = None
    for name in ([args.case] if args.case else CASES):
        for h,c in pairs:
            row = simulate(name,h,c)
            if writer is None:
                writer = csv.DictWriter(sys.stdout,list(row),lineterminator="\n")
                writer.writeheader()
            writer.writerow(row)


if __name__ == "__main__":
    main()
