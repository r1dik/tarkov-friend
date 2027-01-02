# The user's map-tool screenshots -> floor plans wall for wall (pixel-exact rectangles), in game metres.
import numpy as np, pickle
from PIL import Image
from scipy import ndimage as nd
from shapely.geometry import box as sbox, Polygon, MultiPolygon
from shapely.ops import unary_union
U='/mnt/user-data/uploads/'
S2,ANG2,TX,TZ=pickle.load(open('/tmp/g3/T2.pkl','rb'))
C2=S2*np.exp(1j*np.radians(ANG2))
def ov2game(u,v):
    p=C2*(u-1j*v)+complex(TX,TZ); return p.real,p.imag
def rects(m):
    """Cover a mask with axis-aligned rectangles: row runs merged down while they repeat."""
    H,W=m.shape; open_={}; out=[]
    for y in range(H+1):
        runs=set()
        if y<H:
            row=m[y]; d=np.diff(np.concatenate([[0],row.astype(np.int8),[0]]))
            for s,e in zip(np.nonzero(d==1)[0],np.nonzero(d==-1)[0]): runs.add((s,e))
        nxt={}
        for k,y0 in open_.items():
            if k in runs: nxt[k]=y0
            else: out.append((k[0],y0,k[1],y))
        for k in runs:
            if k not in nxt: nxt[k]=y
        open_=nxt
    return out
def classes(a):
    a=a.astype(int); r,g,b=a[...,0],a[...,1],a[...,2]
    green=(g>140)&(g-r>22)&(g-b>15)
    room=(abs(r-63)<=3)&(abs(g-70)<=3)&(abs(b-76)<=3)
    warm=(r-b>40)&(r>90)&~((g>140)&(g-r>22))
    sep=(abs(r-89)<=6)&(abs(g-89)<=6)&(abs(b-91)<=6)
    yel=warm&(g>=r-20)&(r>120)
    brn=warm&(r-g>30)
    white=(r>215)&(g>215)&(b>215)
    dark=(np.maximum(np.maximum(r,g),b)<125)&~room
    return green,room,yel,brn,white,dark,warm,sep
def extract(img,crop,to_ov,mpp,ang=0.0,up=1,pick=None,minwall=0.22):
    """img: uploads key; crop: (x0,y0,x1,y1) source px; to_ov(x,y)->2F overview px; mpp: metres per source px.
    Returns dict with slabs, walls, dark, flights (in game metres) and debug masks."""
    src=Image.open(U+img+'-image.png').convert('RGB')
    x0,y0,x1,y1=crop; im=src.crop(crop)
    W0,H0=im.size
    if up!=1: im=im.resize((W0*up,H0*up),Image.NEAREST)
    if ang: im=im.rotate(ang,resample=Image.BICUBIC,expand=True,fillcolor=(58,62,72))
    a=np.asarray(im)
    Wr,Hr=im.size
    th=np.radians(ang); c,s=np.cos(th),np.sin(th)
    def back(x,y):  # processed px -> source px
        # PIL rotate(ang) is counter-clockwise; undo it about the centres
        dx=x-Wr/2; dy=y-Hr/2
        ux=c*dx-s*dy; uy=s*dx+c*dy
        return x0+(ux+W0*up/2)/up, y0+(uy+H0*up/2)/up
    def game(x,y):
        sx,sy=back(x,y); u,v=to_ov(sx,sy); X,Z=ov2game(u,v); return [round(float(X),2),round(float(Z),2)]
    green,room,yel,brn,white,dark,warm,sep=classes(a)
    ai=a.astype(int); bg=(abs(ai[...,0]-58)<=4)&(abs(ai[...,1]-62)<=4)&(abs(ai[...,2]-72)<=4)
    stairy=nd.binary_closing(warm|sep,structure=np.ones((2,2)))
    body=green|stairy|(dark&nd.binary_dilation(green,iterations=3*up))
    # locked rooms (the map tool's dark grey) belong in when walls or floor ring them, not the outside
    rl,rn=nd.label(room)
    for i,sl in enumerate(nd.find_objects(rl)):
        comp=rl==i+1
        ring=nd.binary_dilation(comp,iterations=2*up)&~comp
        if ring.sum() and (bg&ring).sum()<=0.15*ring.sum() and not (comp[0].any() or comp[-1].any() or comp[:,0].any() or comp[:,-1].any()): body|=comp
    lab,n=nd.label(body)
    gs=nd.sum(green,lab,range(1,n+1))
    keep=[i+1 for i in range(n) if gs[i]>=60*up*up]
    if pick: keep=[k for k in keep if pick(lab==k)]
    bld=nd.binary_fill_holes(np.isin(lab,keep))
    bld=nd.binary_opening(bld,iterations=1)
    # stair flights: the hatched blocks; arrows are thin and fall away in the opening
    fl=nd.binary_closing(stairy&bld,structure=np.ones((2*up+1,2*up+1)))&bld
    fl=nd.binary_opening(fl,structure=np.ones((3*up,3*up)))
    flights=[]; flmask=np.zeros_like(fl)
    lb,nb=nd.label(fl)
    for i,sl in enumerate(nd.find_objects(lb)):
        comp=lb[sl]==i+1
        if comp.sum()<10*up*up: continue
        # trim bumps (an arrow caught by the closing): keep rows/cols at least half as full as the fullest
        rr=comp.sum(1); cc=comp.sum(0)
        rk=np.nonzero(rr>=0.5*rr.max())[0]; ck=np.nonzero(cc>=0.5*cc.max())[0]
        yy=slice(sl[0].start+rk.min(),sl[0].start+rk.max()+1); xx=slice(sl[1].start+ck.min(),sl[1].start+ck.max()+1)
        sl=(yy,xx); comp=lb[sl]==i+1; flmask[sl]=True
        bx=(xx.start,yy.start,xx.stop,yy.stop)
        ys,xs=np.nonzero(yel[sl]&comp); yb,xb=np.nonzero(brn[sl]&comp)
        if len(ys)<3 or len(yb)<3:
            flights.append((bx,'up' if len(ys)>=len(yb) else 'down')); continue
        # two flights side by side: split the box between the up (yellow) and down (brown) halves
        dy=yb.mean()-ys.mean(); dx=xb.mean()-xs.mean()
        if abs(dy)>=abs(dx):
            m=yy.start+round((ys.mean()+yb.mean())/2)
            a_,b_=(bx[0],bx[1],bx[2],m),(bx[0],m,bx[2],bx[3])
        else:
            m=xx.start+round((xs.mean()+xb.mean())/2)
            a_,b_=(bx[0],bx[1],m,bx[3]),(m,bx[1],bx[2],bx[3])
        flights+= [(a_,'up'),(b_,'down')] if (dy if abs(dy)>=abs(dx) else dx)>0 else [(a_,'down'),(b_,'up')]
    # a flight's own edge lines (the dark line between up and down halves) stay out of the walls
    arrows=nd.binary_dilation(warm&~flmask,iterations=up+1)
    icons=nd.binary_dilation(white,iterations=up+1)
    wall=dark&bld&~flmask
    # next to stair arrows and icons only straight runs count as wall (their black outlines aren't walls)
    L=4*up
    straight=nd.binary_opening(wall,structure=np.ones((1,L),bool))|nd.binary_opening(wall,structure=np.ones((L,1),bool))
    wall&=~((arrows|icons)&~straight)
    wl,wn=nd.label(wall); ws=nd.sum(wall,wl,range(1,wn+1))
    wall=np.isin(wl,1+np.where(ws>=3*up)[0])
    if ang:
        # a turned picture's lines are stair-stepped: smooth them (curved walls stay curved)
        wall=nd.gaussian_filter(wall.astype(float),sigma=0.9*up)>0.33
        bld=nd.gaussian_filter(bld.astype(float),sigma=1.2*up)>0.5
    roomm=nd.binary_opening(room&bld,structure=np.ones((2*up+1,2*up+1)))
    pxm=mpp/up; mn=minwall/pxm
    def grow(r):
        a0,b0,a1,b1=r; w=a1-a0; h=b1-b0
        if w<mn and w<h: e=(mn-w)/2; a0-=e; a1+=e
        if h<mn and h<w: e=(mn-h)/2; b0-=e; b1+=e
        if w<mn and h<mn and w==h: e=(mn-w)/2; a0-=e;a1+=e;b0-=e;b1+=e
        return sbox(a0,b0,a1,b1)
    def polys(g,minarea=0):
        if g.is_empty: return []
        gs=[g] if isinstance(g,Polygon) else [p for p in g.geoms if isinstance(p,Polygon)]
        return [[[game(x,y) for x,y in list(p.exterior.coords)[:-1]]]+[[game(x,y) for x,y in list(h.coords)[:-1]] for h in p.interiors] for p in gs if p.area>=minarea]
    tol=0.6*up if ang else 0.01   # turned pictures leave stair-step edges; smooth them
    slab=unary_union([sbox(*r) for r in rects(bld)]).simplify(tol)
    walls=unary_union([grow(r) for r in rects(wall)]).intersection(slab.buffer(0.5)).simplify(tol)
    darkg=unary_union([sbox(*r) for r in rects(roomm)]).simplify(tol)
    fls=[]
    for (a0,b0,a1,b1),k in flights:
        # arrow heads that survive the opening are small; real flights are at least ~0.5 m across
        if min(a1-a0,b1-b0)*pxm<0.45 or (a1-a0)*(b1-b0)*pxm*pxm<0.6: continue
        ring=[game(a0,b0),game(a1,b0),game(a1,b1),game(a0,b1)]
        fls.append([ring,k])
    return dict(slabs=polys(slab,(1/pxm)**2*4),walls=polys(walls),dark=polys(darkg,(1/pxm)**2),flights=fls,
                dbg=dict(a=a,bld=bld,wall=wall,fl=flmask,room=roomm))

def auto_angle(img,crop):
    a=np.asarray(Image.open(U+img+'-image.png').convert('RGB').crop(crop))
    g=classes(a)[0]
    best=(0,-1)
    for t in np.arange(-45,45.01,0.5):
        im=Image.fromarray((g*255).astype(np.uint8)).rotate(t,resample=Image.BILINEAR,expand=True)
        m=np.asarray(im)>127
        sc=(np.diff(m.sum(0).astype(float))**2).sum()+(np.diff(m.sum(1).astype(float))**2).sum()
        if sc>best[1]: best=(t,sc)
    return best[0]
