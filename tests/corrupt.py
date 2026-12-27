"""Run checker against deliberately damaged private temporary copies, without writing to reference data."""
from pathlib import Path
from tempfile import TemporaryDirectory
import shutil, csv, subprocess, sys, json
root = Path(__file__).resolve().parent.parent
tmp = TemporaryDirectory(prefix='foillab-negative-')
dst = Path(tmp.name)/'checks'
shutil.copytree(root/'results/R',dst)
def change(file,edits):
    name=dst/file
    with name.open() as f:
        rows=list(csv.reader(f))
    for row,col,v in edits:
        old=rows[row][rows[0].index(col)]
        assert old!=v
        rows[row][rows[0].index(col)] = v
    with name.open('w') as f:
        csv.writer(f).writerows(rows)
change('runs.csv',[(1,'C','399'),(2,'first','0'),(3,'type','持续翼航'),(4,'occupancy','0.5'),(5,'peakHeight','-0.0007'),(6,'edgeSequence','dry-'),(7,'firstDry','18.51875')])
change('common/2.64_H960.csv',[(15,'t','0.99')])
change('common/2.64_H1920.csv',[(155,'flight','true')])
change('common/2.64_H3840.csv',[(103,'roll','NaN')])
change('common/2.64_H7680.csv',[(29,'height','0.025')])
change('common/2.64_H15360.csv',[(44,'valid','false')])
change('pairs.csv',[(19,'first_ms','0.3'),(20,'confirmed_signed_ms','0.5'),(21,'pass','false'),(22,'pitch_max','0.003'),(23,'roll_rms','0.9'),(24,'u_at','0.01'),(25,'roll_order','15'),(26,'occupancy_diff','0.1'),(27,'edgeMax_ms','0.04')])
s=subprocess.run([sys.executable,str(root/'tools/check_tables.py'),str(dst),'--json'],text=True,capture_output=True)
report=json.loads(s.stdout)
if s.returncode!=1 or report['pass'] or len(report['errors'])!=21:
    raise RuntimeError((s.returncode,report))
print(json.dumps({'expectedRejection':True,'injected':21,'caught':len(report['errors']),'details':report['errors']},ensure_ascii=False,indent=2))
tmp.cleanup()
