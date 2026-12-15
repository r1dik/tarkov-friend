import numpy as np, pickle, math
from PIL import Image
from scipy import ndimage as nd
a=np.asarray(Image.open('/mnt/user-data/uploads/e7b9ab9e-image.png').convert('RGB')).astype(float)
FP=pickle.load(open('/tmp/cu/fp.pkl','rb')); FIT=pickle.load(open('/tmp/cu/fit2.pkl','rb')); OFF=pickle.load(open('/tmp/cu/flooroff.pkl','rb'))
ANG={'L':11.8,'R':11.7}; K=3
def frame(b,f,sign):
    m=FP[(b,1)][0]; x0,y0=FP[(b,f)][1]; H,W=m.shape; t=math.radians(ANG[b])*sign
    cx,cy=x0+W/2,y0+H/2; S=int(max(H,W)*1.25*K); o=S/2
    def to_img(u,v):
        du,dv=(u-o)/K,(v-o)/K
        return cx+du*math.cos(t)-dv*math.sin(t), cy+du*math.sin(t)+dv*math.cos(t)
    vv,uu=np.mgrid[0:S,0:S].astype(float)
    X,Y=to_img(uu,vv)
    ch=[nd.map_coordinates(a[...,c],[Y,X],order=1,cval=88) for c in range(3)]
    A=np.stack(ch,-1)
    fm=np.zeros(a.shape[:2]); fm[y0:y0+H,x0:x0+W]=m
    F=nd.map_coordinates(fm,[Y,X],order=1)>0.5
    return A,F,to_img
def score(A):
    blk=(A.max(2)<60).astype(float); return (blk.sum(0)**2).sum()+(blk.sum(1)**2).sum()
if __name__=='__main__':
    for b in 'LR':
        print(b,[score(frame(b,1,s)[0]) for s in (1,-1)])
