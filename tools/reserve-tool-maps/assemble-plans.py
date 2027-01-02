import sys, json, pickle; sys.path.insert(0,'/tmp/g3')
from load import load
from shapely.geometry import Polygon
from shapely.ops import unary_union
out=pickle.load(open('/tmp/g4/out.pkl','rb'))
old=pickle.load(open('/tmp/g3/out.pkl','rb'))
BOX={'White King':[-81,-16,-22,39],'White Bishop':[-91,-49,-48,-17],'Black Bishop':[-177,-38,-104,5],'White Pawn':[-132,73,-78,104],
'Black Pawn':[-180,24,-149,79],'White Knight':[64,-52,98,-11],'Black Knight':[-2,-34,31,13],'Dome':[-69,160,27,203],'train depot':[133,-179,195,-116]}
FL={'1F':'Ground','2F':'2nd Floor','3F':'3rd Floor','4F':'4th Floor','5F':'5th Floor'}
TARKOV={'train depot':{'1F','2F'},'Dome':{'1F','2F','3F','4F'}}
poly=lambda P: Polygon(P[0],P[1:]).buffer(0)
new=[]; skipped=[]
ex={'slabs':[],'walls':[],'dark':[],'flights':[],'stairs':[]}
for (n,fl),d in sorted(out.items()):
    if n in TARKOV and fl not in TARKOV[n]: skipped.append((n,fl)); continue
    sh=[P for P in d['slabs'] if poly(P).area>=4]
    if n=='extra':
        for k in ('slabs','walls','dark','flights'): ex[k]+=d[k] if k!='slabs' else sh
        continue
    new.append({'map':'reserve','names':[n],'floor':FL[fl],'whole':False,'box':BOX[n],'bare':True,'shapes':sh,'walls':d['walls'],'dark':d['dark'],'flights':d['flights']})
# the 2 buildings north of the train station: still from the Jindouz picture
osh,owl,ost=old[('north','1F')]
ex['slabs']+=osh; ex['walls']+=owl; ex['stairs']+=ost
pts=[p for P in ex['slabs'] for p in P[0]]
new.append({'map':'reserve','names':['outbuildings'],'floor':'Ground','whole':False,'always':True,'bare':True,
  'box':[min(p[0] for p in pts),min(p[1] for p in pts),max(p[0] for p in pts),max(p[1] for p in pts)],
  'shapes':ex['slabs'],'walls':ex['walls'],'dark':ex['dark'],'flights':ex['flights'],'stairs':ex['stairs']})
print('skipped',skipped)
h,ents,t=load()
REPL=set(BOX)|{'outbuildings'}
keep=[e for e in ents if not (e['map']=='reserve' and (set(e['names'])&REPL))]
print('removed',len(ents)-len(keep),'added',len(new))
rnd=lambda o: json.loads(json.dumps(o),parse_float=lambda s: round(float(s),2))
lines=[json.dumps(rnd(e),separators=(',',':')) for e in keep+new]
h=[l for l in h if 'redrawn straight' not in l and 'traced outlines were jagged' not in l]
i=next(k for k,l in enumerate(h) if l.startswith('// Reserve (the user, Dec 15): every chess'))
h[i:i+3]=["// Reserve (the user, Dec 15): every chess building, the Dome, the train depot and the small buildings around them",
"// follow his screenshots of a community map tool wall for wall (tools/reserve-tool-maps/plans.py): each wall is the",
"// picture's own wall pixels as straight rectangles, lined up on the game map by the buildings' outlines.",
"// bare: no outline stroke, so door gaps in the outer walls show; always: drawn without a picker; dark: rooms the",
"// map tool shades dark (closed or another level); flights: stair flights [ring, 'up' | 'down']."]
open('/home/claude/tarkov-friend/public/traced-floors.js','w').write('\n'.join(h)+'\n'+',\n'.join(lines)+'\n'+'\n'.join(t)+'\n')
for e in new: print(e['names'],e['floor'],len(e['shapes']),len(e['walls']),len(e['dark']),len(e['flights']))
