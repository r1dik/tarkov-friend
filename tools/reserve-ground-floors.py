# Ground-floor (1F) plans for Reserve's chess buildings and the Dome, drawn from Jindouz's per-building
# floor panels: fit his 2F drawing onto tarkov.dev's 2nd-floor plan (orientation + scale), carry the same
# fit to his 1F drawing, then pull straight walls out of it on the building's own axes.
import sys, json, pickle, numpy as np
sys.path.insert(0,'/tmp/rs'); sys.path.insert(0,'/tmp/fit')
from redraw import rot_sample, to_game, K, G
from seg import load
from scipy import ndimage
from PIL import Image
from shapely.geometry import box as sbox, Polygon
from shapely.ops import unary_union
B=pickle.load(open('/tmp/rs/blds.pkl','rb'))
C2='/mnt/user-data/uploads/c2deb65f-image.png'; J4='/mnt/user-data/uploads/42dc9032-image.png'
CH=('/tmp/rcap/reserve--2nd_Floor---190_-60.png',-190,-60)
CFG={
 'Black Pawn':(C2,(260,478,282,544),(289,478,311,544)),
 'White Pawn':(C2,(333,677,400,700),(334,647,400,669)),
 'Black Bishop':(C2,(204,665,294,706),(204,617,294,657)),
 'White Bishop':(C2,(121,675,169,697),(121,637,169,659)),
 'White Knight':(J4,(6,369,30,402),(34,370,57,402)),
 'Black Knight':(J4,(5,426,30,464),(33,425,56,465)),
 'White King':(J4,(144,366,191,410),(206,366,253,410)),
 'Dome':(C2,(18,558,45,608),(63,558,89,608)),
}
STAIRS={'Black Pawn':[(371,169),(376,510)],'Black Bishop':[(186,287),(479,287)],'White Bishop':[(216,237),(404,282)],
 'White King':[(256,370),(371,184),(505,185)],'White Pawn':[(482,321),(180,321)],'Black Knight':[(167,173)],'White Knight':[(232,274)]}
PLAN={'White King':[-81,-16,-22,39],'White Bishop':[-91,-49,-48,-17],'Black Bishop':[-177,-38,-104,5],
 'White Pawn':[-132,73,-78,104],'Black Pawn':[-180,24,-149,79],'White Knight':[64,-52,98,-11],'Black Knight':[-2,-34,31,13],'Dome':[-69,160,27,203]}
def inside(a):
    a=a.astype(int); r,g,b=a[...,0],a[...,1],a[...,2]
    m=(g<=r+4)&(a.sum(-1)>60)
    m=ndimage.binary_fill_holes(ndimage.binary_closing(m,iterations=1))
    lab,n=ndimage.label(m); 
    if n>1: m=lab==1+np.argmax(ndimage.sum(m,lab,range(1,n+1)))
    return m
def dark(a):
    g=a.astype(float).mean(-1)
    th=ndimage.grey_closing(g,size=(3,3))-g
    return (th>28)|(g<55)
TF=[(1,0)]
def tf(x,k,f): 
    x=np.flipud(x) if f else x
    return np.rot90(x,k)
def rs(x,h,w,order=0): return ndimage.zoom(x.astype(float),(h/x.shape[0],w/x.shape[1]),order=order)
def bbox(m): r=np.nonzero(m.any(1))[0]; c=np.nonzero(m.any(0))[0]; return r[0],r[-1]+1,c[0],c[-1]+1
out=[]; dbgs={}
for name,(src,b1,b2) in CFG.items():
    img=np.array(Image.open(src).convert('RGB'))
    P=2
    j1=img[b1[1]-P:b1[3]+P,b1[0]-P:b1[2]+P]; j2=img[b2[1]-P:b2[3]+P,b2[0]-P:b2[2]+P]
    m1=inside(j1); m2=inside(j2); m2full=m2.copy()
    lt=ndimage.binary_closing(j2.astype(float).mean(-1)>112,iterations=2)
    m2f=ndimage.binary_opening(m2&lt,iterations=1)
    if m2f.sum()>0.5*m2.sum(): m2=m2f
    if name=='Dome':
        fn,X0,Z0='/tmp/rcap/reserve--2nd_Floor---70_160.png',-70,160; centre,ang,S=(490,225),0.0,1000; region=None
    else:
        fn,X0,Z0=CH; bb=B[name]; centre,ang,S,region=bb['centre'],bb['ang'],bb['size'],bb['region']
    _,f2,w2=load(fn,X0,Z0)
    if region is not None: f2=f2&region
    R2=rot_sample(f2,centre,ang,(S,S))>0.5
    R2=ndimage.binary_opening(R2,iterations=2)
    lab,n=ndimage.label(ndimage.binary_dilation(R2,iterations=8)); 
    keep=lab==lab[S//2,S//2] if lab[S//2,S//2] else lab==1+np.argmax(ndimage.sum(R2,lab,range(1,n+1)))
    R2&=keep
    W2=ndimage.binary_dilation((rot_sample(w2,centre,ang,(S,S))>0.5)&ndimage.binary_dilation(R2,iterations=3),iterations=8)
    r0,r1,c0,c1=bbox(R2); H,W=r1-r0,c1-c0; tgt=R2[r0:r1,c0:c1]
    best=None
    for k,f in TF:
        a,b_,c,d=bbox(tf(m2full,k,f)); t=tf(m2,k,f)[a:b_,c:d]; td=tf(dark(j2)&ndimage.binary_erosion(m2,iterations=2),k,f)[a:b_,c:d]
        s0=np.sqrt(H*W/(t.shape[0]*t.shape[1]))
        for s in np.arange(0.75,1.3,0.03)*s0:
            h,w=int(round(t.shape[0]*s)),int(round(t.shape[1]*s)); z=rs(t,h,w)>0.5
            for dr in range(-24,25,6):
                for dc in range(-24,25,6):
                    rr=r0+(H-h)//2+dr; cc=c0+(W-w)//2+dc
                    if rr<0 or cc<0 or rr+h>S or cc+w>S: continue
                    ov=(R2[rr:rr+h,cc:cc+w]&z).sum(); iou=ov/(z.sum()+R2.sum()-ov)
                    if best is None or iou>best[0]-0.08: 
                        zd=rs(td,h,w,order=1)>0.4; wf=(W2[rr:rr+h,cc:cc+w]&zd).sum()/max(zd.sum(),1)
                        sc=iou+0.5*wf
                        if best is None or sc>best[5]: best=(iou,k,f,s,s,sc,wf,rr,cc,h,w)
    iou,k,f,sy,sx,_,wf,pr,pc,ph,pw=best
    a,b_,c,d=bbox(tf(m2full,k,f)); P2=np.zeros((S,S),bool); P2[pr:pr+ph,pc:pc+pw]=rs(tf(m2full,k,f)[a:b_,c:d],ph,pw)>0.5
    print(name,'2F fit iou %.2f'%iou,'k',k,'flip',f,'scale %.1f %.1f px/srcpx'%(sy,sx),'walls %.2f'%wf)
    t1=tf(m1,k,f); a,b_,c,d=bbox(t1); t1=t1[a:b_,c:d]
    d1=tf(dark(j1),k,f)[a:b_,c:d]
    h1,w1=int(round(t1.shape[0]*sy)),int(round(t1.shape[1]*sx))
    M1=rs(t1,h1,w1)>0.5; D1=rs(d1,h1,w1,order=1)>0.5
    # place 1F where it best covers the 2F plan
    bestp=None
    for dr in range(-(abs(h1-ph)+20),abs(h1-ph)+21,3):
        for dc in range(-(abs(w1-pw)+20),abs(w1-pw)+21,3):
            rr=pr+(ph-h1)//2+dr; cc=pc+(pw-w1)//2+dc
            if rr<0 or cc<0 or rr+h1>S or cc+w1>S: continue
            ov=(P2[rr:rr+h1,cc:cc+w1]&M1).sum()
            sc=ov/(M1.sum()+P2.sum()-ov)
            if bestp is None or sc>bestp[0]: bestp=(sc,rr,cc)
    sc,rr,cc=bestp; print('   1F place iou %.2f'%sc)
    F=np.zeros((S,S),bool); Wm=np.zeros((S,S),bool)
    F[rr:rr+h1,cc:cc+w1]=M1; Wm[rr:rr+h1,cc:cc+w1]=D1
    # inner walls only: drop the drawn outline and the stair hatching
    Wm&=ndimage.binary_erosion(F,iterations=int(max(sy,sx)*1.3))
    stairs=[]
    if name in STAIRS:
        for (u,v) in STAIRS[name]:
            yy,xx=np.ogrid[:S,:S]; Wm&=~(((yy-u)**2+(xx-v)**2)<40**2)
            x,z=to_game(u,v,centre,ang,(S,S),X0,Z0); stairs.append([round(float(x),1),round(float(z),1),'up'])
    else: stairs=[[-8.2,166.6,'up']]
    # thin the thick upscaled lines to their middles
    th=int(max(sy,sx))
    dbgs[name]=dict(F=F,W=Wm,R2=R2,th=th)
    pickle.dump(dict(P2=P2,R2=R2,F=F,W=Wm,centre=centre,ang=ang,S=S,X0=X0,Z0=Z0,th=th,stairs=stairs),open(f'/tmp/g1/{name.replace(" ","_")}.pkl','wb'))
