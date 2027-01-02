import numpy as np, sys
sys.path.insert(0,'/tmp/g4')
from PIL import Image
from scipy import ndimage as nd
from ex2 import classes
def near(a,c,t=6): return (abs(a[...,0]-c[0])<=t)&(abs(a[...,1]-c[1])<=t)&(abs(a[...,2]-c[2])<=t)
def flights(a):
    green,room,yel,brn,white,dark,warm,sep=classes(a)
    ai=a.astype(int)
    m=warm&~near(ai,(130,61,66),12)
    c=nd.binary_closing(m,np.ones((1,9)))|nd.binary_closing(m,np.ones((9,1)))
    c=nd.binary_closing(c,np.ones((3,3)))
    lb,n=nd.label(c); out=[]
    for i,sl in enumerate(nd.find_objects(lb)):
        comp=lb[sl]==i+1
        rr=comp.sum(1); cc=comp.sum(0)
        rk=np.nonzero(rr>=0.5*rr.max())[0]; ck=np.nonzero(cc>=0.5*cc.max())[0]
        y0=sl[0].start+rk.min(); y1=sl[0].start+rk.max()+1; x0=sl[1].start+ck.min(); x1=sl[1].start+ck.max()+1
        sub=lb[y0:y1,x0:x1]==i+1
        if min(x1-x0,y1-y0)<5 or (x1-x0)*(y1-y0)<120 or sub.mean()<0.6: continue
        y=yel[y0:y1,x0:x1].sum(); b=brn[y0:y1,x0:x1].sum()
        out.append(((int(x0),int(y0),int(x1),int(y1)),'up' if y>=b else 'down'))
    return out
if __name__=='__main__':
    for f in ['f1','f2']:
        a=np.asarray(Image.open(f'/tmp/ic/{f}.png').convert('RGB'))
        print(f)
        for r in flights(a): print(r)
