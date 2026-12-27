import pathlib, tempfile, json, csv, subprocess, shutil, sys
P=pathlib.Path
src=P('results/sensitivity').resolve()
def launch(tb,should_pass,summary=False):
    r=subprocess.run([sys.executable,'tools/verify-matrix.py',str(tb)] + (['--summary-only'] if summary else []),capture_output=True,text=True)
    j=json.loads(r.stdout)
    assert r.returncode==int(not should_pass) and j['pass']==should_pass, (r.stdout,r.stderr)
    print('OK',should_pass,j.get('where',''),j.get('error','')[:144])
with tempfile.TemporaryDirectory() as s:
    t=P(s)
    for f in ('runs.csv','grid.csv','details.json','design.json','environment.json'):
        shutil.copyfile(src/f,t/f)
    launch(t,True,True)
    launch(t,False)
    (t/'traces').mkdir()
    names=list((src/'traces').glob('*.csv'))
    first='N_fixed_480.csv'
    for f in names:
        if f.name!=first:shutil.copyfile(f,t/'traces'/f.name)
    launch(t,False)
    for col,v in [('flight','true'),('dry','true'),('valid','false'),('u','NaN'),('t','9'),('u','0.1'),('height','0.025')]:
        rows=list(csv.reader(open(src/'traces'/first)))
        rows[4][rows[0].index(col)]=v
        with (t/'traces'/first).open('w') as f:csv.writer(f).writerows(rows)
        launch(t,False)
    for name,col,v in [('runs.csv','extraMomentMin_Nm',''),('runs.csv','capFraction','0'),('grid.csv','firstDry_ms','0'),('grid.csv','flags','err')]:
        rows=list(csv.reader(open(src/name)))
        rows[1][rows[0].index(col)]=v
        with (t/name).open('w') as f:csv.writer(f).writerows(rows)
        launch(t,False,True)
        shutil.copyfile(src/name,t/name)
    v=json.load(open(t/'details.json'))
    v[0]['runs'][0]['config']['speed']=2.61
    (t/'details.json').write_text(json.dumps(v))
    launch(t,False,True)
    shutil.copyfile(src/'details.json',t/'details.json')
    v=json.load(open(t/'design.json'))
    v['design'][1]['p']['xf']=0
    (t/'design.json').write_text(json.dumps(v))
    launch(t,False,True)
