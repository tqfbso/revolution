"""Revolution II | City engineer. Blender 4.3.
Run from repository root: blender -b --factory-startup -t 2 -P art/figure.py

Each section is authored in millimetres relative to its own joint. Front is -Y.
The mirrored limbs are for the editable rest figure. The game instances each
arm and leg twice, so only one copy of each is exported.
"""
import math, os, sys, bpy
from math import sin, cos, pi, sqrt
from mathutils import Vector, Matrix, noise
sys.path.insert(0, os.path.abspath('art'))
from bake import bake

bpy.ops.wm.read_factory_settings(use_empty=True)
scene=bpy.context.scene
scene.unit_settings.system='METRIC'

materials={}
palette=[0x64664a,0x747256,0x515740,0x3e4739,0x827c59,0x555941]
fatigue=0x6b7152
olive=0x606348
web=0x8b866a
shadow=0x393c30
thread=0xa49b75
canvas=0x76735a
slate=0x363937
dark=0x242625
black=0x171918
leather=0x574939
dust=0x766853
metal=0x747665
brass=0xb29961
accent=0xa64c31
glass=0x233339
parts={}

def mat(rgb):
    if rgb not in materials:
        m=bpy.data.materials.new('Pigment %06x'%rgb)
        m.diffuse_color=[((rgb>>k&255)/255)**2.2 for k in (16,8,0)]+[1]
        if rgb==glass:
            m.metallic=.55
            m.roughness=.2
        else:
            m.roughness=.82
        materials[rgb]=m
    return materials[rgb]

def start(name,x,z):
    global part, origin, col
    part=name
    origin=Vector((x/1000,0,z/1000))
    col=bpy.data.collections.new(name.title())
    scene.collection.children.link(col)
    parts[name]=col

def mesh(name,verts,faces,c,smooth=True,camo=False):
    me=bpy.data.meshes.new(name)
    me.from_pydata([tuple(j/1000 for j in p) for p in verts],[],faces)
    me.update()
    colors=palette if camo else [c]
    for rgb in colors:me.materials.append(mat(rgb))
    for face in me.polygons:
        face.use_smooth=smooth
        if camo:
            p=face.center
            pos=Vector((p.x*16,p.y*16,p.z*22))
            f=noise.noise(pos)+.50*noise.noise(pos*2.1)+.19*noise.noise(pos*5.3)
            face.material_index=3 if f<-.50 else 2 if f<-.17 else 0 if f<.23 else 1 if f<.49 else 4
    o=bpy.data.objects.new(name,me)
    col.objects.link(o)
    o.location=origin
    o['part']=part
    o['origin']=list(origin)
    return o

def power(v,p):
    return math.copysign(abs(v)**p,v)

def loft(name,profile,c,n=20,sq=2,fold=0,camo=False,warp=None):
    verts=[]; faces=[]
    for j,row in enumerate(profile):
        z,w,d,y,x=(list(row)+[0,0])[:5]
        for k in range(n):
            a=k*pi*2/n
            b=fold*(sin(3*a+.017*z)+.51*cos(7*a+.105*z)+.22*sin(11*a-.067*z))
            p=(x+(w+b)*power(sin(a),2/sq),y-(d+b)*power(cos(a),2/sq),
               z+fold*(sin(2*a+.009*z)*1.5+.65*sin(4*a-.02*z)))
            verts.append(warp(*p,a,j) if warp else p)
            if j:
                i=(j-1)*n+k
                l=(j-1)*n+(k+1)%n
                faces.append((i,l,l+n,i+n))
    # Split the end caps for clean normals around exposed seams.
    for end in (0,len(profile)-1):
        i=len(verts)
        verts.extend(verts[end*n:(end+1)*n])
        faces.append(tuple(range(i,i+n)) if end else tuple(reversed(range(i,i+n))))
    return mesh(name,verts,faces,c,camo=camo)

def pad(name,x,y,z,w,d,h,c,r=3,roll=0,pitch=0,yaw=0,n=12):
    radius=min(r,min(w,d,h)*.38)
    q=Matrix.Rotation(yaw,3,'Z') @ Matrix.Rotation(roll,3,'Y') @ Matrix.Rotation(pitch,3,'X')
    def turn(px,py,pz,a,j):
        return q@Vector((px,py,pz))+Vector((x,y,z))
    W=w*.5; D=d*.5; H=h*.5
    return loft(name,[(-H,W-radius,D-radius),(-H+radius,W,D),(H-radius,W,D),(H,W-radius,D-radius)],c,n,6,warp=turn)

def cord(name,points,r,c,n=6):
    pts=list(map(Vector,points))
    verts=[];faces=[]
    for j,p in enumerate(pts):
        t=(pts[min(len(pts)-1,j+1)]-pts[max(0,j-1)]).normalized()
        if j==0:
            v=t.orthogonal().normalized()
        u=t.cross(v).normalized()
        v=u.cross(t).normalized()
        for k in range(n):
            a=2*pi*k/n
            verts.append(p+r*(cos(a)*v+sin(a)*u))
            if j:
                i=(j-1)*n+k;l=(j-1)*n+(k+1)%n
                faces.append((i,l,l+n,i+n))
    faces.extend([tuple(reversed(range(n))),tuple(range(len(verts)-n,len(verts)))])
    return mesh(name,verts,faces,c)

def stripe(name,x,y,z,w,h,c,roll=0,pitch=0):
    return pad(name,x,y,z,w,4,h,c,1,roll,pitch,n=8)

def badge(x,y,z,w,h,c):
    stripe('Twill patch',x,y,z,w,h,c)
    stripe('Reinforced border',x,y-2,z,w-4,h-4,shadow)

def arc(name,x,y,z,r,c,axis='Y',l=4,n=8):
    p=Vector((x,y,z));v=Vector((axis=='X',axis=='Y',axis=='Z'))*l*.5
    return cord(name,[p-v,p+v],r,c,n)

# Padded helmet, headset, smoked visor and soft face covering.
start('head',0,1440)
loft('Fitted hood',[(-18,52,56),(18,56,65),(45,62,74,-10),(70,70,88,-11),(102,77,95,-7),(140,78,98,-1),(174,80,98),(201,76,92),(237,52,66),(244,14,22)],slate,28,2.3,1.2)
loft('Shemagh',[(-8,69,78,2),(0,83,95,4),(10,79,94),(19,84,94),(33,74,86),(46,74,89,-5),(60,74,93,-9),(65,73,97,-10),(72,76,92,-9),(84,74,99,-10),(95,76,100,-12),(103,76,98,-9),(108,74,95,-8)],0x4c5140,28,2.25,2.6,
     warp=lambda x,y,z,a,j:(x,y-7*max(cos(a),0)**14*(j/12)+4*max(0,(j-8)/4)*max(cos(a),0)**6,z+9*sin(a+.22*j)))
for k in range(4):
    pts=[]
    for j in range(-8,9):
        a=j*.159
        pts.append((74*sin(a),-9-(96+k*2)*cos(a)-7*max(cos(a),0)**14,37+k*15+11*sin(a+k*.66)-6*cos(a*2)))
    cord('Cloth tuck',pts,1.6,0x666750,5)
def shell(x,y,z,a,j):
    return (x,y-8*max(0,cos(a))**5*(1-j/10),z+(15*cos(a)-6*cos(2*a))*max(0,1-j*.14))
loft('Helmet liner',[(142,105,123),(154,113,128),(172,108,125)],dark,32,2.2,warp=shell)
loft('Helmet cover',[(146,112,130),(154,115,133),(165,115,132),(177,113,129),(194,109,127),(210,105,122),(227,97,114),(241,86,102),(253,71,85),(262,54,65),(268,32,41),(270,8,9)],olive,32,2.12,.42,True,shell)
loft('Bound rim',[(144,113,132),(148,117,136),(156,118,138),(161,116,135)],shadow,32,2.2,warp=lambda x,y,z,a,j:shell(x,y,z,a,0))
for s in [-1,1]:
    cord('Helmet seam',[(s*67,-116,163),(s*68,-103,203),(s*60,-83,234),(s*50,-53,255),(s*42,0,267),(s*45,60,252),(s*60,97,215),(s*70,102,148)],1.75,web)
    pad('Visor strap',s*90,-38,127,15,103,33,black,4,yaw=s*.21)
    pad('Ear seal',s*92,1,104,36,85,107,black,13)
    pad('Earcup',s*105,0,106,31,74,92,shadow,13)
    pad('Earcup inset',s*119,1,106,8,53,62,olive,4)
    pad('Helmet side rail',s*111,2,174,9,106,20,slate,3)
    for y in [-38,-19,0,19,38]:arc('Rail hardware',s*116,y,174,3.7,metal,'X',4)
    cord('Articulated headset band',[(s*114,-29,165),(s*122,-28,122),(s*124,5,93),(s*121,35,122),(s*114,37,166)],2.4,metal)
    cord('Retainer strap',[(s*83,-49,142),(s*75,-55,90),(s*64,-61,54),(s*42,-73,28)],6.8,black)
    pad('Buckle',s*65,-62,56,17,11,15,metal,2,roll=s*.48)
    pad('Loop panel',s*98,19,210,9,66,35,shadow,2,roll=-s*.38)
    for j in range(4):
        pad('Velvet strip',s*(103-j*2),19,201+j*6,4,58,3,olive,1,roll=-s*.38,n=8)
pad('Brow plate',0,-128,193,46,15,46,dark,6,pitch=-.26)
pad('Brow recess',0,-137,193,29,9,31,metal,4,pitch=-.26)
pad('Brow inset',0,-141,193,19,6,20,black,2,pitch=-.26)
for s in [-1,1]:
    arc('Plate studs',17*s,-136,207,3,thread)
# Wrap lens follows a curved face, varying the baked reflection along its height.
for s in [-1,1]:
    def visor(t,u,offset=0):
        a=.015+1.23*t
        x=89*sin(a)
        y=-7-114*cos(a)-offset-4*sin(u*pi)
        low=84+21*max(0,1-t*3)**2+12*t**5
        high=148-12*t**3+3*sin(pi*t)
        return (s*x,y,low+(high-low)*u)
    verts=[];faces=[]
    colors=[0x141f22,0x162428,0x1d3035,0x324648,0x4c6365,0x6b8082,0x364645,0x213034]
    for j in range(9):
        for k in range(15):
            verts.append(visor(k/14,j/8))
            if k and j:
                i=j*15+k
                quad=(i-16,i-15,i,i-1)
                faces.append(quad if s>0 else quad[::-1])
    lens=mesh('Smoke lens',verts,faces,colors[0])
    for c in colors[1:]:lens.data.materials.append(mat(c))
    for p in lens.data.polygons:p.material_index=p.index//14
    curve=[visor(k/14,0) for k in range(15)]+[visor(1,j/5) for j in range(1,6)]+[visor(k/14,1) for k in range(13,-1,-1)]+[visor(0,j/5) for j in range(4,-1,-1)]
    cord('Goggle gasket',curve,6.7,black,8)
    cord('Rim catchlight',[visor(k/14,1,5) for k in range(1,13)],1.4,metal)
    cord('Lens glint',[visor(k/14,.68,1) for k in range(3,7)],1.1,0xd6dac7)
pad('Nosepiece',0,-123,125,14,12,37,dark,4)
cord('Headset cable',[(118,-18,91),(124,-49,73),(111,-97,62),(77,-123,65),(48,-130,68)],3,black)
pad('Mic foam',41,-131,68,33,19,19,black,8)

# Jacket, overvest, belt, front pockets and articulated shoulder straps.
start('torso',0,920)
loft('Combat blouse',[(-49,118,91),(-27,142,107),(0,159,116),(47,168,116),(63,159,109),(80,166,116),(119,153,103),(145,161,105),(188,151,106),(230,157,111),(276,167,114),(314,180,118),(345,183,120),(388,193,117),(425,201,108),(464,193,101),(487,159,92),(510,103,81),(520,66,67)],fatigue,24,2.4,3.7,True)
loft('Collar binding',[(469,91,92),(490,109,97),(501,105,101),(512,108,95),(522,92,84),(530,82,76)],shadow,24,2,2)
loft('Pack frame',[(155,138,121),(180,165,138),(239,172,143),(304,178,145),(372,181,143),(414,166,133),(458,117,113)],olive,20,2.85)
loft('Load belt',[(68,162,114),(75,177,126),(116,175,121),(125,162,116)],shadow,24,2.6)
pad('Belt adjuster',0,-128,96,79,16,39,black,4)
pad('Buckle face',0,-138,96,46,7,26,metal,4)
for z in [82,110]:
    stripe('Bound belt edge',0,-138,z,58,3,shadow)
for s in [-1,1]:
    for k in range(2):
        pad('Belt loop',s*(56+k*53),-123+k*11,95,22,13,46,web,2,yaw=s*.23)
    for z,c in [(88,shadow),(108,web)]:
        pad('Hip bag',s*165,-36,z,64,113,105,c,12)
    pad('Side closure',s*165,-41,146,68,118,35,olive,7)
    pad('Web toggle',s*166,-102,123,14,7,58,web,2)
    pad('Shoulder yoke',s*117,-77,442,53,62,138,olive,10,roll=s*.24,pitch=-.42)
    cord('Padded shoulder harness',[(s*117,-136,352),(s*130,-116,421),(s*136,-86,473),(s*126,-29,495),(s*115,27,491),(s*108,99,440)],21,shadow,10)
    cord('Harness piping',[(s*118,-155,353),(s*128,-135,421),(s*134,-102,483),(s*126,-30,514),(s*113,32,512),(s*110,113,449)],6,web)
    pad('Harness link',s*122,-146,395,53,19,35,dark,5,roll=s*.11,pitch=-.34)
    for k in [-1,1]:pad('Harness lug',s*121,-159,394+k*9,35,6,5,metal,1,roll=s*.11,pitch=-.34,n=8)
pad('Front carrier',0,-134,301,288,47,272,canvas,14)
for z in [173,204,235,266,297,328,359,390,421]:
    stripe('Webbing row',0,-159,z,260,18,olive)
    for x in [-105,-70,-35,0,35,70,105]:
        stripe('Bartack',x,-162,z,3,18,shadow)
badge(-23,-165,392,150,39,web)
for k in [-1,1]:stripe('Recognition stripe',-59+k*8,-171,392,9,23,thread,-.3)
for j in range(4):stripe('Unit tab',-22+16*j,-171,392,9,12,canvas)
badge(86,-165,393,49,40,olive)
stripe('Medic patch',86,-170,393,26,8,thread)
stripe('Medic patch',86,-171,393,8,26,thread)
for k in [-1,0,1]:
    x=k*92;y=-188+abs(k)*3
    pad('Storage pocket',x,y,236,88,67,141,shadow,10)
    pad('Bellows',x,y-10,235,82,59,132,canvas,8)
    pad('Folded flap',x,y-37,274,85,19,57,olive,5)
    stripe('Flap stitch',x,y-48,253,72,3,web)
    stripe('Fastener',x,y-49,226,18,61,shadow)
    arc('Snap',x,y-52,243,5,brass)
    for j in [-1,1]:stripe('Hem',x+j*34,y-42,213,3,74,web)
cord('Braided lead',[(130,-135,450),(144,-144,425),(147,-154,384),(151,-157,346),(152,-162,286),(132,-166,239)],4.2,dark)
pad('Chest comms switch',136,-168,329,35,26,55,dark,4,roll=-.17)
arc('Push button',136,-183,331,11,shadow,l=7)
pad('Egress tab',-121,-160,337,33,12,48,dark,3)
pad('Egress ribbon',-121,-168,331,18,7,26,accent,2)
pad('Daypack body',0,207,318,292,171,360,shadow,32)
pad('Pack cover',0,248,324,271,112,320,olive,25)
pad('Pack lower compartment',0,288,226,238,86,143,canvas,18)
pad('Pack upper compartment',0,284,390,238,70,148,canvas,14)
pad('Top flap',0,242,460,283,184,71,olive,16)
for j in [190,226,262,353,392,430]:
    pad('Rear webbing',0,333,j,146,9,17,olive,2)
    for x in [-51,-17,17,51]:
        pad('Rear tacking',x,338,j,3,3,17,shadow,1,n=8)
for s in [-1,1]:
    pad('Pack edge pouch',s*147,214,262,57,104,171,canvas,15)
    pad('Pack compression strap',s*85,335,320,26,10,310,shadow,2)
    for j in [259,385]:pad('Pack buckle',s*85,342,j,35,11,27,dark,2)
    pad('Shoulder seam',s*106,134,454,49,99,45,web,10)

# Sleeve and forearm with articulated gloves. Each limb is repeated on the other side.
start('upper',200,1380)
loft('Sleeve',[(-326,33,40),(-307,49,56),(-288,55,62),(-273,59,65),(-265,57,64),(-253,65,70),(-232,59,69),(-216,66,70),(-192,62,70),(-170,68,73),(-151,64,70),(-136,70,76),(-124,68,75),(-109,73,80),(-91,75,85),(-67,81,88),(-39,85,91),(-8,77,87),(18,73,79,0,-5),(35,63,69,0,-9),(47,47,54,0,-17),(54,29,35,0,-23),(55,9,14,0,-29)],fatigue,21,2.1,3.2,True)
for s in [-1,1]:
    pad('Sleeve pocket',s*67,5,-116,28,116,129,olive,10,roll=-s*.07)
    pad('Sleeve pocket flap',s*79,4,-76,13,118,48,web,5)
    pad('Loop field',s*83,3,-115,7,85,69,slate,2)
    for k in range(2):pad('Recognition chevron',s*88,-21+k*13,-111,4,8,47,thread,1,pitch=-.36,n=8)
    pad('Recognition mark',s*88,17,-108,4,17,21,accent,1,n=8)
loft('Cuff reinforcement',[(-292,54,60),(-283,59,66),(-274,59,66),(-269,53,62)],shadow,16,fold=1)

start('fore',200,1090)
loft('Forearm',[(-261,33,35),(-244,42,45),(-232,45,49),(-217,46,53),(-202,51,55),(-186,45,53),(-166,52,57),(-144,49,58),(-118,55,61),(-86,61,66),(-65,63,70),(-26,62,67),(-8,58,63),(12,50,59),(30,33,41)],fatigue,18,2.1,2.3,True)
loft('Cuff band',[(-251,41,44),(-248,48,50),(-222,49,50),(-215,44,47)],olive,16,2.35,1)
pad('Cuff tab',0,-50,-233,61,10,22,shadow,3)
loft('Gloved palm',[(-335,23,31),(-318,31,44),(-290,32,45),(-273,29,42),(-255,28,36),(-244,34,40)],slate,14,2.5)
for s in [-1,1]:
    pad('Hand reinforcement',s*25,-1,-303,18,66,44,dark,7)
for k in range(4):
    y=-31+20*k
    pad('Curved finger',0,y,-336,50,19,43-2*k,dark,7,roll=.15)
    pad('Finger grip',-7,y,-352,37,17,19-1*k,slate,5,roll=-.18)
    for s in [-1,1]:pad('Knuckle',s*28,y,-317,16,16,20,shadow,4)
pad('Thumb',-19,-36,-299,31,26,61,dark,9,roll=.5,pitch=.24)

start('thigh',90,920)
loft('Fatigues',[(-469,42,43),(-455,55,57),(-430,64,64),(-405,66,69),(-389,70,74),(-361,68,69),(-345,75,73),(-319,74,75),(-288,74,80),(-256,77,83),(-241,80,86),(-228,73,79),(-217,76,84),(-205,82,91),(-194,79,86),(-178,81,91),(-155,83,90),(-123,81,92),(-110,86,97),(-100,84,94),(-91,89,98),(-72,87,103),(-57,90,108),(-25,87,101),(0,85,97),(26,73,82),(49,53,66)],fatigue,22,2.2,3,True)
pad('Cargo pocket',0,-80,-229,124,45,143,olive,8,pitch=.07)
pad('Cargo bellows',0,-93,-225,112,35,123,canvas,8,pitch=.07)
pad('Cargo flap',0,-108,-182,123,16,47,olive,4)
stripe('Pocket seam',0,-118,-199,108,3,thread)
for x in [-38,38]:arc('Snap',x,-119,-184,5,metal)
for s in [-1,1]:stripe('Pleat',s*16,-114,-245,6,69,web)
loft('Upper knee binding',[(-399,64,67),(-395,72,72),(-369,74,76),(-365,68,71)],shadow,18,2.2)

start('shin',90,480)
loft('Gaiters',[(-354,42,45),(-330,49,53),(-314,57,58),(-286,57,65),(-275,61,62),(-258,55,61),(-243,62,67),(-225,55,63),(-204,59,70,4),(-173,64,71,6),(-162,59,69,8),(-151,63,71,10),(-144,65,76,9),(-115,64,76,8),(-86,65,71,5),(-51,63,67),(-30,58,63),(-11,67,67),(18,62,67),(45,39,42)],fatigue,18,2.2,2.9,True)
loft('Lower knee binding',[(-104,61,68),(-99,69,77),(-79,70,78),(-73,65,71)],shadow,18,2.2)
pad('Knee cushion',0,-53,-17,132,59,149,slate,22)
pad('Knee cap',0,-76,-15,123,35,122,olive,15)
for z in [-41,-16,9]:
    pad('Raised rib',0,-95,z,86,7,10,web,3)
for s in [-1,1]:
    for z in [19,-52]:arc('Guard rivet',s*49,-92,z,5,shadow)
loft('Boot upper',[(-470,55,121,-44),(-457,63,131,-48),(-439,64,132,-49),(-420,62,125,-48),(-406,59,112,-38),(-387,58,84,-19),(-370,58,75,-11),(-345,56,69,-3),(-330,59,73,-2),(-313,55,69),(-289,58,64)],leather,22,3.1,1.4)
loft('Tread',[(-477,62,129,-49),(-471,67,139,-50),(-451,68,140,-50),(-445,66,138,-50)],dark,22,3.3)
loft('Welt',[(-453,66,136,-50),(-448,69,140,-50),(-441,68,139,-50),(-438,65,138,-50)],dust,22,3.3)
for k in range(9):
    pad('Lug',0,-159+27*k,-473,119 if k in (0,8) else 132,17,14,dark,3,n=8)
loft('Boot collar',[(-316,56,66),(-307,63,71),(-285,62,70),(-279,56,67)],dust,18,2.2)
pad('Tongue',0,-75,-362,70,27,126,leather,8,pitch=-.35)
for j in range(5):
    y=-103+7*j
    z=-397+j*19
    for s in [-1,1]:
        arc('Eyelet',s*33,y,z,5,metal)
        cord('Lace',[(s*33,y-2,z),(-s*33,y+4,z+17)],2,0xa3967d,5)

# Include a mirrored preview of each limb in the editable file.
for key in ['thigh','shin','upper','fore']:
    preview=bpy.data.collections.new('Paired '+key)
    scene.collection.children.link(preview)
    for source in parts[key].objects:
        clone=source.copy()
        preview.objects.link(clone)
        clone.location.x*=-1
        clone.scale.x=-1
        del clone['part']

scene['character']='Vesper urban engineer'
scene['units']='Metres, upright Z, forward -Y'
bpy.context.view_layer.update()
# Precompute small-scale contact shadows for the engine. Cosine weighting and
# a short ray limit keep this independent of the direction of the scene light.
from mathutils.bvhtree import BVHTree
from functools import lru_cache
cloud=[]
triangles=[]
for o in scene.objects:
    if 'part' not in o:continue
    first=len(cloud)
    cloud.extend([o.matrix_world@v.co for v in o.data.vertices])
    triangles.extend([tuple(first+i for i in p.vertices) for p in o.data.polygons])
tree=BVHTree.FromPolygons(cloud,triangles)
samples=[]
for i in range(16):
    a=i*2.399963
    radius=sqrt((i+.5)/16)
    samples.append((radius*cos(a),radius*sin(a),sqrt(1-radius*radius)))

@lru_cache(None)
def contact(x,y,z,nx,ny,nz):
    n=Vector((nx,ny,nz))
    u=n.orthogonal().normalized()
    v=n.cross(u)
    start=Vector((x,y,z))+.00065*n
    blocked=0
    for a,b,c in samples:
        dist=tree.ray_cast(start,u*a+v*b+n*c,.064)[3]
        if dist is not None:blocked+=1-sqrt(dist/.064)
    return 1-.45*blocked/len(samples)

def shade(o,p,n,rgb):
    point=p+Vector(o['origin'])
    factor=contact(*point,*n)
    if o.name.startswith(('Sleeve','Combat blouse','Fatigues','Gaiters','Helmet cover','Forearm')):
        # A shared 3D field continues across cuffs and pocket edges.
        patch=noise.noise(point*17)+.55*noise.noise(point*34)+.22*noise.noise(point*74)
        f=max(0,min(1,(patch+.48)))
        rgb=[.3*c+.7*(low+f*(high-low)) for c,low,high in zip(rgb,(57,62,47),(133,129,96))]
    if o.name.startswith('Smoke lens'):
        t=min(1,max(0,(p.z-.088)/.068))
        f=.22+.43*t+.48*math.exp(-((t-.61)*9)**2)
        rgb=[94*f,123*f,133*f]
        factor=max(.86,factor)
    return tuple(max(1,min(255,round(c*factor))) for c in rgb)

bake('src/client/figure.mesh',shade)
bpy.context.preferences.filepaths.save_version=0
bpy.ops.wm.save_as_mainfile(filepath=os.path.abspath('art/Figure.blend'),compress=True)
