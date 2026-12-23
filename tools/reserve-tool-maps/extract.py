# The user's map-tool screenshots -> straight-walled floor plans in game metres.
import numpy as np, pickle, sys
sys.path.insert(0,'/tmp/rs'); sys.path.insert(0,'/tmp/fit')
from PIL import Image
from scipy import ndimage as nd
from shapely.geometry import box as sbox, Polygon
from shapely.ops import unary_union
from seg import best_angle
U='/mnt/user-data/uploads/'
K=10; G=5
S2,ANG2,TX,TZ=pickle.load(open('/tmp/g3/T2.pkl','rb'))
C2=S2*np.exp(1j*np.radians(ANG2))
def ov2game(u,v):
    p=C2*(np.asarray(u)-1j*np.asarray(v))+complex(TX,TZ); return p.real,p.imag
def classes(a):
    a=a.astype(int); r,g,b=a[...,0],a[...,1],a[...,2]
    green=(g>180)&(g-r>30)&(g-b>25)
    dgreen=(abs(r-118)<14)&(abs(g-153)<14)&(abs(b-121)<14)
    yel=(r>200)&(g>185)&(b<70)
    org=(r>150)&(g>80)&(g<140)&(b<50)&(r-g>45)
    hatch=(r-b>50)&(r>90)&~yel&~org
    black=(r<45)&(g<45)&(b<45)
    white=(r>225)&(g>225)&(b>225)
    return green,dgreen,yel,org,hatch,black,white
def plan(f,w,ang,min_wall=12):
    # f,w: masks in a metric frame (10 px/m). ang: building tilt in this frame (deg). Returns polygons and
    # wall polygons in frame px coords (x=col, y=row).
    H,W=f.shape; S=int(np.ceil(np.hypot(H,W)))+20
    cen=np.array([H/2,W/2])
    t=np.radians(ang)
    def rs(arr):
        uu,vv=np.mgrid[0:S,0:S].astype(float); uu-=S/2; vv-=S/2
        r=cen[0]+uu*np.cos(t)+vv*np.sin(t); c=cen[1]-uu*np.sin(t)+vv*np.cos(t)
        return nd.map_coordinates(arr.astype(float),[r,c],order=0,cval=0)>0.5
    def back(y,x):  # rotated (row=y, col=x) -> frame (row, col)
        uu=y-S/2; vv=x-S/2
        return cen[0]+uu*np.cos(t)+vv*np.sin(t), cen[1]-uu*np.sin(t)+vv*np.cos(t)
    f=rs(f); w=rs(w)
    hh,ww=S//G,S//G
    cells=f[:hh*G,:ww*G].reshape(hh,G,ww,G).mean((1,3))>0.45
    cells=nd.binary_closing(cells,structure=np.ones((3,3)),iterations=1)
    hl,hn=nd.label(~cells); hs=nd.sum(~cells,hl,range(1,hn+1))
    edge=set(np.unique(np.concatenate([hl[0],hl[-1],hl[:,0],hl[:,-1]])))
    cells|=np.isin(hl,[i+1 for i in range(hn) if hs[i]<6 and (i+1) not in edge])
    lab,n=nd.label(cells); sz=nd.sum(cells,lab,range(1,n+1)); cells=np.isin(lab,1+np.where(sz>=12)[0])
    geom=unary_union([sbox(c*G,r*G,(c+1)*G,(r+1)*G) for r,c in zip(*np.nonzero(cells))]).simplify(0.01)
    bars=[]
    for horiz in (True,False):
        st=np.ones((1,min_wall),bool) if horiz else np.ones((min_wall,1),bool)
        m=nd.binary_opening(w,structure=st)
        m=nd.binary_closing(m,structure=np.ones((1,3),bool) if horiz else np.ones((3,1),bool))
        lb,nb=nd.label(m)
        for i,sl in enumerate(nd.find_objects(lb)):
            comp=lb[sl]==i+1
            rows=np.nonzero(comp.any(1))[0]; cols=np.nonzero(comp.any(0))[0]
            if horiz:
                th=comp.sum(0)[comp.any(0)]; th=np.median(th)
                if th>14: continue
                mid=sl[0].start+(rows.min()+rows.max()+1)/2
                bars.append(['h',mid,sl[1].start+cols.min(),sl[1].start+cols.max()+1,th])
            else:
                th=comp.sum(1)[comp.any(1)]; th=np.median(th)
                if th>14: continue
                mid=sl[1].start+(cols.min()+cols.max()+1)/2
                bars.append(['v',mid,sl[0].start+rows.min(),sl[0].start+rows.max()+1,th])
    # line up nearly-in-line bars
    for kind in 'hv':
        idx=sorted([i for i,b in enumerate(bars) if b[0]==kind],key=lambda i:bars[i][1])
        groups=[]
        for i in idx:
            if groups and bars[i][1]-bars[groups[-1][-1]][1]<=4: groups[-1].append(i)
            else: groups.append([i])
        for g in groups:
            ws=sum(bars[i][3]-bars[i][2] for i in g); mid=sum(bars[i][1]*(bars[i][3]-bars[i][2]) for i in g)/ws
            for i in g: bars[i][1]=round(mid*2)/2
    # extend bar ends to meet perpendicular bars within 6 px
    for b in bars:
        for end in (2,3):
            opts=[o[1] for o in bars if o[0]!=b[0] and o[2]-6<=b[1]<=o[3]+6 and abs(o[1]-b[end])<=6]
            if opts: b[end]=min(opts,key=lambda o:abs(o-b[end]))+( (-0.5 if end==2 else 0.5) * 0)
    wp=[]
    for k,mid,a0,a1,th in bars:
        if a1-a0<6: continue
        T=3.0 if th>=5 else 1.5
        a0-=T if any(o[0]!=k and abs(o[1]-a0)<0.6 for o in bars) else 0
        a1+=T if any(o[0]!=k and abs(o[1]-a1)<0.6 for o in bars) else 0
        wp.append(sbox(a0,mid-T,a1,mid+T) if k=='h' else sbox(mid-T,a0,mid+T,a1))
    wgeom=unary_union(wp).intersection(geom.buffer(1.0)) if wp else None
    def polys(g,minarea):
        if g is None or g.is_empty: return []
        gs=[g] if isinstance(g,Polygon) else [p for p in getattr(g,'geoms',[]) if isinstance(p,Polygon)]
        out=[]
        for p in gs:
            if p.area<minarea: continue
            rings=[list(p.exterior.coords)[:-1]]+[list(h.coords)[:-1] for h in p.interiors]
            out.append([[back(y,x) for x,y in r] for r in rings])
        return out
    return polys(geom,4*G*G), polys(wgeom,4), dict(cells=cells,geom=geom,wgeom=wgeom,S=S)
def stairs_of(yel,org,hatch,cell=10):
    m=yel|org|hatch
    lab,n=nd.label(nd.binary_dilation(m,iterations=int(cell)))
    out=[]
    for i in range(1,n+1):
        reg=lab==i
        if (m&reg).sum()<12: continue
        ys,xs=np.nonzero(m&reg)
        up=(yel&reg).sum()>=6; dn=(org&reg).sum()>=6
        if not (up or dn): continue
        out.append((ys.mean(),xs.mean(),'both' if up and dn else 'up' if up else 'down'))
    return out
def extract(img, crop, to_ov, zf, ang=0.0, keep=None):
    """img: uploads key; crop: (x0,y0,x1,y1) source px; to_ov(x,y)->overview-2F px; zf: frame px per source px
    (so 10 px/m); keep: optional mask fn. Returns (shapes, walls, stairs) in game metres."""
    a=np.asarray(Image.open(U+img+'-image.png').convert('RGB'))
    x0,y0,x1,y1=crop; a=a[y0:y1,x0:x1]
    if zf!=1: a=np.stack([nd.zoom(a[...,k],zf,order=0) for k in range(3)],-1)
    green,dgreen,yel,org,hatch,black,white=classes(a)
    stairy=yel|org|hatch
    fl=green|dgreen|nd.binary_closing(stairy,iterations=2)
    if keep is not None: fl&=keep(a.shape)
    near=nd.binary_dilation(fl,iterations=12)
    icon=nd.binary_dilation(white,iterations=6)
    wall=black&near&~icon
    # floor includes the walls around it, so the walls sit on it
    floor=nd.binary_closing(fl|(wall&nd.binary_dilation(fl,iterations=9)),structure=np.ones((3,3)),iterations=2)
    floor=nd.binary_fill_holes(floor)&nd.binary_dilation(fl,iterations=10)
    if ang=='auto':
        ang=best_angle(fl)
        if abs(ang)<4: ang=0.0
    shapes,walls,dbg=plan(floor,wall,ang)
    def g(r,c):
        sx=x0+c/zf; sy=y0+r/zf
        u,v=to_ov(sx,sy); x,z=ov2game(u,v); return [round(float(x),2),round(float(z),2)]
    conv=lambda P:[[g(r,c) for r,c in ring] for ring in P]
    st=[(*g(r,c),k) for r,c,k in stairs_of(yel,org,hatch,cell=max(6,int(0.8*K)))]
    st=[[x,z,k] for x,z,k in st]
    return [conv(p) for p in shapes],[conv(p) for p in walls],st,dict(a=a,floor=floor,wall=wall,**dbg)
