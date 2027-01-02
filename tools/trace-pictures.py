# Trace captured floor pictures (magenta background, walls left see-through) into floor shapes and walls.
# Pictures come from tools/capture-floors.js (run trace.yml with capture=yes): pixel (u, v) is game z = z0 + u/K, x = x0 + v/K.
# Needs numpy, pillow, scipy and scikit-image. Used offline to build public/drawn-maps.js for maps tarkov.dev has only as pictures.
import numpy as np, json, sys
from PIL import Image
from scipy import ndimage
from skimage import measure
def trace(png, x0, z0, K=10, close_it=3, min_part=6, min_hole=3, wall_min=0.6, tol=0.12, wtol=0.08):
    a=np.array(Image.open(png).convert('RGB')).astype(int)
    mag=(a[...,0]>170)&(a[...,1]<110)&(a[...,2]>170)
    m=~mag
    m=ndimage.binary_opening(m,iterations=1)
    floor=ndimage.binary_closing(m,structure=np.ones((3,3)),iterations=close_it)
    # drop specks, fill small holes
    lab,n=ndimage.label(floor); sz=ndimage.sum(floor,lab,range(1,n+1))
    floor=np.isin(lab,1+np.where(sz>=min_part*K*K)[0])
    hl,hn=ndimage.label(~floor); hs=ndimage.sum(~floor,hl,range(1,hn+1))
    edge=set(np.unique(np.concatenate([hl[0],hl[-1],hl[:,0],hl[:,-1]])))
    small=[i+1 for i in range(hn) if hs[i]<min_hole*K*K and (i+1) not in edge]
    floor|=np.isin(hl,small)
    walls=floor&~m
    walls=ndimage.binary_opening(walls,iterations=0) if False else walls
    wl,wn=ndimage.label(walls); ws=ndimage.sum(walls,wl,range(1,wn+1))
    walls=np.isin(wl,1+np.where(ws>=wall_min*K*K)[0])
    # keep walls away from the floor's edge (edge already drawn as the outline)
    core=ndimage.binary_erosion(floor,iterations=2)
    walls&=core
    def polys(mask,tol):
        pad=np.pad(mask,1)
        cs=measure.find_contours(pad.astype(float),0.5)
        out=[]
        for c in cs:
            c=measure.approximate_polygon(c,tolerance=tol*K)
            if len(c)<4: continue
            pts=[[round(x0+(r-1)/K,2), round(z0+(q-1)/K,2)] for r,q in c[:-1]]
            # signed area in (row, col)
            ar=0.5*sum(c[i][0]*c[i+1][1]-c[i+1][0]*c[i][1] for i in range(len(c)-1))
            out.append((pts,ar/(K*K)))
        return out
    fp=polys(floor,tol); wp=polys(walls,wtol)
    # group: outer rings (one sign) with holes (other sign). find_contours: outer boundaries of 1-regions are... detect by containment.
    from matplotlib.path import Path
    rings=sorted(fp,key=lambda t:-abs(t[1]))
    shapes=[]
    for pts,ar in rings:
        if abs(ar)<0.5: continue
        host=None
        for sh in shapes:
            if Path(sh[0]).contains_point(pts[0]) and not any(Path(h).contains_point(pts[0]) for h in sh[1:]): host=sh
        if host is not None and len(host)>=1 and Path(host[0]).contains_point(pts[0]):
            # a ring inside a shape: hole if inside outer and not inside an existing hole
            host.append(pts)
        else: shapes.append([pts])
    wshapes=[[pts] for pts,ar in wp if abs(ar)>=0.15]
    return shapes,wshapes,floor,walls
if __name__=='__main__':
    png,x0,z0=sys.argv[1],float(sys.argv[2]),float(sys.argv[3])
    s,w,_,_=trace(png,x0,z0)
    print(len(s),sum(len(r) for sh in s for r in sh),len(w),sum(len(r) for sh in w for r in sh))
