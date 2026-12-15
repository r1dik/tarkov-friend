import sys, math, json; sys.path.insert(0,'/tmp/g3'); from load import load
from shapely.geometry import Polygon, MultiPolygon, GeometryCollection
from shapely.ops import unary_union
from shapely.validation import make_valid
SRC='/home/claude/tarkov-friend/public/traced-floors.js'
h,e,t=load(SRC)
def P(r):
    rings=r if isinstance(r[0][0],list) else [r]
    p=Polygon(rings[0],rings[1:]); return make_valid(p) if not p.is_valid else p
def parts(g):
    if g.is_empty: return []
    if isinstance(g,Polygon): return [g]
    return [q for x in getattr(g,'geoms',[]) for q in parts(x)]
def dims(p):
    c=list(p.minimum_rotated_rectangle.exterior.coords)
    a,b=math.dist(c[0],c[1]),math.dist(c[1],c[2]); return max(a,b),min(a,b),p.area/max(a*b,1e-9)
def ring(p):
    r=lambda cs:[[round(x,2),round(y,2)] for x,y in list(cs)[:-1]]
    return [r(p.exterior.coords)]+[r(i.coords) for i in p.interiors] if p.interiors else r(p.exterior.coords)
drops=[]; stat=[0,0]
for i,x in enumerate(e):
    if x['map']!='reserve' or not x.get('walls'): continue
    fl=[P(r) for r,k in x.get('flights',[])]
    near=unary_union([f.buffer(2.2,join_style=2) for f in fl]) if fl else Polygon()
    keep=[]
    for w in x['walls']:
        p=P(w); L,_,_=dims(p)
        if L<0.9: drops.append((i,p)); continue
        if near.is_empty or not p.intersects(near): keep.append(w); continue
        far=p.difference(near); nearp=p.intersection(near)
        good=[]
        for q in parts(nearp):
            l,s,fill=dims(q)
            # a straight wall strip (side of a stair well) stays; hooks, rings and specks go
            if (l>=1.8 and fill>0.7 and s<0.6) or q.touches(far) and l>=1.2 and fill>0.75 and s<0.6: good.append(q)
            else: drops.append((i,q))
        new=unary_union([far]+good)
        for q in parts(new):
            if dims(q)[0]>=0.9 and q.area>0.05: keep.append(ring(q.simplify(0.02)))
    x['walls']=keep
print('dropped pieces',len(drops))
if '--write' in sys.argv:
    out='\n'.join(h)+'\n'+',\n'.join(json.dumps(x,separators=(',',':')) for x in e)+'\n'+'\n'.join(t)+'\n'
    open(SRC,'w').write(out)
from PIL import Image, ImageDraw
def render(idx,name):
    x=e[idx]; b=x['box']; s=12
    W=int((b[2]-b[0])*s)+20; H=int((b[3]-b[1])*s)+20
    im=Image.new('RGB',(W,H),(20,40,40)); d=ImageDraw.Draw(im)
    f=lambda q:((q[0]-b[0])*s+10,(q[1]-b[1])*s+10)
    def poly(sh,c):
        rings=sh if isinstance(sh[0][0],list) else [sh]
        d.polygon([f(q) for q in rings[0]],fill=c)
        for hh in rings[1:]: d.polygon([f(q) for q in hh],fill=(139,146,154))
    for sh in x['shapes']: poly(sh,(139,146,154))
    for w in x['walls']: poly(w,(28,36,44))
    for r,k in x.get('flights',[]): d.polygon([f(q) for q in r],fill=(242,212,59) if k=='up' else (224,137,43))
    if '--red' in sys.argv:
        for j,q in drops:
            if j==idx: d.polygon([f(c) for c in q.exterior.coords],fill=(255,0,0))
    im.save(name)
for i,x in enumerate(e):
    if x['map']=='reserve' and x['names'][0] in ('White King','White Pawn','Black Bishop','Dome'): render(i,f'c_{x["names"][0].replace(" ","")}_{x["floor"][:3]}.png')
