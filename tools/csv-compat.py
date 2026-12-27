"""Repackage canonical study tables for text import. Does not infer types or rewrite numeric tokens."""
from pathlib import Path
import sys, io, csv, hashlib, json, re, codecs, collections, math
ROOT=Path(__file__).resolve().parents[1]
FILES={'R/runs.csv':'runs_utf8_bom.csv','R/pairs.csv':'pairs_utf8_bom.csv','sensitivity/runs.csv':'scenarios_utf8_bom.csv','sensitivity/grid.csv':'grid_utf8_bom.csv'}
def check(ok,message):
    if not ok: raise ValueError(message)
def read(s):
    return list(csv.reader(io.StringIO(s,newline=''),delimiter=',',quotechar='"',doublequote=True,strict=True))
def sha(b):return hashlib.sha256(b).hexdigest()
def audit(src,output,write=False):
    b=(ROOT/'results'/src).read_bytes()
    check(not b.startswith(codecs.BOM_UTF8) and b.endswith(b'\n') and b'\r' not in b and b'\0' not in b,src)
    s=b.decode('utf-8',errors='strict')
    rows=read(s)
    check(len(rows)==b.count(b'\n') and len(set(rows[0]))==len(rows[0]),'record structure')
    check(all(len(r)==len(rows[0]) for r in rows),'nonrectangular')
    # Strict field grammar for these single-line tables, in addition to csv.reader(strict=True).
    field=r'(?:"(?:[^"]|"")*"|[^",\r\n]*)'
    check(all(re.fullmatch(field+'(?:,'+field+')*',line) for line in s.rstrip('\n').split('\n')),'quote sequence')
    expected=codecs.BOM_UTF8+b.replace(b'\n',b'\r\n')
    if write:output.write_bytes(expected)
    dest=output.read_bytes()
    check(dest==expected and dest[3:].replace(b'\r\n',b'\n')==b,'converted bytes drift')
    alt=read(dest.decode('utf-8-sig',errors='strict'))
    check(rows==alt,'field mismatch')
    empty=collections.Counter(); numbers=0; booleans=0
    for a,c in zip(rows[1:],alt[1:]):
        for col,v,w in zip(rows[0],a,c):
            if v=='':empty[col]+=1
            elif v in ('true','false'):booleans+=1
            else:
                try: n=float(v)
                except ValueError:continue
                check(math.isfinite(n) and n.hex()==float(w).hex(),'numeric mismatch')
                numbers+=1
    r=dict(original=src,copy=output.name,original_sha256=sha(b),copy_sha256=sha(dest),original_BOM=False,
      original_LF=b.count(b'\n'),original_CR=b.count(b'\r'),original_quote_bytes=b.count(b'"'),copy_CRLF=dest.count(b'\r\n'),
      columns=len(rows[0]),dataRecords=len(rows)-1,dataFields=(len(rows)-1)*len(rows[0]),emptyByColumn=empty,empty=sum(empty.values()),
      numericStrings=numbers,booleanStrings=booleans,allFieldStringsEqual=True,reverseByteIdentical=True)
    if src=='R/runs.csv':
        check(sha(b)=='d8dd3165c758db5ce2c6e5f310c4bb4bc44f4ab5b9f65f8eae5e7777b88c4b68','RC2.1 input changed')
        check([tuple(z[:2]) for z in rows[1:]]==[(s,str(H)) for s in ['2.6','2.64','2.8'] for H in [480,960,1920,3840,7680,15360]],'case matrix')
        check(len(rows[0])==29 and sum(empty.values())==48,'count mismatch')
        check(rows[7][2]=='18.520833333333332','firstDry readback')
        check([z[7] for z in rows[1:]]==['未形成翼航']*12+['持续翼航']*6,'category mismatch')
        r.update(firstDry_264_480=rows[7][2],caseCountBySpeed=dict(collections.Counter(z[0] for z in rows[1:])),
           wrongDecodingExample={'codec':'cp936/errors=replace + Python csv, NOT Excel', 'firstType':read(b.decode('cp936',errors='replace'))[1][7],
           'rowsIncludingHeader':len(read(b.decode('cp936',errors='replace')))})
    return r
if __name__=='__main__':
    write=len(sys.argv)==2
    if len(sys.argv)>2:raise ValueError('python3 tools/csv-compat.py [NEW_DIR]')
    out=Path(sys.argv[1]) if write else ROOT/'excel'
    if write:out.mkdir(exist_ok=False)
    result={'verifiedWindowsExcel':False,'physicalValidation':False,'tables':[audit(src,out/name,write) for src,name in FILES.items()]}
    print(json.dumps(result,ensure_ascii=False,indent=2))
