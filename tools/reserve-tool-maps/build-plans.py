import sys, json, pickle; sys.path.insert(0,'/tmp/g4'); sys.path.insert(0,'/tmp/g3')
from ex2 import *
from comp import comps
from viz import viz
R=pickle.load(open('/tmp/g3/reg2.pkl','rb'))
BOX={'White King':[-81,-16,-22,39],'White Bishop':[-91,-49,-48,-17],'Black Bishop':[-177,-38,-104,5],'White Pawn':[-132,73,-78,104],
'Black Pawn':[-180,24,-149,79],'White Knight':[64,-52,98,-11],'Black Knight':[-2,-34,31,13],'Dome':[-69,160,27,203],'train depot':[133,-179,195,-116]}
OV2={'train depot':(15,14,327,271),'White Knight':(685,545,821,742),'Black Knight':(1076,548,1204,785),'White King':(1371,564,1647,822),
'White Bishop':(1437,392,1641,485),'Dome':(1454,1525,1582,1741),'Black Bishop':(1758,333,2134,504),'White Pawn':(1762,988,2039,1080),'Black Pawn':(2118,609,2212,887)}
WANT={'2F':list(OV2),'3F':list(OV2),'4F':['White Knight','White King','Black Pawn','White Pawn','Dome'],'5F':['Black Pawn','White Pawn','Dome']}
SHIFT={'2F':(0,0),'3F':(18,9),'4F':(37,6),'5F':(21,-6)}
OVK={'2F':'b2dce846','3F':'c01f0a56','4F':'96e8d430','5F':'733f8688'}
def centre(P): r=P[0]; return sum(p[0] for p in r)/len(r), sum(p[1] for p in r)/len(r)
def inbox(c,b,m=4): return b[0]-m<=c[0]<=b[2]+m and b[1]-m<=c[1]<=b[3]+m
def owner(c): return next((n for n,b in BOX.items() if inbox(c,b)),None) or 'extra'
out={}
def add(key,r,only=None):
    for f in ('slabs','walls','dark'):
        for P in r[f]:
            o=only or owner(centre(P))
            if o not in (key[0],'extra'): continue  # other chess buildings come from their own pictures
            out.setdefault((o,key[1]),{'slabs':[],'walls':[],'dark':[],'flights':[]})[f].append(P)
    for ring,k in r['flights']:
        c=(sum(p[0] for p in ring)/4,sum(p[1] for p in ring)/4); o=only or owner(c)
        if o not in (key[0],'extra'): continue
        out.setdefault((o,key[1]),{'slabs':[],'walls':[],'dark':[],'flights':[]})['flights'].append([ring,k])
if __name__=='__main__':
    for k,v in R.items():
        n=v['name']; s=v['s']; ou,ov=v['off']
        a=Image.open(U+k+'-image.png'); crop=(0,0,a.width,a.height)
        ang=auto_angle(k,crop) if n=='Dome' else 0.0
        r=extract(k,crop,lambda x,y,ou=ou,ov=ov,s=s:(ou+s*x,ov+s*y),s*S2,ang=ang,up=2)
        viz(r,f'/tmp/g4/v/1F_{n}.png'); add((n,'1F'),r)
        print('1F',n,ang,len(r['slabs']),len(r['walls']),len(r['dark']),len(r['flights']),flush=True)
    for fl,names in WANT.items():
        a,cs=comps(U+OVK[fl]+'-image.png'); du,dv=SHIFT[fl]
        for n in names:
            b2=OV2[n]; cx=(b2[0]+b2[2])/2+du; cy=(b2[1]+b2[3])/2+dv
            cand=[c for c in cs if c[0]-30<=cx<=c[2]+30 and c[1]-30<=cy<=c[3]+30]
            bx=(min(c[0] for c in cand),min(c[1] for c in cand),max(c[2] for c in cand),max(c[3] for c in cand)) if cand else (b2[0]+du,b2[1]+dv,b2[2]+du,b2[3]+dv)
            M=12; crop=(max(0,bx[0]-M),max(0,bx[1]-M),bx[2]+M,bx[3]+M)
            ang=auto_angle(OVK[fl],crop) if n=='Dome' else 0.0
            r=extract(OVK[fl],crop,lambda x,y,du=du,dv=dv:(x-du,y-dv),S2,ang=ang,up=3)
            viz(r,f'/tmp/g4/v/{fl}_{n}.png'); add((n,fl),r,only=n)
            print(fl,n,ang,len(r['slabs']),len(r['walls']),len(r['dark']),len(r['flights']),flush=True)
    pickle.dump(out,open('/tmp/g4/out.pkl','wb'))
