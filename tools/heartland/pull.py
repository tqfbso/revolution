#!/usr/bin/env python3
"""
Fetches the ground of the Heartland map: buildings, roads, water, land use and land cover
from Overture Maps (release 2026-12-16.0; map data (c) OpenStreetMap contributors, Open
Database Licence). Only the parts of the files that touch the area are read.

Usage: pull.py <out folder> [half the side of the area in metres = 2450] [type ...]
"""
import sys,re,json,math,requests,concurrent.futures as cf,io,pickle,time
import pyarrow.parquet as pq, pyarrow.compute as pc, pyarrow as pa, fsspec
REL='release/2026-12-16.0/'; H='https://overturemaps-us-west-2.s3.us-west-2.amazonaws.com/'
OUT=sys.argv[1]; half=float(sys.argv[2]) if len(sys.argv)>2 else 2450
C={'tyn':[49.223,14.42]}
def box(lat,lon):
    dy=half/111320; dx=half/(111320*math.cos(math.radians(lat))); return lon-dx,lat-dy,lon+dx,lat+dy
B={k:box(*v) for k,v in C.items()}
def ls(prefix):
    out=[];tok=None
    while True:
        p={'list-type':2,'prefix':prefix}
        if tok:p['continuation-token']=tok
        t=requests.get(H,params=p,timeout=60).text
        out+=re.findall(r'<Key>([^<]+\.parquet)</Key>',t)
        m=re.search(r'<NextContinuationToken>([^<]+)<',t)
        if not m:return out
        tok=m.group(1)
fs=fsspec.filesystem('https',block_size=2**20)
import os,hashlib
os.makedirs(OUT,exist_ok=True)
def meta(key):
    fn=OUT+'/meta_'+hashlib.md5(key.encode()).hexdigest()
    if os.path.exists(fn): return pickle.load(open(fn,'rb'))
    r=requests.get(H+key,headers={'Range':'bytes=-8'},timeout=60); n=int.from_bytes(r.content[:4],'little')
    r=requests.get(H+key,headers={'Range':f'bytes=-{n+8}'},timeout=120)
    f=pq.ParquetFile(io.BytesIO(r.content)); md=f.metadata
    names=[md.schema.column(i).path for i in range(md.num_columns)]
    ix=[names.index('bbox.'+a) for a in('xmin','xmax','ymin','ymax')]
    rg=[]
    for g in range(md.num_row_groups):
        s=[md.row_group(g).column(i).statistics for i in ix]
        rg.append((s[0].min,s[1].max,s[2].min,s[3].max))
    pickle.dump(rg,open(fn,'wb')); return rg
def job(t):
    theme,typ,cols=t
    keys=ls(f'{REL}theme={theme}/type={typ}/')
    with cf.ThreadPoolExecutor(24) as ex: M=list(ex.map(meta,keys))
    need=[(k,g) for k,m in zip(keys,M) for g,(x0,x1,y0,y1) in enumerate(m) if any(x0<=b[2] and x1>=b[0] and y0<=b[3] and y1>=b[1] for b in B.values())]
    print(typ,len(keys),'files',len(need),'groups',flush=True)
    res={k:[] for k in B}
    def rd(a):
        k,g=a
        with fs.open(H+k) as f:
            pf=pq.ParquetFile(f,pre_buffer=True); have=set(pf.schema_arrow.names)
            t=pf.read_row_group(g,columns=[c for c in cols if c in have]+['bbox'])
        bb=t['bbox'].combine_chunks(); out={}
        for n,b in B.items():
            m=pc.and_(pc.and_(pc.less_equal(bb.field('xmin'),b[2]),pc.greater_equal(bb.field('xmax'),b[0])),pc.and_(pc.less_equal(bb.field('ymin'),b[3]),pc.greater_equal(bb.field('ymax'),b[1])))
            r=t.filter(m)
            if r.num_rows: out[n]=r.to_pylist()
        return out
    with cf.ThreadPoolExecutor(6) as ex:
        for o in ex.map(rd,need):
            for n,r in o.items(): res[n]+=r
    pickle.dump(res,open(f'{OUT}/{typ}.pkl','wb')); print(typ,{n:len(r) for n,r in res.items()},flush=True)
J=[('buildings','building',['geometry','height','num_floors','class','subtype','roof_shape','names']),
('transportation','segment',['geometry','subtype','class','names','subclass','road_flags']),
('base','land_use',['geometry','subtype','class','names']),
('base','water',['geometry','subtype','class','names','is_intermittent']),
('base','land_cover',['geometry','subtype']),
('base','land',['geometry','subtype','class','names'])]
sel=sys.argv[3:]
t0=time.time()
with cf.ThreadPoolExecutor(3) as ex: list(ex.map(job,[j for j in J if not sel or j[1] in sel]))
print(time.time()-t0)
