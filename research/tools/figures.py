"""Audit-only optional regeneration. Supply the exact DOCX. Uses installed Pillow."""
import hashlib,zipfile,sys,csv,json,statistics,io
from pathlib import Path
from PIL import Image
doc=Path(sys.argv[1]).read_bytes()
sha=hashlib.sha256(doc).hexdigest()
if sha!='ce3e86da5476dffc765efe83f160527cf3d43a6987d2738c1b6cd051b08e1fd1':raise ValueError('原稿校验值不符')
out=Path(sys.argv[2]);out.mkdir(exist_ok=True,parents=True)
# Pixel centres of horizontal ticks and vertical limits. Use labelled ticks, not right border.
axes={11:(22,214,931,15,-25,'roll_deg'),12:(24,196,930,6,-8,'diff_deg'),
      13:(25,217,931,200,-200,'ballast_mm'),14:(26,207,931,3,-.5,'speed_mps'),
      15:(27,226,931,.30,-.05,'rise_m')}
meta={'docx_sha256':sha,'method':'one independent column per coloured trace. NO interpolation. #13 solid red = movable mass ON.','axes':axes,'y_ends':[50,439],'x_seconds':[0,40],'series':{}}
series={}
for fig,(num,x0,x40,high,low,unit) in axes.items():
 with zipfile.ZipFile(io.BytesIO(doc)) as z:b=z.read('word/media/image%d.png'%num)
 im=Image.open(io.BytesIO(b)).convert('RGBA')
 assert im.size==(1034,620)
 for label,red in ([('on',True)] if fig==13 else [('off',True),('on',False)]):
  ky=f'{fig}_{label}'
  scale=(high-low)/389
  points=[];table=[]
  for x in range(x0,x40+1):
   # The legend occupies lower right in Figs 11,12,14,15. All off traces end before 16 s.
   t=(x-x0)*40/(x40-x0)
   pix=[]
   for y in range(52,438):
    if 635<=x<=770 and fig in [11,12,14,15] and y>={11:328,12:350,14:341,15:338}[fig]:continue
    r,g,b,a=im.getpixel((x,y))
    if a>=100 and ((r-b>65 and r-g>65) if red else (b-r>65 and b-g>35)):pix.append(y)
   chunks=sum(i==0 or p>pix[i-1]+1 for i,p in enumerate(pix))
   if not pix:continue
   # Only a single connected coloured run is given a representative centre.
   lo=high-(max(pix)-50)*scale;hi=high-(min(pix)-50)*scale
   val=(lo+hi)/2 if chunks==1 else None
   points.append([t,val,lo,hi]);table.append([fig,label,unit,x,min(pix),max(pix),chunks,t,val,lo,hi])
  series[ky]=points
  valid=[(x,y) for x,y,l,h in points if y is not None]
  tail=[y for x,y in valid if 25<=x<=40]
  stats=dict(columns=len(points),valid=len(valid),first=valid[0][0],last=valid[-1][0],min=min(y for x,y in valid),max=max(y for x,y in valid),
    secondsPerPixel=40/(x40-x0),valuePerPixel=scale,median25to40=statistics.median(tail) if tail else None,tailCount=len(tail))
  meta['series'][ky]=stats
  with (out/(ky+'.csv')).open('w',encoding='utf8',newline='') as f:
   w=csv.writer(f,lineterminator='\n');w.writerow('figure system unit pixelX pixelYmin pixelYmax runs t_s centre lower upper'.split());w.writerows(table)
(out/'index.json').write_text(json.dumps(meta,ensure_ascii=False,indent=2)+'\n')
data={k:[[round(x,5),round(y,6) if y is not None else None] for x,y,l,h in a] for k,a in series.items()}
(out/'plots.js').write_text('globalThis.PaperCurves='+json.dumps(data,separators=(',',':'))+';\n')
print(sum(len(v) for v in series.values()),'observed columns')
