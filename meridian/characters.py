source=open('art/figure.py').read()
exec(source[:source.index('# Padded helmet')])
def save(name):
    bpy.context.view_layer.update()
    exec(source[source.index('# Precompute'):source.index("bake('src/client")],globals())
    bake('meridian/'+name+'.mesh',shade)
    for o in list(scene.objects):
        if 'part' not in o:continue
        size=sorted(o.dimensions)
        if size[2]<.047 or size[1]<.012 and not o.name.startswith(('Insignia','Brow','Zip','Thread')):
            bpy.data.objects.remove(o,do_unlink=True);continue
        mod=o.modifiers.new('distant','DECIMATE')
        mod.ratio=.20
    bpy.context.view_layer.update()
    bake('meridian/'+name+'Low.mesh',shade)
exec(source[source.index('# Padded helmet'):source.index('# Include a mirrored')])
mark=0xfff5ea
mat(mark)['finish']=1
for name,z in [('upper',1380),('head',1440),('torso',920)]:
    part=name;origin=Vector((.2 if name=='upper' else 0,0,z/1e3));col=parts[name]
    if name=='upper':
        loft('Insignia sleeve',[(-224,67,72),(-221,70,74),(-177,73,78),(-173,69,75)],mark,20,2.25,1)
    if name=='head':
        loft('Insignia helmet',[(163,118,138),(166,119,138),(189,114,134),(191,111,130)],mark,32,2.1,warp=lambda x,y,z,a,j:shell(x,y,z,a,2))
    if name=='torso':
        pad('Insignia back',0,342,382,132,5,49,mark)
        pad('Insignia front',-19,-174,393,97,6,31,mark)
        stripe('Thread',0,346,382,85,9,thread)
save('patrol')
bpy.ops.wm.read_factory_settings(use_empty=True)
scene=bpy.context.scene
materials={};parts={}
wool=0xe3e0de
skin=0xeeb88b
hair=0x3a2821
denim=0x445464
hem=0x313a45
for i,c in enumerate([wool,skin,hair,denim]):mat(c)['finish']=2+i
start('head',0,1440)
loft('Neck',[(-35,60,60),(30,52,61),(102,53,62)],skin,16)
loft('Face',[(48,22,23,-66),(54,35,33,-60),(66,52,55,-37),(87,64,75,-16),(103,69,87,-6),(123,74,95,1),(140,73,87,1),(154,73,92,1),(178,75,93,2),(204,67,86,4),(228,51,69,7),(240,16,24,9)],skin,24,2.35,warp=lambda x,y,z,a,j:(x,y+max(cos(a),0)**4*(min(abs(x),40)*.23),z))
loft('Nose',[(100,10,10,-87),(107,15,15,-90),(112,11,17,-93),(122,8,12,-91),(148,6,9,-86)],skin,12)
for s in [-1,1]:
    pad('Ear',s*73,0,116,20,30,46,skin,9,roll=s*.12)
    pad('Temple',s*70,-14,152,15,26,63,hair,6,pitch=.23)
    pad('Brow',s*31,-83,147,39,10,6,hair,2,roll=s*.075,yaw=s*.29)
    pad('Lid',s*31,-81,134,28,9,6,0x765447,2,yaw=s*.29)
    pad('Eye',s*30,-86,134,7,4,6,dark,2)
pad('Lip',0,-92,84,37,6,5,0x985946,2)
loft('Hair',[(65,52,22,60),(112,73,42,49),(164,80,93,6),(177,81,101,1),(199,78,98,1),(229,63,86,-3),(246,39,61,-9),(251,11,24,-20)],hair,22,2.2,2.5,warp=lambda x,y,z,a,j:(x,y,z+10*sin(a+.45)*max(cos(a),0)))
start('torso',0,920)
loft('Jacket',[(-74,148,111),(-50,163,112),(-27,160,115),(-17,166,119),(31,162,114),(69,156,109),(95,161,115),(117,153,108),(145,151,107),(180,146,103),(243,149,110),(267,158,113),(311,165,117),(389,178,113),(433,185,102),(465,169,92),(484,141,82),(503,80,72)],wool,22,2.4,2.7)
loft('Collar',[(463,89,90),(502,106,90),(534,98,85),(556,85,75),(557,68,66)],wool,18,2,3)
loft('Scarf',[(512,72,76),(541,79,74),(556,75,73),(569,71,73)],hem,18,2,2)
cord('Zip',[(0,-117,-50),(0,-121,0),(0,-118,91),(0,-108,180),(0,-122,311),(0,-116,389),(0,-93,470),(0,-93,549)],4.5,hem)
pad('Zip pull',0,-105,480,11,11,38,metal)
for s in [-1,1]:
    pad('Welts',s*117,-88,60,18,11,136,hem,5,roll=s*.3,yaw=s*.52)
    pad('Trim',s*121,-91,60,14,10,138,wool,5,roll=s*.3,yaw=s*.52)
start('upper',200,1380)
loft('Coat',[(-320,44,46),(-300,58,57),(-265,62,62),(-250,57,56),(-235,63,63),(-206,60,62),(-127,67,72),(-71,73,78),(-32,77,82,0,-9),(4,65,70,0,-15),(29,50,55,0,-22),(40,29,30,0,-34)],wool,16,2,3)
start('fore',200,1090)
loft('Coat',[(-254,39,41),(-234,43,46),(-230,49,51),(-213,45,49),(-187,48,50),(-158,52,52),(-135,48,53),(-102,55,58),(-68,56,57),(-38,60,62),(-9,58,61),(19,53,52)],wool,16,2,2.6)
loft('Palm',[(-337,19,31),(-320,25,37),(-293,23,40),(-266,20,31),(-239,25,29)],skin,14,2.4)
for j in range(4):pad('Finger',-4,j*17-25,-342,27,17,48-3*j,skin,6,roll=.19)
pad('Thumb',-18,-30,-302,21,23,56,skin,8,roll=.23)
start('thigh',90,920)
loft('Jeans',[(-461,46,47),(-431,57,62),(-406,61,66),(-391,61,62),(-376,68,70),(-345,63,66),(-282,69,73),(-191,73,79),(-141,78,89),(-109,82,94),(-75,79,97),(-45,85,102),(9,84,95),(36,79,79)],denim,18,2.3,3)
start('shin',90,480)
loft('Jeans',[(-402,68,75),(-389,69,74),(-367,66,70),(-342,70,71),(-318,63,65),(-286,62,67),(-221,59,65),(-144,63,70,6),(-72,57,62),(-41,61,67),(-27,58,63),(0,60,65),(41,45,47)],denim,16,2.25,3)
loft('Shoe',[(-463,57,124,-45),(-429,60,125,-45),(-412,56,107,-32),(-379,51,75,-10),(-348,52,65)],hem,22,2.4)
loft('Sole',[(-480,57,124,-45),(-474,63,130,-45),(-453,63,130,-45),(-451,59,126,-45)],0xb5ac9b,22,2.4)
save('local')
