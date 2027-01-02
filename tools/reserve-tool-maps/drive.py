import sys; sys.path.insert(0,'/tmp/g3')
from extract import *
from PIL import ImageDraw
R=pickle.load(open('/tmp/g3/reg2.pkl','rb'))
CLK={v['name']:k for k,v in R.items()}
def closeup(name, ang=0.0, crop=None):
    k=CLK[name]; r=R[k]; s=r['s']; ou,ov=r['off']
    a=Image.open(U+k+'-image.png')
    crop=crop or (0,0,a.width,a.height)
    return extract(k,crop,lambda x,y:(ou+s*x,ov+s*y),s*S2*K,ang)
SHIFT={'2F':(0,0),'3F':(18,9),'4F':(37,6),'5F':(21,-6)}
OVK={'2F':'b2dce846','3F':'c01f0a56','4F':'96e8d430','5F':'733f8688'}
def overview(fl,bx,ang=0.0,M=12):
    # bx in that floor's own screenshot pixels
    du,dv=SHIFT[fl]; x0,y0,x1,y1=bx
    return extract(OVK[fl],(max(0,x0-M),max(0,y0-M),x1+M,y1+M),lambda x,y:(x-du,y-dv),S2*K,ang)
def render(res,fn,scale=8):
    shapes,walls,st=res[:3]
    pts=[p for P in shapes for ring in P for p in ring] or [[0,0]]
    xs=[p[0] for p in pts]; zs=[p[1] for p in pts]
    X0,Z0=min(xs)-3,min(zs)-3; W=int((max(xs)-X0+3)*scale); H=int((max(zs)-Z0+3)*scale)
    # draw with x to the left (screen right = -x) like the map tool, z down
    im=Image.new('RGB',(W,H),(58,62,72)); d=ImageDraw.Draw(im)
    f=lambda p:(W-(p[0]-X0)*scale,(p[1]-Z0)*scale)
    for P in shapes:
        d.polygon([f(p) for p in P[0]],fill=(139,146,154))
        for h in P[1:]: d.polygon([f(p) for p in h],fill=(58,62,72))
    for P in walls: d.polygon([f(p) for p in P[0]],fill=(28,36,44))
    for x,z,k in st:
        c=f((x,z)); col={'up':(0,200,0),'down':(220,0,0),'both':(230,200,0)}[k]; d.ellipse([c[0]-5,c[1]-5,c[0]+5,c[1]+5],fill=col)
    im.save(fn); return im
