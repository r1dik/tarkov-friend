# The user's Interchange mall screenshots (a community map tool) -> the mall's floors in game metres.
import numpy as np, sys, pickle
sys.path.insert(0,'/tmp/g4'); sys.path.insert(0,'/tmp/ic2')
from PIL import Image
from scipy import ndimage as nd
from shapely.geometry import box as sbox, Polygon
from shapely.ops import unary_union
from ex2 import classes, rects
from flights import flights, near
R=pickle.load(open('/tmp/ic2/reg.pkl','rb'))
R['f2']=(R['f2'][0],R['f2'][1],264.1)
def tog(f):
    s,ax,ay=R[f]
    return lambda x,y: [round(598-0.9143*(s*x+ax),2), round(-442+0.9166*(s*y+ay),2)]
def extract(f):
    a=np.asarray(Image.open(f'/tmp/ic/{f}.png').convert('RGB')); ai=a.astype(int)
    game=tog(f); mpp=R[f][0]*0.915
    green,room,yel,brn,white,dark,warm,sep=classes(a)
    mx=ai.max(2)
    out=np.zeros(a.shape[:2],bool)
    for c in [(58,62,72),(60,64,74),(61,65,75),(56,60,70),(54,58,68),(54,58,66)]: out|=near(ai,c,1)
    inner=~out
    lb,n=nd.label(inner); sz=nd.sum(inner,lb,range(1,n+1)); inner=lb==1+np.argmax(sz)
    inner=nd.binary_fill_holes(inner); inner=nd.binary_opening(inner,np.ones((5,5)))
    blk=(mx<=32)&inner
    ide=near(ai,(72,78,100),3)&inner; oli=near(ai,(72,100,89),3)&inner; gos=near(ai,(130,61,66),8)&inner
    closed=(near(ai,(37,39,45),3)|near(ai,(63,70,76),3))&inner
    fl=flights(a)
    flm=np.zeros_like(inner)
    for (x0,y0,x1,y1),k in fl: flm[y0:y1,x0:x1]=True
    arrows=(warm&~near(ai,(130,61,66),12))&~flm
    arrows=nd.binary_dilation(arrows,iterations=3)
    # walls: black runs; letters and stair/arrow outlines fall away
    L=14
    straight=nd.binary_opening(blk,np.ones((1,L),bool))|nd.binary_opening(blk,np.ones((L,1),bool))
    wall=blk&~((nd.binary_dilation(flm,iterations=2)|arrows)&~straight)
    wl,wn=nd.label(wall,np.ones((3,3)))
    objs=nd.find_objects(wl)
    letter=np.zeros(wn+1,bool); small=np.zeros(wn+1,bool)
    for i,sl in enumerate(objs):
        h=sl[0].stop-sl[0].start; w=sl[1].stop-sl[1].start
        comp=wl[sl]==i+1
        if max(h,w)<=26:
            small[i+1]=True
            fill=comp.mean()
            if not (fill>=0.8 and min(h,w)<=6 and max(h,w)>=3*min(h,w)): letter[i+1]=True
    lettm=letter[wl]
    near_l=nd.binary_dilation(lettm,iterations=4)
    drop=letter.copy()
    for i in range(1,wn+1):
        if small[i] and not letter[i]:
            if (near_l&(wl==i)).any(): drop[i]=True
    textm=drop[wl]
    wall=wall&~textm
    # text clusters for names (inside green shops)
    tc=nd.binary_dilation(textm|(white&inner&nd.binary_dilation(green,iterations=6)&False),structure=np.ones((7,11)))
    tl,tn=nd.label(tc)
    names=[]
    for i,sl in enumerate(nd.find_objects(tl)):
        if (textm[sl]&(tl[sl]==i+1)).sum()<25: continue
        names.append((sl[1].start,sl[0].start,sl[1].stop,sl[0].stop))
    def polys(mask,minpx=0,tol=0.01):
        g=unary_union([sbox(*r) for r in rects(mask)]).simplify(tol)
        gs=[g] if isinstance(g,Polygon) else list(getattr(g,'geoms',[]))
        return [[[game(x,y) for x,y in list(p.exterior.coords)[:-1]]]+[[game(x,y) for x,y in list(h.coords)[:-1]] for h in p.interiors] for p in gs if isinstance(p,Polygon) and p.area>=minpx]
    mn=0.25/mpp
    def grow(r):
        a0,b0,a1,b1=r; w=a1-a0; h=b1-b0
        if w<mn and w<=h: e=(mn-w)/2; a0-=e; a1+=e
        if h<mn and h<w: e=(mn-h)/2; b0-=e; b1+=e
        return sbox(a0,b0,a1,b1)
    wl2,wn2=nd.label(wall); ws=nd.sum(wall,wl2,range(1,wn2+1)); wall=np.isin(wl2,1+np.where(ws>=6)[0])
    wg=unary_union([grow(r) for r in rects(wall)])
    wp=[[[game(x,y) for x,y in list(p.exterior.coords)[:-1]]]+[[game(x,y) for x,y in list(h.coords)[:-1]] for h in p.interiors] for p in ([wg] if isinstance(wg,Polygon) else wg.geoms)]
    # names and the map tool's grey area labels leave holes in a shop's colour: fill them
    shop=nd.binary_fill_holes(nd.binary_closing(green,np.ones((5,5))))&inner
    shop=nd.binary_opening(shop,np.ones((3,3)))
    ide=nd.binary_fill_holes(nd.binary_closing(ide,np.ones((7,7))));oli=nd.binary_fill_holes(nd.binary_closing(oli,np.ones((7,7))))
    gos=nd.binary_fill_holes(nd.binary_closing(gos,np.ones((7,7))))
    res=dict(slab=polys(nd.binary_closing(inner,np.ones((3,3))),400),
             shops=polys(shop,30),dark=polys(nd.binary_opening(closed,np.ones((3,3))),30),
             idea=polys(nd.binary_opening(ide,np.ones((5,5))),400),oli=polys(nd.binary_opening(oli,np.ones((5,5))),400),
             goshan=polys(nd.binary_opening(gos,np.ones((5,5))),400),walls=wp,
             flights=[[[game(x0,y0),game(x1,y0),game(x1,y1),game(x0,y1)],k] for (x0,y0,x1,y1),k in fl],
             namebox=names)
    dbg=dict(a=a,wall=wall,text=textm,inner=inner,shop=shop,fl=flm)
    return res,dbg
if __name__=='__main__':
    for f in ['f1','f2']:
        res,dbg=extract(f)
        pickle.dump(res,open(f'/tmp/ic2/{f}.pkl','wb'))
        print(f,{k:len(v) for k,v in res.items()})
        a=dbg['a'].copy()
        v=np.zeros_like(a)+200
        v[dbg['inner']]=(139,146,154); v[dbg['shop']]=(160,210,170)
        v[dbg['wall']]=(20,20,20); v[dbg['text']]=(255,0,255); v[dbg['fl']]=(255,200,0)
        Image.fromarray(np.concatenate([a,v],1)).save(f'/tmp/ic2/dbg_{f}.png')
