# Makes the miniature from the two pictures of shot.mjs: colour, height of every point, and shadow.
# `python3 bake.py snow` for a place that is white already: it is brightened less, and its cut edge
# is frozen ground under snow.
import os, sys
SNOW = 'snow' in sys.argv
os.makedirs('out', exist_ok=True)
import numpy as np, json, math
from PIL import Image, ImageFilter
from scipy import ndimage as nd
im=np.asarray(Image.open('dioF.png').convert('RGB')).astype(float)
ht=np.asarray(Image.open('dioH.png').convert('RGB')).astype(float)
key=(im[...,0]>150)&(im[...,2]>150)&(im[...,1]<90)
H,W=key.shape; a=~key
a[1:-1,1:-1]&=~(key[:-2,1:-1]|key[2:,1:-1]|key[1:-1,:-2]|key[1:-1,2:])
y=(ht[...,0]+ht[...,1]/255)/255*64-14
print('height ok', (ht[...,2]>200)[a].mean(), y[a].min(), y[a].max(), np.percentile(y[a],[1,50,99]))
good=a&(ht[...,2]>200)
PAD=260
im=np.vstack([im,np.zeros((PAD,W,3))]); a=np.vstack([a,np.zeros((PAD,W),bool)]); good=np.vstack([good,np.zeros((PAD,W),bool)]); y=np.vstack([y,np.zeros((PAD,W))]); H+=PAD
rgb=np.clip(im/255,0,1)**(0.92 if SNOW else 0.70); l=rgb.mean(-1,keepdims=True); rgb=np.clip(l+(rgb-l)*1.08,0,1)
al=a.astype(float)
cols=np.where(a.any(0))[0]; L,R=cols[0],cols[-1]
yb=np.array([np.where(a[:,x])[0][-1] if a[:,x].any() else 0 for x in range(W)])
cx=L+int(np.argmax(yb[L:R+1])); T=64
# height along the lower edge: that of the ground there, not of what stands on it
P=math.radians(34); C=np.array([20+math.sin(math.radians(-50))*math.cos(P)*640, 2+math.sin(P)*640, -60+math.cos(math.radians(-50))*math.cos(P)*640])
look=np.array([20,4,-60.]); f=look-C; f/=np.linalg.norm(f); r=np.cross(f,[0,1,0]); r/=np.linalg.norm(r); u=np.cross(r,f)
t=math.tan(math.radians(10.5)); asp=3840/2160
def ray(px,py):
    nx=(px+.5)/3840*2-1; ny=1-(py+.5)/2160*2
    return f+r*nx*t*asp+u*ny*t
rng=np.random.default_rng(2)
n=np.convolve(rng.normal(size=W+80),np.ones(60)/60,'same')[:W]*26
for x in range(L,R+1):
    left=x<cx; y0=yb[x]+1; tt=np.arange(T)
    top=np.array([.36,.34,.29]) if left else np.array([.60,.56,.49])
    low=np.array([.27,.25,.225]) if left else np.array([.49,.455,.40])
    k=(tt>(13+n[x])).astype(float)[:,None]; k2=(tt>(38-n[x]*.7)).astype(float)[:,None]
    c=top*(1-k)+(top*.55+low*.45)*k; c=c*(1-k2)+low*k2
    ys=y0+tt; ok=ys<H; rgb[ys[ok],x]=c[ok]; al[ys[ok],x]=1
    e=y[yb[x]-1,x] if good[yb[x]-1,x] else 0
    y[ys[ok],x]=min(e,6)-tt[ok]/7.55; good[ys[ok],x]=True
# spread colour and height outward, so that edges stay clean when it turns
idx=nd.distance_transform_edt(~(al>0),return_distances=False,return_indices=True)
rgbd=rgb[idx[0],idx[1]]
gi=nd.distance_transform_edt(~good,return_distances=False,return_indices=True); yd=y[gi[0],gi[1]]
dist=nd.distance_transform_edt(~(al>0))
ad=nd.gaussian_filter(al,0.6)
rgbd[dist>24]=[.88,.88,.87]
out=np.dstack([rgbd,ad]); Image.fromarray((out*255).round().astype('uint8'),'RGBA').save('out/model.webp',quality=86,method=6,exact=True)
# heights on a coarse grid
GW,GH=960,605
gx=((np.arange(GW)+.5)*W/GW).astype(int); gy=((np.arange(GH)+.5)*H/GH).astype(int)
yy=yd[np.ix_(gy,gx)]; print('range',yy.min(),yy.max())
q=np.clip((yy+14)/64*255,0,255).round().astype('uint8')
Image.fromarray(q,'L').convert('RGB').save('out/model-height.webp',lossless=True,method=6)
sh=Image.fromarray((al*255).astype('uint8')); s=Image.new('L',(W,H),0); s.paste(sh,(-60,50)); s=s.filter(ImageFilter.GaussianBlur(46)).point(lambda v:int(v*.34)).resize((480,302),Image.BILINEAR)
b=Image.new('RGBA',(480,302),(38,40,42,0)); b.putalpha(s); b.save('out/model-shadow.webp',quality=80,exact=True)
