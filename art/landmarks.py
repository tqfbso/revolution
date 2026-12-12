"""Build the three modular buildings and bake their fracture islands. Run from repo root.
blender -b --factory-startup -t 2 --python art/landmarks.py
"""
import bpy, json, math, os
from math import cos,sin,pi
from mathutils import Matrix, Vector
bpy.ops.wm.read_factory_settings(use_empty=True)
materials={}
def material(rgb):
    if rgb not in materials:
        m=bpy.data.materials.new('%06x'%rgb)
        m.diffuse_color=[((rgb>>n&255)/255)**2.2 for n in (16,8,0)]+[1]
        materials[rgb]=m
    return materials[rgb]
def start(name,offset):
    global collection,origin
    origin=offset
    collection=bpy.data.collections.new(name)
    bpy.context.scene.collection.children.link(collection)
def mesh(label,pts,faces,color,detail=0):
    data=bpy.data.meshes.new(label)
    data.from_pydata(pts,[],faces)
    data.update()
    o=bpy.data.objects.new(label,data)
    collection.objects.link(o)
    o.location.x=origin
    data.materials.append(material(color))
    o['ink']=color
    o['detail']=detail
    return o
def box(name,x,y,z,w,d,h,color,detail=0,tilt=0,roll=0,spin=0):
    rotation=Matrix.Rotation(tilt,3,'Y') @ Matrix.Rotation(roll,3,'X') @ Matrix.Rotation(spin,3,'Z')
    pts=[rotation@Vector((i*w/2,j*d/2,k*h/2))+Vector((x,y,z)) for k in (-1,1) for i,j in ((-1,-1),(1,-1),(1,1),(-1,1))]
    mesh(name,pts,[(3,2,1,0),(4,5,6,7)]+[(a,(a+1)%4,(a+1)%4+4,a+4) for a in range(4)],color,detail)
def roundel(name,x,y,z,r,h,color,front=False,top=None,n=24):
    pts=[]
    for side,rad in [(-1,r),(1,r if top is None else top)]:
        for j in range(n):
            a=2*pi*j/n
            u,v,t=rad*cos(a),rad*sin(a),side*h/2
            pts.append((x+u,y-t,z+v) if front else (x+u,y+v,z+t))
    mesh(name,pts,[tuple(reversed(range(n))),tuple(range(n,n*2))]+[(a,(a+1)%n,(a+1)%n+n,a+n) for a in range(n)],color)
sand,cream,coal,steel,copper,brass,brick,glass,lit,red=0xc4ae91,0xf3dfb9,0x242e37,0x455763,0x417e75,0xdba854,0x924431,0x244555,0xffc775,0xeb4c39
def shell(count,w,d,tint):
    for f in range(count):
        for i in range(4):
            for j in range(3):
                x=(i-1.5)*w/4
                y=(j-1)*d/3
                box('Floor plate',x,y,3*f+.13,w/4,d/3,.26,coal)
                box('Pier',x,y,3*f+1.5,.44,.44,3,steel,1)
                if i in (0,3) or j in (0,2):
                    box('Spandrel',x,y,3*f+2.85,w/4+.25,d/3+.25,.3,tint)
                if f==count-1:box('Roof slab',x,y,3*count+.09,w/4,d/3,.18,steel)
        for side in [-1,1]:
            for k in range(10):
                x=(k-4.5)*w/10
                box('Bay',x,side*(d/2-.19),3*f+1.48,w/10,.36,2.6,tint)
                box('Transom',x,side*(d/2+.012),3*f+1.46,w/10*.71,.08,1.82,lit if (k*11+f*7)%17==2 else glass)
                box('Frame',x,side*(d/2+.08),3*f+1.5,.07,.1,1.86,steel,1)
            for k in range(6):
                y=(k-2.5)*d/6
                box('End wall',side*(w/2-.18),y,3*f+1.5,.36,d/6,2.65,tint)
                box('End glazing',side*(w/2+.02),y,3*f+1.45,.09,d/6*.67,1.8,glass)
def plant(z):
    for k in range(3):
        box('Chiller',-7+k*2.5,3,z+.65,2,2,1,0x9ea7a3)
        roundel('Fan',-7+k*2.5,3,z+1.19,.72,.1,coal,n=12)
        for j in range(5):box('Grille',-7+k*2.5,2.6+j*.2,z+1.26,1.15,.045,.04,cream,1)

start('01 • Meridian Exchange',0)
shell(3,22,14,sand)
for s in [-1,1]:
    for k in range(-5,6):
        x=k*2.08
        box('Fluted pilaster',x,s*7.25,4.5,.46,.52,8.98,cream)
        box('Capital',x,s*7.25,8.42,.75,.78,.48,brass,1)
        box('Sockle',x,s*7.25,.63,.72,.82,1.23,steel)
    for j in range(4):
        box('Crown',-8.4+5.6*j,s*7.28,9.24,5.62,.94,.66,cream)
        box('Copper trim',-8.4+5.6*j,s*7.28,9.66,5.64,1.08,.24,copper)
    for j in range(3):box('Steps',0,s*(7.35+.5*j),.3-.1*j,7+j,.58,.6-.2*j,sand)
    for k in (-1,1):box('Wing roof',k*7,s*3.5,9.4,8,6.9,.64,copper)
for z,w,h,col in [(10,6.4,1.6,cream),(11,5.75,.52,brass),(13.4,5,4.4,sand),(15.7,5.7,.52,cream)]:
    box('Clock stage',0,0,z,w,w,h,col)
for k in (-1,1):
    roundel('Clock bezel',0,2.54*k,13.3,1.96,.27,coal,True)
    roundel('Enamel face',0,2.71*k,13.3,1.69,.14,cream,True)
    for j in range(12):
        a=j*pi/6
        box('Hour marker',1.38*sin(a),2.81*k,13.3+1.38*cos(a),.12,.11,.36,coal,1,tilt=a)
    for a,r in [(-.92,.5),(.95,.68)]:box('Clock hand',r*sin(a),2.88*k,13.3+r*cos(a),.12,.09,2*r,coal,tilt=a)
for j in range(6):
    roundel('Verdigris dome',0,0,16.22+j*.44,2.55*cos(j*pi/12),.45,copper,top=2.55*cos((j+1)*pi/12))
roundel('Finial',0,0,19.5,.21,2,brass,top=.02)

start('02 • Union Terminal',34)
shell(2,22,14,brick)
for s in (-1,1):
    for i in range(-4,5):
        box('Lintel',i*2.42,s*7.12,5.92,2.44,.6,.54,cream)
        box('Awning',i*2.42,s*7.88,3,2.46,2.1,.23,copper,roll=s*.12)
        box('Canopy stay',i*2.42,s*8.68,1.39,.15,.15,2.8,coal)
    for k in (-1,1):
        box('Corner tower',k*10,s*6.2,3.65,2.8,2.65,7.3,brick)
        box('Cap',k*10,s*6.2,7.5,3.2,3,.48,cream)
        roundel('Cupola',k*10,s*6.2,8.4,1.98,1.35,copper,top=.41,n=4)
for bay in [-1,1]:
    for i in range(14):
        a=(i-6.5)*pi/14
        x=bay*5.4+5.31*sin(a)
        z=6.1+5.31*cos(a)
        for j in range(4):
            box('Vault pane',x,5.1-j*3.4,z,1.21,3.38,.19,0x66959d if i%3 else glass,tilt=a)
            box('Standing seam',x,5.1-j*3.4,z+.13,.07,3.42,.09,copper,1,tilt=a)
        for j in range(5):box('Vault rib',x,6.8-j*3.4,z+.12,1.28,.25,.39,coal,tilt=a)
    for s in [-1,1]:
        for i in range(-7,8):
            h=(5.2**2-(i*.685)**2)**.5
            box('Fanlight',bay*5.4+i*.685,s*6.8,6+h/2,.63,.17,h,lit if i%3 else glass)
            box('Mullion',bay*5.4+i*.685+.32,s*6.95,6+h/2,.075,.17,h,coal,1)
start('03 • Pearl Hotel',68)
shell(7,21,13,0x73928e)
for s in [-1,1]:
    for k in range(7):
        for i in range(4):
            x=-7.88+i*5.25
            box('Balcony',x,s*7,3*k+.35,5.18,1.62,.26,cream)
            box('Balustrade',x,s*7.71,3*k+.92,5,.15,.98,copper if k%2 else glass)
            box('Handrail',x,s*7.71,3*k+1.43,5.14,.16,.1,cream,1)
            if (i+k)%3==0:box('Compressor',x-1.5,s*7.86,k*3+.96,1.03,.5,.64,0xa7b3b4,1)
    for k in range(3):
        box('Stair core',9,s*7,3.5+k*7,2.4,2.2,7,coal)
        box('Neon ribbon',8,s*8.15,3.5+k*7,.2,.2,7,red)
    for j,letter in enumerate(['H','O','T','E','L']):
        height=17-j*2.45
        segments={'H':'lrc','O':'lrtb','T':'tm','E':'ltcb','L':'lb'}[letter]
        for seg in segments:
            x={'l':-.6,'r':.6}.get(seg,0)
            v={'t':.91,'b':-.91}.get(seg,0)
            box('Hotel neon',9+x,s*8.19,height+v,1.36 if seg in 'tbc' else .16,.14,.16 if seg in 'tbc' else 1.95,lit)
    for j in range(4):box('Cornice',-8.1+5.4*j,s*7,21.28,5.41,2.3,.49,red)
plant(21.3)
roundel('Tank',5,2,23,1.95,3.5,steel)
for k in range(4):roundel('Hoop',5,2,21.8+.8*k,2,.11,cream)
roundel('Aerial',-6,-3,24.1,.16,6,steel,top=.04)
# Each mesh remains a separate editable object. Quantise in local space, Y up.
assets=[]
polygons=[]
for col in bpy.data.collections:
    pieces=[]
    for obj in col.objects:
        data=obj.data
        pts=[a for v in data.vertices for a in (round(v.co.x*1000),round(v.co.z*1000),round(-v.co.y*1000))]
        faces=[a for p in data.polygons for a in (len(p.vertices),*p.vertices)]
        if faces not in polygons: polygons.append(faces)
        pieces.append([obj['ink'],obj['detail'],pts,polygons.index(faces)])
    assets.append(pieces)
    print(col.name,len(pieces))
with open('src/client/landmarks.json','w') as f:json.dump(dict(models=assets,polygons=polygons),f,separators=(',',':'))
bpy.ops.wm.save_as_mainfile(filepath=os.path.abspath('art/City.blend'),compress=True)
