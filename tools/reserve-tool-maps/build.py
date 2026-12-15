import sys, json; sys.path.insert(0,'/tmp/g3')
from drive import *
from comp import comps
BOX={'White King':[-81,-16,-22,39],'White Bishop':[-91,-49,-48,-17],'Black Bishop':[-177,-38,-104,5],'White Pawn':[-132,73,-78,104],
'Black Pawn':[-180,24,-149,79],'White Knight':[64,-52,98,-11],'Black Knight':[-2,-34,31,13],'Dome':[-69,160,27,203],'train depot':[133,-179,195,-116]}
OV2={'train depot':(15,14,327,271),'White Knight':(685,545,821,742),'Black Knight':(1076,548,1204,785),'White King':(1371,564,1647,822),
'White Bishop':(1437,392,1641,485),'Dome':(1454,1525,1582,1741),'Black Bishop':(1758,333,2134,504),'White Pawn':(1762,988,2039,1080),'Black Pawn':(2118,609,2212,887)}
WANT={'2F':list(OV2),'3F':list(OV2),'4F':['White Knight','White King','Black Pawn','White Pawn','Dome'],'5F':['Black Pawn','White Pawn','Dome']}
def centre(P): r=P[0]; return sum(p[0] for p in r)/len(r), sum(p[1] for p in r)/len(r)
def inbox(c,b,m=4): return b[0]-m<=c[0]<=b[2]+m and b[1]-m<=c[1]<=b[3]+m
out={}
# 1F close-ups
for name in ['White Knight','Black Knight','White Bishop','Black Bishop','Black Pawn','White Pawn','White King','Dome','train depot']:
    sh,wl,st,_=closeup(name,ang='auto' if name=='Dome' else 0.0)
    for P in sh:
        c=centre(P); owner=next((n for n,b in BOX.items() if inbox(c,b)),None) or 'extra'
        out.setdefault((owner,'1F'),[[],[],[]])[0].append(P)
    for P in wl:
        c=centre(P); owner=next((n for n,b in BOX.items() if inbox(c,b)),None) or 'extra'
        out.setdefault((owner,'1F'),[[],[],[]])[1].append(P)
    for s_ in st:
        owner=next((n for n,b in BOX.items() if inbox(s_,b)),None) or 'extra'
        out.setdefault((owner,'1F'),[[],[],[]])[2].append(s_)
    print('1F',name,len(sh),len(wl),st)
# north buildings: Jindouz-placed, same zoom as the others
sN=0.59; offN=(-132,-375)
sh,wl,st,_=extract('24b866f2',(0,0,592,475),lambda x,y:(offN[0]+sN*x,offN[1]+sN*y),sN*S2*K)
o=out.setdefault(('north','1F'),[[],[],[]]); o[0]+=sh; o[1]+=wl; o[2]+=st
print('north',len(sh),len(wl),[centre(P) for P in sh])
for fl,names in WANT.items():
    a,cs=comps(U+OVK[fl]+'-image.png')
    du,dv=SHIFT[fl]
    for n in names:
        b2=OV2[n]; cx=(b2[0]+b2[2])/2+du; cy=(b2[1]+b2[3])/2+dv
        # this floor's box: the component nearest the 2F centre, else the shifted 2F box
        cand=[c for c in cs if c[0]-30<=cx<=c[2]+30 and c[1]-30<=cy<=c[3]+30]
        bx=(min(c[0] for c in cand),min(c[1] for c in cand),max(c[2] for c in cand),max(c[3] for c in cand)) if cand else (b2[0]+du,b2[1]+dv,b2[2]+du,b2[3]+dv)
        sh,wl,st,_=overview(fl,bx,ang='auto' if n=='Dome' else 0.0)
        out[(n,fl)]=[sh,wl,st]; print(fl,n,bx,len(sh),len(wl),st)
pickle.dump(out,open('/tmp/g3/out.pkl','wb'))
