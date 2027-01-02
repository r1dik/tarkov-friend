# Redraw captured floor pictures (tools/capture-floors.js) as straight-walled plans: each building is
# squared to its own walls, its floor snapped to a 0.5 m grid and its walls pulled out as straight bars.
# Used for Reserve's chess buildings, the Dome and the underground (Dec 15). Needs numpy, scipy,
# scikit-image, shapely and tools/trace-pictures.py beside it.
import numpy as np, sys, json
sys.path.insert(0, __import__("os").path.dirname(__file__))
trace = __import__("importlib").import_module("trace-pictures").trace
from scipy import ndimage
from PIL import Image
K=10
def load(fn,x0,z0):
    _,_,floor,walls=trace(fn,x0,z0)
    rgb=np.array(Image.open(fn).convert('RGB'))
    return rgb,floor,walls
def best_angle(mask):
    edge=mask&~ndimage.binary_erosion(mask)
    r,c=np.nonzero(edge)
    best=(0,-1)
    for a in np.arange(-45,45,0.25):
        t=np.radians(a); u=r*np.cos(t)-c*np.sin(t); v=r*np.sin(t)+c*np.cos(t)
        s=(np.bincount((u-u.min()).astype(int))**2).sum()+(np.bincount((v-v.min()).astype(int))**2).sum()
        if s>best[1]: best=(a,s)
    return best[0]
from shapely.geometry import box as sbox, Polygon, MultiPolygon
from shapely.ops import unary_union
K=10; G=5  # px per 0.5 m cell
def rot_sample(arr, centre, ang, shape, order=0):
    t=np.radians(ang); H,W=shape
    uu,vv=np.mgrid[0:H,0:W].astype(float); uu-=H/2; vv-=W/2
    # (u,v) rotated frame -> (r,c) picture: r = rc + u cos + v sin ; c = cc - u sin + v cos
    r=centre[0]+uu*np.cos(t)+vv*np.sin(t); c=centre[1]-uu*np.sin(t)+vv*np.cos(t)
    if arr.ndim==2: return ndimage.map_coordinates(arr.astype(float),[r,c],order=order,cval=0)
    return np.stack([ndimage.map_coordinates(arr[...,k].astype(float),[r,c],order=order,cval=0) for k in range(arr.shape[2])],-1)
def to_game(u,v,centre,ang,shape,x0,z0):
    t=np.radians(ang); H,W=shape; uu=u-H/2; vv=v-W/2
    r=centre[0]+uu*np.cos(t)+vv*np.sin(t); c=centre[1]-uu*np.sin(t)+vv*np.cos(t)
    return x0+r/K, z0+c/K
def plan(floor, walls, centre, ang, x0, z0, size, min_wall=12, clip=None):
    H=W=size
    f=rot_sample(floor,centre,ang,(H,W))>0.5
    w=rot_sample(walls,centre,ang,(H,W))>0.5
    # floor on the 0.5 m grid (a cell counts when 45% of it is floor)
    hh,ww=H//G,W//G
    cells=f[:hh*G,:ww*G].reshape(hh,G,ww,G).mean((1,3))>0.45
    cells=ndimage.binary_closing(cells,structure=np.ones((3,3)),iterations=2)
    cells=ndimage.binary_opening(cells,structure=np.ones((3,3)),iterations=1)
    hl,hn=ndimage.label(~cells); hs=ndimage.sum(~cells,hl,range(1,hn+1))
    edge=set(np.unique(np.concatenate([hl[0],hl[-1],hl[:,0],hl[:,-1]])))
    cells|=np.isin(hl,[i+1 for i in range(hn) if hs[i]<80 and (i+1) not in edge])
    lab,n=ndimage.label(cells)
    sz=ndimage.sum(cells,lab,range(1,n+1)); cells=np.isin(lab,1+np.where(sz>=8)[0])
    rects=[sbox(c*G,r*G,(c+1)*G,(r+1)*G) for r,c in zip(*np.nonzero(cells))]
    geom=unary_union(rects).simplify(0.01)
    if clip is not None: geom=geom.intersection(clip)
    # walls: horizontal and vertical bars at least min_wall px long
    bars=[]
    for horiz in (True,False):
        st=np.ones((1,min_wall),bool) if horiz else np.ones((min_wall,1),bool)
        m=ndimage.binary_opening(w,structure=st)
        m=ndimage.binary_closing(m,structure=np.ones((1,4),bool) if horiz else np.ones((4,1),bool))
        lb,nb=ndimage.label(m)
        for i,sl in enumerate(ndimage.find_objects(lb)):
            comp=lb[sl]==i+1
            if horiz:
                rows=np.nonzero(comp.any(1))[0]; cols=np.nonzero(comp.any(0))[0]
                if len(rows)>10: continue
                mid=sl[0].start+rows.mean()
                bars.append(('h',round(mid/2.5)*2.5,sl[1].start+cols.min(),sl[1].start+cols.max()+1))
            else:
                rows=np.nonzero(comp.any(1))[0]; cols=np.nonzero(comp.any(0))[0]
                if len(cols)>10: continue
                mid=sl[1].start+cols.mean()
                bars.append(('v',round(mid/2.5)*2.5,sl[0].start+rows.min(),sl[0].start+rows.max()+1))
    # line up walls that are nearly in line (length-weighted), then join ends to walls and the outline
    for kind in 'hv':
        idx=sorted([i for i,b in enumerate(bars) if b[0]==kind],key=lambda i:bars[i][1])
        groups=[]
        for i in idx:
            if groups and bars[i][1]-bars[groups[-1][-1]][1]<=8: groups[-1].append(i)
            else: groups.append([i])
        for g in groups:
            wsum=sum(bars[i][3]-bars[i][2] for i in g); mid=sum(bars[i][1]*(bars[i][3]-bars[i][2]) for i in g)/wsum
            mid=round(mid/2.5)*2.5
            for i in g: bars[i]=(bars[i][0],mid,bars[i][2],bars[i][3])
    rows=np.nonzero(cells.any(1))[0]; cols=np.nonzero(cells.any(0))[0]
    def snap(kind,val,cross):
        # cross: position along the bar; look for orthogonal walls / outline edges within 8 px
        opts=[b[1] for b in bars if b[0]!=kind and b[2]-8<=cross<=b[3]+8]
        if kind=='h': opts+= [c*G for c in range(cells.shape[1]+1) if 0<c<cells.shape[1] and cells[min(int(cross//G),cells.shape[0]-1),c-1]!=cells[min(int(cross//G),cells.shape[0]-1),c]]
        else: opts+= [r*G for r in range(cells.shape[0]+1) if 0<r<cells.shape[0] and cells[r-1,min(int(cross//G),cells.shape[1]-1)]!=cells[r,min(int(cross//G),cells.shape[1]-1)]]
        near=[o for o in opts if abs(o-val)<=8]
        return min(near,key=lambda o:abs(o-val)) if near else val
    bars=[(k,mid,snap(k,a,mid),snap(k,b,mid)) for k,mid,a,b in bars]
    bars=[b for b in bars if b[3]-b[2]>=8]
    T=1.5  # half thickness px (0.3 m bars)
    wpolys=[]
    for k,mid,a,b in bars:
        a=round(a/2.5)*2.5; b=round(b/2.5)*2.5
        p=sbox(a,mid-T,b,mid+T) if k=='h' else sbox(mid-T,a,mid+T,b)
        wpolys.append(p)
    wgeom=unary_union(wpolys).intersection(geom.buffer(-1)) if wpolys else None
    def ring(coords):
        return [[round(float(g),2) for g in to_game(y,x,centre,ang,(H,W),x0,z0)] for x,y in list(coords)[:-1]]
    def polys(g):
        if g is None or g.is_empty: return []
        gs=[g] if isinstance(g,Polygon) else [p for p in getattr(g,'geoms',[]) if isinstance(p,Polygon)]
        return [[ring(p.exterior.coords)]+[ring(h.coords) for h in p.interiors] for p in gs if p.area>=2*G*G]
    return polys(geom), [p for p in polys(wgeom)], dict(f=f,w=w,cells=cells,geom=geom,wgeom=wgeom)
