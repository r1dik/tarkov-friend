import sys, json, pickle; sys.path.insert(0,'/tmp/g3')
from load import load
from shapely.geometry import Polygon, Point
from shapely.ops import unary_union
out=pickle.load(open('/tmp/g3/out.pkl','rb'))
BOX={'White King':[-81,-16,-22,39],'White Bishop':[-91,-49,-48,-17],'Black Bishop':[-177,-38,-104,5],'White Pawn':[-132,73,-78,104],
'Black Pawn':[-180,24,-149,79],'White Knight':[64,-52,98,-11],'Black Knight':[-2,-34,31,13],'Dome':[-69,160,27,203],'train depot':[133,-179,195,-116]}
FL={'1F':'Ground','2F':'2nd Floor','3F':'3rd Floor','4F':'4th Floor','5F':'5th Floor'}
TARKOV={'train depot':{'1F','2F'},'Dome':{'1F','2F','3F','4F'}}
poly=lambda P: Polygon(P[0],P[1:]).buffer(0)
new=[]; skipped=[]
extra=[[],[],[]]
for (n,fl),(sh,wl,st) in sorted(out.items()):
    if n in TARKOV and fl not in TARKOV[n]: skipped.append((n,fl)); continue
    sh=[P for P in sh if poly(P).area>=6]
    area=unary_union([poly(P) for P in sh]).buffer(0.6) if sh else None
    wl=[P for P in wl if area is not None and area.contains(poly(P).representative_point())]
    if n in ('extra','north'):
        extra[0]+=sh; extra[1]+=wl; extra[2]+=st; continue
    new.append({'map':'reserve','names':[n],'floor':FL[fl],'whole':False,'box':BOX[n],'bare':True,'shapes':sh,'walls':wl,'stairs':st})
pts=[p for P in extra[0] for p in P[0]]
new.append({'map':'reserve','names':['outbuildings'],'floor':'Ground','whole':False,'always':True,'bare':True,
  'box':[min(p[0] for p in pts),min(p[1] for p in pts),max(p[0] for p in pts),max(p[1] for p in pts)],'shapes':extra[0],'walls':extra[1],'stairs':extra[2]})
print('skipped',skipped)
h,ents,t=load()
REPL={'White King','White Bishop','Black Bishop','White Pawn','Black Pawn','White Knight','Black Knight','Dome','train depot','scav lands'}
keep=[e for e in ents if not (e['map']=='reserve' and (set(e['names'])&REPL))]
print('removed',len(ents)-len(keep),'added',len(new))
rnd=lambda o: json.loads(json.dumps(o),parse_float=lambda s: round(float(s),2))
lines=[json.dumps(rnd(e),separators=(',',':')) for e in keep+new]
h=[l for l in h]
h.insert(len(h)-1,"// Reserve (the user, Dec 15): every chess building, the Dome, the train depot and the small buildings around them")
h.insert(len(h)-1,"// are drawn from his screenshots of a community map tool, lined up on the game map by their outlines;")
h.insert(len(h)-1,"// bare: no outline stroke, so door gaps in the outer walls show; always: a one-floor building drawn without a picker.")
open('/home/claude/tarkov-friend/public/traced-floors.js','w').write('\n'.join(h)+'\n'+',\n'.join(lines)+'\n'+'\n'.join(t)+'\n')
for e in new: print(e['names'],e['floor'],len(e['shapes']),len(e['walls']),len(e['stairs']))
