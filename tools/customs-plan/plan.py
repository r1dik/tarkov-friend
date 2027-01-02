# The user's community plan of Customs' boiler (left) and warehouse 17 (right), floors 1-3, turned square and traced; paths are the working copies used on Dec 15.
import sys; sys.path.insert(0,'/tmp/g4')
from frame import *
from ex2 import rects
from shapely.geometry import box as sbox, Polygon
from shapely.ops import unary_union
STAIRS={('L',1):[(729,994,809,1019,'up'),(681,1349,719,1419,'down')],
 ('L',2):[(847,1032,887,1086,'up'),(797,1089,829,1124,'down'),(1081,1099,1114,1134,'down')],
 ('L',3):[(899,1024,934,1046,'down')],
 ('R',1):[(333,565,368,592,'up'),(528,825,558,877,'up'),(568,982,598,1027,'up'),(908,757,933,792,'up')],
 ('R',2):[(343,572,418,599,'down'),(488,572,568,599,'up'),(523,832,558,882,'up'),(571,977,595,1037,'down'),(871,792,915,822,'down')],
 ('R',3):[(498,559,558,592,'down'),(561,827,588,887,'down')]}
def gamef(b,f,to_img):
    (s,th,tx,tz),mir=FIT[b]; ox,oy=OFF.get((b,f),(0,0,0))[:2]; c,sn=math.cos(th),math.sin(th)
    def g(u,v):
        x,y=to_img(u,v); x-=ox; y-=oy; x=-x if mir else x
        return [round(s*(c*x-sn*y)+tx,2), round(s*(sn*x+c*y)+tz,2)]
    return g
def polys(mask,g,minpx,tol):
    gg=unary_union([sbox(*r) for r in rects(mask)]).simplify(tol)
    gs=[gg] if isinstance(gg,Polygon) else list(getattr(gg,'geoms',[]))
    out=[]
    for p in gs:
        if not isinstance(p,Polygon) or p.area<minpx: continue
        rs=[[g(x,y) for x,y in list(p.exterior.coords)[:-1]]]+[[g(x,y) for x,y in list(h.coords)[:-1]] for h in p.interiors]
        out.append(rs if len(rs)>1 else rs[0])
    return out
def extract(b,f):
    A,F,to_img=frame(b,f,-1); g=gamef(b,f,to_img)
    M=A.max(2); N=A.min(2)
    foot=nd.binary_opening(F,np.ones((5,5)))
    fd=nd.binary_dilation(foot,iterations=6)
    blk=(M<=72)&fd
    st=np.zeros_like(foot)
    for x0,y0,x1,y1,k in STAIRS.get((b,f),[]): st[y0:y1,x0:x1]=True
    blk&=~nd.binary_dilation(st,iterations=2)
    L=13
    wall=nd.binary_opening(blk,np.ones((1,L),bool))|nd.binary_opening(blk,np.ones((L,1),bool))
    wl,wn=nd.label(wall); ws=nd.sum(wall,wl,range(1,wn+1)); wall=np.isin(wl,1+np.where(ws>=150)[0])
    wall=nd.binary_closing(wall,np.ones((3,3)))
    # the outer wall all the way round, broken only at the plan's doors and windows (white boxes)
    white=nd.binary_dilation(N>=215,iterations=3)
    wall|=foot&~nd.binary_erosion(foot,iterations=5)&~white
    light=nd.binary_opening(nd.binary_closing(N>=135,np.ones((7,7))),np.ones((7,7)))&foot
    if f==1:
        walk=nd.binary_fill_holes(light|wall|st)&foot
        walk=nd.binary_closing(walk,np.ones((9,9)))&foot
    else:
        walk=light|st
    dark=foot&~nd.binary_dilation(walk,iterations=1)&~wall
    dark=nd.binary_opening(dark,np.ones((9,9)))
    out=dict(shapes=polys(foot,g,2000,2.0),walls=polys(wall,g,60,1.0),dark=polys(dark,g,600,2.0),
             flights=[[[g(x0,y0),g(x1,y0),g(x1,y1),g(x0,y1)],k] for x0,y0,x1,y1,k in STAIRS.get((b,f),[])])
    return out,dict(A=A,foot=foot,wall=wall,walk=walk,dark=dark,st=st)
if __name__=='__main__':
    R={}; rows=[]
    for b in 'LR':
        for f in (1,2,3):
            o,d=extract(b,f); R[(b,f)]=o
            print(b,f,{k:len(v) for k,v in o.items()})
            v=np.zeros(d['A'].shape,np.uint8)+40
            v[d['foot']]=(139,146,154); v[d['dark']]=(74,83,93); v[d['wall']]=(28,36,44); v[d['st']]=(242,212,59)
            ys,xs=np.nonzero(d['foot']); y0,y1,x0,x1=ys.min()-10,ys.max()+10,xs.min()-10,xs.max()+10
            rows.append(np.concatenate([d['A'][y0:y1,x0:x1].clip(0,255).astype(np.uint8),v[y0:y1,x0:x1]],1))
    pickle.dump(R,open('/tmp/cu/out4.pkl','wb'))
    for i,r in enumerate(rows): Image.fromarray(r).resize((r.shape[1]//2,r.shape[0]//2)).save(f'/tmp/cu/x4_{i}.png')
