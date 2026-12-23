# Interchange mall floors from the user's map-tool screenshots -> public/traced-floors.js entries.
import sys, json, pickle
sys.path.insert(0,'/tmp/g3'); sys.path.insert(0,'/tmp/ic2')
from load import load
from ex import tog
N1={0:'IDEA Office',12:'WC',13:'WC',16:'WC',17:'WC',53:'WC',54:'WC',15:'Nortex|r',18:'Trend',20:'Mode7|r',22:'Books',23:'Dino Clothes|r',
 24:'TTS',25:'Emercom',26:'Kostin',27:'Bizarro',28:'Stars',29:'Spiel|r',30:'Voyage',32:'German',33:'Mantis',35:'Brutal Shop',36:'The National',
 37:'Telespot|r',39:'Cafe',40:"Revi's",41:'Adik',42:'Generic Shop',43:'Top Brand|r',44:'Sports',47:'Yushka|r',48:'Avokado',49:'Rasmussen',
 50:'Dom Mebeli',51:'Boots 4 Life|r',52:'Techno Spektr'}
N2={0:'Father & Sons',1:'WC',2:'WC',37:'WC',38:'WC',3:'Tarkovstar',4:'Eastland',6:'ARENA',7:'Tarzdrav',8:'Mebel TT MK',9:'Intourist',10:'Burger Spot',
 11:'FCK',12:'McDaniels',13:'Blincheg',14:'Pushkin',16:'jacob & jacob',17:'Tarducks Coffee',18:'Coffe Jay',19:'Sushi Huyushi',20:'Izbushka',
 21:'Underway',22:'Philly Cute',23:'Burger House',25:'Shiccos',26:'Sladushka',27:'Museum',28:'Papka James',29:'Papillon|r',30:'Figaro',
 31:'Na Svyazi',33:'Urban Clothes',34:'TechLight|r',35:'SARA',36:'Apteka',39:'FS'}
def names(f,N,extra=()):
    r=pickle.load(open(f'/tmp/ic2/{f}.pkl','rb')); g=tog(f); out=[]
    for i,(x0,y0,x1,y1) in enumerate(r['namebox']):
        if i not in N: continue
        t,_,rot=N[i].partition('|'); x,z=g((x0+x1)/2,(y0+y1)/2); out.append([t,x,z,1 if rot else 0])
    for t,px,py,rot in extra: x,z=g(px,py); out.append([t,x,z,rot])
    return out,r
n1,r1=names('f1',N1)
# KIBA and Pretty Lights share one name box; Peez's name sits on a dark shop
kb=pickle.load(open('/tmp/ic2/f1.pkl','rb'))['namebox'][38]; g1=tog('f1')
n1+= [['KIBA',*g1(kb[0]+(kb[2]-kb[0])*0.3,(kb[1]+kb[3])/2),0],['Pretty Lights',*g1(kb[0]+(kb[2]-kb[0])*0.8,(kb[1]+kb[3])/2),0],['Peez',*g1(171,1001),1]]
n2,r2=names('f2',N2)
BOX=[-222,-327,120,218]
def ent(floor,r,nm,stores):
    e={'map':'interchange','names':['mall'],'floor':floor,'whole':False,'box':BOX,'bare':True,'walkway':True,
       'shapes':r['slab'],'walls':r['walls'],'dark':r['dark'],'shops':r['shops'],'flights':r['flights'],'shopNames':nm}
    if stores: e['stores']=[[c,p] for c,k in (('#5b74b0','idea'),('#a8545b','goshan'),('#4f8a62','oli')) for p in r[k]]
    return e
p={'map':'interchange','names':['mall'],'floor':'Ground','whole':False,'box':BOX,'shapes':[],'walls':[],
   'flights':[[ring,'up'] for ring,k in r1['flights'] if k=='down']}
new=[p,ent('2nd Floor',r1,n1,True),ent('3rd Floor',r2,n2,False)]
h,ents,t=load()
keep=[e for e in ents if e['map']!='interchange']
rnd=lambda o: json.loads(json.dumps(o),parse_float=lambda s: round(float(s),2))
lines=[json.dumps(rnd(e),separators=(',',':'),ensure_ascii=False) for e in keep+new]
if not any(l.startswith('// Interchange (the user') for l in h):
    i=next(k for k,l in enumerate(h) if l.startswith('window.TRACED_FLOORS'))
    h[i:i]=["// Interchange (the user, Dec 15): the mall's 1F and 2F follow his screenshots of a community map tool (tools/interchange-tool-maps):",
            "// walkway: the floor is the walkway, shops are their own colour with their names (shopNames [name, x, z, turned]),",
            "// stores fill IDEA, Goshan and OLI; parking (Ground) shows the stairs that go up to the mall."]
open('/home/claude/tarkov-friend/public/traced-floors.js','w').write('\n'.join(h)+'\n'+',\n'.join(lines)+'\n'+'\n'.join(t)+'\n')
for e in new: print(e['floor'],{k:len(v) for k,v in e.items() if isinstance(v,list)})
