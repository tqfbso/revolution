"""Custom roadside utility truck. Run blender -b -t 2 --factory-startup -P art/utility.py"""
import bpy, os, sys, math
from math import sin, cos, pi
sys.path.insert(0,os.path.abspath('art'))
from bake import bake
bpy.ops.wm.read_factory_settings(use_empty=True)
cache={}
def finish(o,label,c,bevel=0):
    o.name=label
    if c not in cache:
        m=bpy.data.materials.new('%06x'%c)
        m.diffuse_color=[((c>>i&255)/255)**2.2 for i in (16,8,0)]+[1]
        cache[c]=m
    o.data.materials.append(cache[c])
    if bevel:
        mod=o.modifiers.new('Rolled edge','BEVEL')
        mod.width=bevel
        mod.segments=2
        mod.harden_normals=True
    o['part']='truck'
    o['origin']=[0,0,0]
    return o
def box(label,x,y,z,w,h,d,c,r=.006,a=0,b=0):
    bpy.ops.mesh.primitive_cube_add(size=1, location=(x,-z,y))
    o=bpy.context.object
    for v in o.data.vertices:
        v.co.x*=w;v.co.y*=d;v.co.z*=h
    o.rotation_euler=(a,b,0)
    return finish(o,label,c,r)
def cyl(label,x,y,z,r,d,c,axis=0,n=24):
    bpy.ops.mesh.primitive_cylinder_add(vertices=n,radius=r,depth=d,location=(x,-z,y),rotation=(0,pi/2,0) if axis==0 else (pi/2,0,0) if axis==2 else (0,0,0))
    return finish(bpy.context.object,label,c,min(d*.1,.008))
cream=0xe1d7b6
iron=0x383b39
paint=0xb34925
red=0x932e1b
rubber=0x16191b
ash=0x4c5151
bright=0xa7a797
glass=0x20333a
amber=0xfaa42e
for side in [-1,1]:
    box('Chassis',side*.57,.58,0,.16,.24,5.25,iron)
for z in [-1.55,1.73]:
    cyl('Axle',0,.47,z,.108,1.94,iron)
    for s in [-1,1]:
        x=.905*s
        cyl('Tyre',x,.47,z,.462,.307,rubber,n=40)
        for k in range(30):
            a=k*pi/15
            box('Tread',x,.47+.454*cos(a),z-.454*sin(a),.318,.04,.062,0x202220,0,a)
        for i,(r,c) in enumerate([(.398,0x202123),(.326,rubber),(.302,bright),(.271,iron),(.214,0x82817a),(.12,ash),(.084,iron)]):
            cyl('Wheel',x+s*(.156+.009*i),.47,z,r,.021,c)
        for k in range(8):
            a=k*pi/4
            cyl('Nut',x+.22*s,.47+.152*cos(a),z+.152*sin(a),.018,.03,bright,n=6)
            cyl('Recess',x+.196*s,.47+.24*cos(a),z+.24*sin(a),.026,.017,rubber,n=10)
box('Cab',0,1.289,1.826,2.12,.672,1.817,paint,.072)
box('Front valance',0,.796,2.504,2.1,.556,.469,red,.046)
box('Windscreen',0,2.027,1.782,2.075,.862,1.705,glass,.085,.096)
box('Roof',0,2.487,1.704,2.183,.187,1.868,cream,.075)
box('Drip rail',0,2.42,1.72,2.209,.041,1.921,iron)
box('Centre pillar',0,2.016,2.65,.048,.85,.08,cream,.012,.11)
box('Bumper',0,.602,2.818,2.263,.208,.212,ash,.043)
box('Bumper strip',0,.625,2.935,2.197,.066,.035,rubber)
box('Intake',0,1.084,2.751,1.264,.6,.06,rubber,.053)
for i in range(8):
    box('Louvre',0,.85+i*.068,2.789,1.18,.024,.039,ash)
box('Badge',0,1.22,2.823,.34,.109,.044,cream)
box('Number',0,.683,2.946,.484,.112,.033,0xe0c984)
for i in range(7):box('Type',(i-3)*.054,.687,2.969,.015+(i%2)*.01,.065,.021,iron,0)
for s in [-1,1]:
    box('A pillar',s*1.015,2.011,2.605,.088,.864,.117,cream,.025,.1)
    box('B pillar',s*1.01,2.011,1.038,.121,.885,.178,cream,.017)
    box('Quarterlight',s*1.041,2.02,2.25,.04,.787,.048,iron)
    box('Door',s*1.059,1.318,1.828,.053,.577,1.408,0xc14c20,.018)
    box('Coach stripe',s*1.089,1.462,1.821,.016,.086,1.38,cream)
    box('Latch',s*1.108,1.519,1.269,.061,.061,.219,iron)
    box('Lower step',s*.99,.495,1.059,.31,.098,.42,iron)
    box('Upper step',s*.99,.76,1.059,.31,.098,.42,ash)
    box('Mirror arm',s*1.168,1.8,2.47,.315,.027,.037,iron)
    box('Mirror',s*1.303,1.988,2.474,.147,.351,.112,iron,.035)
    box('Mirror glass',s*1.303,1.988,2.411,.136,.32,.017,bright)
    box('Wiper arm',s*.48,1.723,2.724,.653,.024,.033,iron,.005,0,-.136)
    for j in range(2):
        box('Wheel arch',s*.978,1.009,1.73,.326,.126,1.106,iron,.044)
        box('Wheel apron',s*.978,.835,1.73+(j-.5)*1.052,.327,.337,.09,iron,.016,(j-.5)*.5)
    box('Headlight surround',s*.836,1.016,2.756,.39,.51,.096,iron,.035)
    for j,(c,r) in enumerate([(bright,.163),(rubber,.14),(0xe0d4ac,.128)]):
        cyl('Lens',s*.836,1.081,2.813+j*.017,r,.024,c,2)
    box('Indicator',s*.836,.848,2.822,.268,.076,.051,amber)
    cyl('Beacon plinth',s*.803,2.59,1.725,.115,.056,iron,1)
    cyl('Beacon',s*.803,2.69,1.725,.09,.16,amber,1)
    box('Tool locker',s*.786,.63,-.257,.47,.534,1.35,ash,.026)
    box('Tread plate',s*1.024,.63,-.257,.048,.441,1.24,bright)
    box('Latch',s*1.059,.7,-.257,.053,.046,.193,iron)
    box('Mud flap',s*.87,.592,-2.109,.494,.699,.056,rubber)
box('Service body',0,1.507,-1.001,2.13,1.04,3.62,cream,.038)
box('Rain gutter',0,2.071,-1.001,2.21,.09,3.685,iron)
box('Rear bumper',0,.743,-2.754,2.163,.212,.213,ash)
for s in [-1,1]:
    box('Marker',s*.832,.755,-2.87,.368,.109,.05,red)
    box('Rear door',s*.515,1.53,-2.831,.957,.879,.051,stone:=0xa59f8e)
    for i in range(3):
        z=-2.168+i*1.176
        box('Shutter surround',1.075*s,1.509,z,.028,.891,1.103,iron)
        for j in range(12):
            box('Rolling shutter',1.102*s,1.142+j*.067,z,.032,.061,1.043,bright if j!=3 else paint,.003)
        box('Lock',1.137*s,1.268,z,.062,.056,.224,iron)
    for z in [-2.41,-.81,.58]:
        box('Rack upright',s*.91,2.211,z,.081,.276,.09,iron)
        box('Crossrail',0,2.304,z,1.859,.074,.081,iron)
    box('Ladder rail',.42+s*.323,2.411,-.576,.061,.124,4.49,bright)
    cyl('Conduit',-.54+s*.115,2.446,-.426,.112,4.18,0x6d7270,2)
for i in range(15):box('Rung',.42,2.4,-2.63+i*.29,.652,.059,.06,bright)
for i in range(5):box('Roof seam',(i-2)*.316,2.583,1.69,.08,.02,1.393,cream)
bake('src/client/utility.mesh')
bpy.ops.wm.save_as_mainfile(filepath=os.path.abspath('art/Utility.blend'),compress=True)
