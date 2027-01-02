import numpy as np, pickle
from PIL import Image
from scipy import ndimage as nd
from scipy.signal import fftconvolve
U='/mnt/user-data/uploads/'
def blk(a): a=a.astype(int); return (a[...,0]<45)&(a[...,1]<45)&(a[...,2]<45)
OV=np.asarray(Image.open(U+'b2dce846-image.png').convert('RGB'))
OB=blk(OV)
_l,_n=nd.label(OB); _sz=nd.sum(OB,_l,range(1,_n+1)); OB=OB&~np.isin(_l,1+np.nonzero(_sz>30000)[0])
OBb=nd.gaussian_filter(OB.astype(float),1.5)
def thick(a,k):
    b=blk(a); t=nd.binary_opening(b,structure=np.ones((k,k)))
    lab,n=nd.label(t); 
    if n==0: return t
    sz=nd.sum(t,lab,range(1,n+1))
    return np.isin(lab,1+np.nonzero(sz>=0.15*sz.max())[0])
def register(cl,bx,MM=90,sr=np.arange(0.35,1.0,0.005),k=5,sub=None):
    a=np.asarray(Image.open(U+cl+'-image.png').convert('RGB'))
    t=thick(a,k)
    if sub is not None: t=t&sub
    u0,v0,u1,v1=bx; M=MM; U0=max(0,u0-M); V0=max(0,v0-M)
    win=OBb[V0:v1+M,U0:u1+M]
    best=None
    for s in sr:
        z=nd.zoom(t.astype(float),s,order=1)
        rr=np.nonzero(z.max(1)>0.3)[0]; cc=np.nonzero(z.max(0)>0.3)[0]
        z=z[rr[0]:rr[-1]+1,cc[0]:cc[-1]+1]
        if z.shape[0]>win.shape[0] or z.shape[1]>win.shape[1]: continue
        cor=fftconvolve(win,z[::-1,::-1],mode='valid')/z.sum()
        i=np.unravel_index(np.argmax(cor),cor.shape)
        if best is None or cor[i]>best[0]: best=(cor[i],s,i[1]+U0-cc[0],i[0]+V0-rr[0])
    if best is None: return dict(score=0,s=0,off=(0,0))
    sc,s,ou,ov=best
    return dict(score=float(sc),s=float(s),off=(int(ou),int(ov)))
