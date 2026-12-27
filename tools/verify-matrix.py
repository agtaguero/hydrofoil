#!/usr/bin/env python3
"""Read-only, standard-library RC2.2 audit. Run from the project root.

python3 tools/verify-matrix.py results/sensitivity
python3 tools/verify-matrix.py results/sensitivity --summary-only

The default checks every saved trace. --summary-only explicitly skips those checks.
Higher-rate trajectories omitted by the default generator cannot be reconstructed
from event edges or extrema. Comparisons against the nominal 480 Hz run are
recomputed independently on all common timestamps in full verification mode.
"""
import argparse
import collections
import csv
import itertools
import json
import math
from pathlib import Path
import sys

LEVELS = [480, 960, 1920]
MODES = ["fixed", "matched"]
PAIRS = [(0, 1), (1, 2), (0, 2)]
HZ, DURATION = 120, 40
N = HZ * DURATION + 1
SPEC = dict(xf=(-23.25, 0, 23.25), xr=(-33.5, 0, 33.5), xg=(-15, 0, 15),
            zg=(-30, 0, 30), slope=(4.41, 4.9, 5.39), cap=(.89, .97, 1.05),
            cd0=(.012, .016, .020), k=(.039, .052, .065), thrust0=(80, 160, 240),
            cutoff=(4, 5, 6))
CH = "u height minGap roll pitch frontForce aftForce buoy thrust ballast".split()
GRID = "roll pitch height u minGap rate pitchRate w travel lift buoy ballast".split()
EVENTS = "firstDry recontact first confirmed".split()
TRACE = ["t", *CH, "valid", "dry", "flight"]
DEFAULTS = dict(case="R", validated=False, load_id="nominal41.7", mass=41.7,
                rho=1000, g=9.81, speed=2.60, duration=40, scheme="rk4", C=10,
                Z=10, F=10, A=120, draft=.15, clearance=.10, frontArea=.051894,
                rearArea=.143648, halfTrack=.30, depth=.45, podAbove=.1,
                controlFrontArm=None, controlRearArm=None,
                ix=1.65, iy=6.2, added=.2, waterX=.425, waterY=.14,
                hullD=5, contactC=55, rollD=.95, pitchD=3, strut=.0016, fadeDepth=.16,
                rail=True, railMass=2.2, stroke=.15, vLimit=.6, aLimit=8,
                diffMax=3.4, wingMin=0, wingMax=12, tauWing=.060, slew=80, ramp=.18,
                bias=.35, allocation='moment', filterTau=.065, initRoll=0, mode='auto')
WHERE = 'input'


def require(ok, msg):
    if not ok:
        raise ValueError(msg)


def same(actual, expected, name, *, atol=1e-14, rtol=5e-13):
    if expected is None or isinstance(expected, bool):
        ok = actual is expected
    elif isinstance(expected, (float, int)):
        ok = type(actual) in (float, int) and math.isfinite(actual) and math.isclose(
            actual, expected, rel_tol=rtol, abs_tol=atol)
    else:
        ok = actual == expected
    if not ok:
        raise ValueError(f"{name}: {str(actual)[:160]} != {str(expected)[:160]}")


def fields(obj, expected, label, exact=False):
    if exact:
        require(obj.keys() == expected.keys(), f"{label} keys differ {obj.keys() ^ expected.keys()}")
    for k, v in expected.items():
        same(obj[k], v, label+'.'+k)


def unique(pairs):
    obj = dict(pairs)
    require(len(obj) == len(pairs), 'duplicate JSON key')
    return obj


def finite(text):
    v = float(text)
    require(math.isfinite(v), 'nonfinite number')
    return v


def load(path):
    with path.open(encoding='utf-8-sig') as f:
        return json.load(f, object_pairs_hook=unique, parse_float=finite, parse_constant=finite)


def csv_rows(path, count):
    with path.open(newline='', encoding='utf-8-sig') as f:
        reader = csv.reader(f, strict=True)
        header = next(reader)
        require(len(set(header)) == len(header), path.name+' duplicate columns')
        result = []
        for n, row in enumerate(reader, 2):
            require(len(header) == len(row), f'{path.name}:{n} ragged row')
            result.append(dict(zip(header, row)))
        same(len(result), count, path.name+' row count')
        return result


def check_row(row, expected, label):
    require(list(row) == list(expected), label+' column layout')
    for k, v in expected.items():
        cell = row[k]
        if v is None:
            v = ''
        elif type(v) is bool:
            v = str(v).lower()
        elif type(v) in (float, int):
            cell = finite(cell)
        same(cell, v, label+'.'+k, atol=1e-24)


def design_rows():
    nominal = {k: vs[1] for k, vs in SPEC.items()}
    yield 'N', 'nominal', nominal
    for key in SPEC:
        for end, idx in [('min', 0), ('max', 2)]:
            yield key+'_'+end, 'single', {**nominal, key: SPEC[key][idx]}
    for a, b in [('xf','xr'), ('xg','zg'), ('slope','cap'), ('cd0','k'),
                 ('thrust0','cutoff'), ('xr','cap')]:
        for i, (u, v) in enumerate(itertools.product((0, 2), repeat=2)):
            yield f'{a}_{b}_{i}', 'pair', {**nominal, a: SPEC[a][u], b: SPEC[b][v]}
    groups = [('xf',), ('xr',), ('xg',), ('cap',), ('cd0', 'k'), ('thrust0', 'cutoff')]
    for i in range(64):
        p = dict(nominal)
        for j, group in enumerate(groups):
            for key in group:
                p[key] = SPEC[key][2*((i >> j) & 1)]
        yield f'F{i:02d}', 'factorial', p


def check_run(r, p, mode, h):
    c, m, t, s = r['config'], r['metrics'], r['times'], r['stats']
    xg = p['xg']/1000
    expected = dict(DEFAULTS, H=h, matched=mode=='matched', cgX=xg,
                    frontArm=.60+p['xf']/1000-xg, rearArm=.45-p['xr']/1000+xg,
                    cg=.15+p['zg']/1000, railH=.045-p['zg']/1000,
                    initPitch=math.degrees(-xg*.15/.425**2))
    expected.update({k: p[k] for k in list(SPEC)[4:]})
    fields(c, expected, 'configuration', True)
    same(r['mode'], mode, 'strategy')
    same(r['counts'], dict(C=400, Z=400, F=400, A=4800), 'counts')
    # This frozen matrix is entirely within the small-angle domain. Refuse to
    # evaluate invalid end states as measurements or as genuine terminal means.
    fields(m, dict(invalid=False, over=None, limitCause=None), 'domain')
    require(m['peak'] <= 20 and m['maxPitch'] <= 12, 'domain limits')
    for k in ('capFraction','netLimitFraction','occupancy','wetFraction'):
        require(0 <= m[k] <= 1, k+' outside [0,1]')
    # Reconstruct half-open constant-state intervals from every native edge.
    n = h*DURATION
    spans = {'dry':[], 'flight':[]}
    since = dict.fromkeys(spans)
    last = 0
    for e in r['edges']:
        key, direction, j = e['kind'][:-1], e['kind'][-1], e['step']
        require(key in spans and direction in '+-' and type(j) is int and 1 <= j <= n and j >= last, 'bad edge')
        last = j
        same(e['t'], j/h, 'transition time')
        same(e['previous'], (j-1)/h, 'previous time')
        if key == 'dry':
            same(e['minGap']>0, direction=='+', 'dry edge')
            same(e['previousGap']>0, direction=='-', 'previous dry edge')
        if direction == '+':
            require(since[key] is None, 'repeated entry')
            since[key] = j
        else:
            require(since[key] is not None and j > since[key], 'unpaired exit')
            spans[key].append((since[key],j))
            since[key] = None
    for key, start in since.items():
        if start is not None:
            spans[key].append((start,n+1))
    dry, flight = spans.values()
    require(all(any(l <= x < y <= u for l,u in dry) for x,y in flight), 'flight outside dry interval')
    dry_n = sum(y-x for x,y in dry)
    flight_n = sum(y-x for x,y in flight)
    first = next((x for x,y in flight if y-x >= h),None)
    times = dict(firstDry=dry[0][0]/h if dry else None,
                 recontact=dry[0][1]/h if dry and dry[0][1]<=n else None,
                 first=first/h if first else None, confirmed=(first+h-1)/h if first else None)
    fields(t, times, 'times', True)
    fields(m, {k: times[k] for k in EVENTS[:3]}, 'metrics')
    fields(s, dict(drySteps=dry_n, flightSteps=flight_n, drySeconds=dry_n/h, entries=len(dry)), 'stats')
    same(s['peakMinGap']>0,bool(dry),'gap sign')
    def occupancy(segments):
        return sum(max(0,y-max(x,n-5*h+1)) for x,y in segments)/(5*h)
    for key in ('peakMinGap','peakHeight'):
        require(type(s[key]) in (int,float) and math.isfinite(s[key]),'missing '+key)
    for key in ('tail','metrics','trim'):
        for name,val in r[key].items():
            if val is None:
                require((key=='trim' and name in {'minMoment','maxMoment'} and not r['trim']['supportOK'])
                       or (key=='metrics' and name in {'first','firstDry','recontact','over','limitCause'}),
                       'unexpected null in '+key+'.'+name)
    same(m['occupancy'],occupancy(flight),'tail flight')
    same(m['wetFraction'],1-occupancy(dry),'tail wet')
    label = ('持续翼航' if occupancy(flight)>=.9 else '末窗未稳定') if first else (
        '未离水' if not dry else '离水未翼航' if not times['recontact'] else '离水后回触')
    same(r['type'],label,'classification')
    tr = r['trim']
    same(tr['ok'], tr['frontOK'] and tr['rearOK'] and tr['thrustOK'], 'trim feasible')
    same(tr['status'],'feasible' if tr['ok'] else 'insufficient-thrust' if tr['liftRootCount'] else 'lift-distribution','trim status')
    same(tr['minMoment'] is not None,tr['supportOK'],'trim moment availability')
    return spans


def check_summary(row, d):
    r = d['runs'][0]
    m, t, s, c, tail = (r[k] for k in ('metrics','trim','stats','config','tail'))
    out = dict(id=d['id'],group=d['group'],mode=d['mode'],**d['p'],
               frontArm_m=c['frontArm'],rearArm_m=c['rearArm'],initPitch_deg=c['initPitch'],
               trim=t['ok'],status=t['status'],frontMargin_N=t['frontMargin'],rearMargin_N=t['rearMargin'],
               requiredThrust_N=t['thrust'],thrustMargin_N=t['thrustMargin'],extraMomentMin_Nm=t['minMoment'],
               type=r['type'],invalid=m['invalid'],**r['times'],occupancy=m['occupancy'],
               dry_s=s['drySeconds'],dryEntries=s['entries'],peakGap_mm=s['peakMinGap']*1000,
               peakHeight_mm=s['peakHeight']*1000,tailHeight_mm=m['meanHeight']*1000,
               tailSpeed_mps=m['meanU'],tailBuoy_N=tail['buoy'],tailFront_N=tail['frontForce'],
               tailAft_N=tail['aftForce'],tailThrust_N=tail['thrust'],tailPitch_deg=tail['pitch'],
               tailRollRms_deg=m['rms'],rollPeak_deg=m['peak'],pitchPeak_deg=m['maxPitch'],
               propWork_J=m['propWork'],workErrorMax_J=m['maxWorkError'],netLimited=m['netLimitFraction'],
               capFraction=m['capFraction'],**{'pass':d['pass']})
    require(list(d['differences'])==CH,'nominal comparison channels')
    for k in CH:
        check_stat(d['differences'][k])
        out[k+'_maxVsNominal'] = d['differences'][k]['max']
    check_row(row,out,'runs.csv')


def check_stat(v):
    require(0<=v['rms']<=v['max']+1e-15 and 0<=v['when']<=DURATION,'invalid peak/RMS')
    same(v['when'],round(v['when']*HZ)/HZ,'peak epoch')


def check_grid(row, d, i):
    a,b = [d['runs'][j] for j in PAIRS[i]]
    g = d['checks'][i]
    same((g['H'],g['next']),(a['config']['H'],b['config']['H']),'grid pair')
    ok = a['type']==b['type'] and not a['metrics']['invalid'] and not b['metrics']['invalid']
    diff = abs(a['metrics']['occupancy']-b['metrics']['occupancy'])
    same(g['occupancyDiff'],diff,'tail difference')
    ok &= diff<=.01
    out = dict(id=d['id'],mode=d['mode'],H=g['H'],next=g['next'],
               **{'pass':g['pass']},flags=' / '.join(g['flags']),occupancyDiff=diff)
    for k in EVENTS:
        x,y=a['times'][k],b['times'][k]
        require((x is None)==(y is None),'one-sided event missing')
        signed = None if x is None else y-x
        gap = None if signed is None else abs(signed)
        same(g['signed'][k],signed,'signed '+k)
        same(g['gaps'][k],gap,'gap '+k)
        out[k+'_ms']=None if gap is None else 1000*gap
        ok &= gap is None or gap <= .02
    same([e['kind'] for e in a['edges']],[e['kind'] for e in b['edges']],'edge order')
    delta = max((abs(x['t']-y['t']) for x,y in zip(a['edges'],b['edges'])),default=None)
    same(g['edgeGap'],delta,'max edge gap')
    out['transitions_ms']=None if delta is None else 1000*delta
    ok &= delta is None or delta<=.02
    limits={'roll':.2,'pitch':.2,'height':.001,'u':.005,'minGap':.001}
    require(list(g['fields'])==GRID,'grid comparison channels')
    for k in GRID:
        v=g['fields'][k]
        check_stat(v)
        for suffix, name in [('max','max'),('rms','rms'),('at','when')]:
            out[k+'_'+suffix]=v[name]
        if k in limits:
            ok &= v['max']<=limits[k]
    same(g['pass'],ok,'grid gate')
    same(not g['flags'],ok,'gate flags')
    check_row(row,out,'grid.csv')


def trace(path, run, spans):
    h=run['config']['H']
    states=dict.fromkeys(('dry','flight'))
    for kind in states:
        v=bytearray(N)
        for start,end in spans[kind]:
            j=-(-start//(h//HZ))
            stop=-(-end//(h//HZ))
            v[j:stop]=bytes([1])*(stop-j)
        states[kind]=v
    data=[[] for _ in CH]
    lift_min=.8*41.7*9.81
    with path.open(encoding='utf-8-sig',newline='') as f:
        reader=csv.reader(f,strict=True)
        require(next(reader)==TRACE,'trace header')
        n=0
        for j,row in enumerate(reader):
            if j>=N or len(row)!=len(TRACE):
                raise ValueError(f'unexpected record shape at {j}')
            vals=list(map(float,row[:11]))
            if not all(map(math.isfinite,vals)):
                raise ValueError(f'nonfinite record at {j}')
            t,u,z,gap,roll,pitch,front,aft,buoy,thrust,ballast=vals
            if t!=j/HZ or abs(roll)>20 or abs(pitch)>12 or row[11]!='true':
                raise ValueError(f'bad timestamp or invalid state at {j}')
            if abs(gap-(z-math.radians(.425*abs(pitch)+.14*abs(roll))))>3e-15:
                raise ValueError(f'gap reconstruction at {j}')
            dry=gap>0
            flight=dry and z>.06 and front+aft>lift_min and abs(roll)<20
            if (dry!=states['dry'][j] or flight!=states['flight'][j]
                    or row[12]!=('true' if dry else 'false')
                    or row[13]!=('true' if flight else 'false')):
                raise ValueError(f'event predicates or native records at {j}')
            if (dry and buoy!=0) or buoy<0 or thrust<0 or abs(ballast)>.150000000001:
                raise ValueError(f'load or rail bound at {j}')
            for dest,v in zip(data,vals[1:]):
                dest.append(v)
            n+=1
    same(n,N,'records')
    pitch0=run['config']['initPitch']
    initial=[0,-.15,-.15-.425*math.radians(abs(pitch0)),0,pitch0,0,0,41.7*9.81,0,0]
    for name,v,x in zip(CH,data,initial):
        same(v[0],x,'initial '+name)
    require(max(data[1])<=run['stats']['peakHeight']+1e-14 and max(data[2])<=run['stats']['peakMinGap']+1e-14,'peak below a saved sample')
    return dict(zip(CH,data))


def compare(a,b,stats,keys):
    for k in keys:
        diff=[abs(x-y) for x,y in zip(a[k],b[k])]
        peak=max(diff)
        same(stats[k]['max'],peak,k+' max',atol=1e-24)
        same(stats[k]['when'],diff.index(peak)/HZ,k+' peak timestamp')
        rms=math.sqrt(math.fsum(v*v for v in diff)/N)
        same(stats[k]['rms'],rms,k+' RMS',atol=1e-24,rtol=3e-12)


def audit(folder,summary_only):
    global WHERE
    design=load(folder/'design.json')
    runs=csv_rows(folder/'runs.csv',218)
    grid=csv_rows(folder/'grid.csv',654)
    details=load(folder/'details.json')
    defs=list(design_rows())
    fields(design,dict(validated=False,levels=LEVELS,commonHz=HZ,traceKeys=TRACE,modes=MODES,scenarioCount=218),'metadata')
    same(len(design['values']),len(SPEC),'factor count')
    for (k,limits),v in zip(SPEC.items(),design['values']):
        same(k,v['key'],'factor')
        same(limits,(v['min'],v['value'],v['max']),k+' limits')
        require(v['name'] and v['source'] and v['unit'],'missing metadata')
        units={'slope':'rad⁻¹','thrust0':'N','cutoff':'m/s','cap':'无量纲','cd0':'无量纲','k':'无量纲'}
        same(v['unit'],units.get(k,'mm'),k+' units')
    same(len(design['design']),109,'design count')
    same(len(details),218,'scenario count')
    for ref,(id_,group,p) in zip(design['design'],defs):
        fields(ref,dict(id=id_,group=group,p=p),'design',True)
    report=dict(summaryOnly=summary_only,designs=len(defs),cases=len(details),runs=654,gridPairs=len(grid),
                traceFiles=0,traceRows=0,nominalStatistics=0,gridStatisticsFromTraces=0,
                physicalValidation=False)
    saved=[]
    if not summary_only:
        td=folder/'traces'
        require(td.is_dir(),'missing traces directory. To skip traces explicitly set --summary-only')
        full=load(folder/'environment.json')['full']
        require(type(full) is bool,'invalid trace layout declaration')
        saved=LEVELS if full else LEVELS[:1]
        names={f'{i}_{m}_{h}.csv' for i,_,_ in defs for m in MODES for h in saved}
        seen={p.name for p in td.iterdir()}
        require(names==seen,'trace set differs: '+str(sorted(names^seen)[:3]))
    base=None
    counts=collections.Counter()
    for n,((id_,group,p),mode) in enumerate(itertools.product(defs,MODES)):
        WHERE=id_+'/'+mode
        d=details[n]
        fields(d,dict(id=id_,group=group,p=p,mode=mode),'details')
        same(len(d['runs']),3,'levels')
        same(len(d['checks']),3,'pairs')
        spans=[]
        for r,h in zip(d['runs'],LEVELS):
            WHERE=f'{id_}/{mode}/{h}'
            spans.append(check_run(r,p,mode,h))
            same(r['trim'],details[n-(n%2)]['runs'][0]['trim'],'same trim across modes and grids')
        WHERE=id_+'/'+mode
        for i in range(3):
            check_grid(grid[3*n+i],d,i)
        same(d['pass'],all(g['pass'] for g in d['checks']),'gate summary')
        check_summary(runs[n],d)
        counts[d['runs'][0]['type']]+=1
        tables=[]
        for i,h in enumerate(saved):
            WHERE=f'{id_}_{mode}_{h}.csv'
            tables.append(trace(td/WHERE,d['runs'][i],spans[i]))
            report['traceFiles']+=1
            report['traceRows']+=N
        if tables:
            if base is None:
                base=tables[0]
            WHERE=id_+'/'+mode+' vs nominal'
            compare(base,tables[0],d['differences'],CH)
            report['nominalStatistics']+=3*len(CH)
        if len(tables)==3:
            keys=sorted(set(CH)&set(GRID))
            for i,(a,b) in enumerate(PAIRS):
                WHERE=id_+'/'+mode+f' grid {LEVELS[a]}->{LEVELS[b]}'
                compare(tables[a],tables[b],d['checks'][i]['fields'],keys)
                report['gridStatisticsFromTraces']+=3*len(keys)
    report['classes']=counts
    report['gridGatePass']=sum(g['pass'] for d in details for g in d['checks'])
    report['pass']=True
    return report


if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('folder',type=Path,nargs='?',default=Path('results/sensitivity'))
    parser.add_argument('--summary-only',action='store_true',help='explicitly skip trace verification, even if files exist')
    options=parser.parse_args()
    try:
        result=audit(options.folder,options.summary_only)
    except (ValueError, KeyError, TypeError, AttributeError, OSError, csv.Error, ArithmeticError, StopIteration, IndexError) as exc:
        print(json.dumps({'pass':False,'where':WHERE,'error':str(exc) or type(exc).__name__},ensure_ascii=False))
        sys.exit(1)
    print(json.dumps(result,ensure_ascii=False))
