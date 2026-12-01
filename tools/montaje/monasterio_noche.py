import numpy as np
from PIL import Image, ImageFilter, ImageDraw
rng=np.random.default_rng(7)
im=Image.open('monasterio.png').convert('RGB')
W,H=im.size
a=np.asarray(im).astype(np.float32)
r,g,b=a[...,0],a[...,1],a[...,2]
yy,xx=np.mgrid[0:H,0:W]
mx=a.max(-1); mn=a.min(-1)
blue=(b>r+20)&(b>g-5)&(yy<650)
cloud=(mn>165)&(b>=r-8)&(yy<620)
sky=(blue|cloud)
m=Image.fromarray((sky*255).astype(np.uint8)).filter(ImageFilter.MedianFilter(5)).filter(ImageFilter.GaussianBlur(1.2))
sky=np.asarray(m).astype(np.float32)/255
# remove the left buildings/lamp: treat x<90 region above 660 as sky-ish dark anyway
# night sky
t=(yy/H)[...,None]
top=np.array([8,14,38],np.float32); hor=np.array([46,30,70],np.float32)
nsky=top*(1-t)+hor*t
# warm horizon glow
glow=np.exp(-((yy-620)/160.0)**2)[...,None]*np.array([90,45,20],np.float32)
nsky=nsky+glow
stars=np.zeros((H,W),np.float32)
for _ in range(260):
    x,y=rng.integers(0,W),rng.integers(0,520); stars[y,x]=rng.uniform(.4,1)
stars=np.asarray(Image.fromarray((stars*255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(.7))).astype(np.float32)/255*2.2
nsky=nsky+stars[...,None]*np.array([255,250,235])
# building / ground: moonlit base + warm floodlight from below
lum=(0.3*r+0.59*g+0.11*b)
base=a*np.array([0.20,0.21,0.30])
flood_t=np.clip((yy-150)/520,0,1)[...,None]
warm=a*np.array([1.05,0.72,0.42])*(0.25+0.95*flood_t**1.4)
bld=base+warm*0.9
# ground darker (road)
ground=(yy>660)[...,None]
bld=np.where(ground,a*np.array([0.12,0.12,0.18]),bld)
# windows glow: dark pixels inside facade
from scipy import ndimage
facade=(sky<0.2)&(yy>225)&(yy<640)&(xx>90)&(xx<1115)
green=(g>r+5)&(g>b)
greenm=green&(yy>330)&(yy<650)&(xx>500)
greenm=ndimage.binary_closing(greenm,iterations=4)
treebox=ndimage.binary_dilation(greenm,iterations=14)|((xx>500)&(yy>590))
cand=facade&(lum<72)&(~green)&(~treebox)
lab,n=ndimage.label(cand)
sizes=ndimage.sum(cand,lab,range(1,n+1))
sl=ndimage.find_objects(lab)
keep=np.zeros(n+1,bool)
for i,(sz,s_) in enumerate(zip(sizes,sl),1):
    h=s_[0].stop-s_[0].start; w=s_[1].stop-s_[1].start
    if 6<=sz<=1600 and h<=80 and w<=46 and sz>=0.35*h*w: keep[i]=True
win=keep[lab]
wm=Image.fromarray((win*255).astype(np.uint8)).filter(ImageFilter.MaxFilter(3))
wsharp=np.asarray(wm).astype(np.float32)/255
wglow=np.asarray(wm.filter(ImageFilter.GaussianBlur(6))).astype(np.float32)/255
wincol=np.array([255,190,95],np.float32)
bld=bld*(1-wsharp[...,None]*0.85)+wincol*wsharp[...,None]*0.95+wincol*wglow[...,None]*0.55
# trees: darker green with fairy lights
treem=ndimage.binary_dilation(greenm,iterations=1)&(sky<0.2)
bld=np.where(treem[...,None],a*np.array([0.10,0.20,0.14]),bld)
out=nsky*sky[...,None]+bld*(1-sky[...,None])
img=Image.fromarray(np.clip(out,0,255).astype(np.uint8))
# lights layer
L=Image.new('RGBA',(W,H),(0,0,0,0)); d=ImageDraw.Draw(L)
cols=[(255,214,140),(255,80,70),(255,214,140),(90,220,120),(255,214,140),(255,170,60)]
def string(p0,p1,sag,n):
    (x0,y0),(x1,y1)=p0,p1
    pts=[]
    for i in range(n+1):
        u=i/n; x=x0+(x1-x0)*u; y=y0+(y1-y0)*u+sag*4*u*(1-u); pts.append((x,y))
    d.line(pts,fill=(30,25,20,200),width=1)
    for i,(x,y) in enumerate(pts):
        c=cols[i%len(cols)]; rr=2.2
        d.ellipse([x-rr,y-rr,x+rr,y+rr],fill=c+(255,))
# rooflines (approx. from photo)
segs=[((118,300),(298,300)),((205,365),(668,272)),((660,190),(940,215)),((937,300),(1105,425)),((88,605),(668,600)),((116,345),(205,350))]
for (p0,p1) in segs:
    k=int(np.hypot(p1[0]-p0[0],p1[1]-p0[1])/14)
    for j in range(0,k):
        u0=j/k;u1=(j+1)/k
        q0=(p0[0]+(p1[0]-p0[0])*u0,p0[1]+(p1[1]-p0[1])*u0); q1=(p0[0]+(p1[0]-p0[0])*u1,p0[1]+(p1[1]-p0[1])*u1)
    string(p0,p1,10,max(6,k))
# fairy lights in trees
for _ in range(140):
    x=rng.integers(700,960); y=rng.integers(360,620)
    if treem[y,x]:
        c=cols[rng.integers(0,len(cols))]; d.ellipse([x-1.8,y-1.8,x+1.8,y+1.8],fill=c+(255,))
gl=L.filter(ImageFilter.GaussianBlur(5))
img=img.convert('RGBA'); img.alpha_composite(gl); img.alpha_composite(gl); img.alpha_composite(L)
img.convert('RGB').save('monasterio_noche.jpg',quality=92)
img.convert('RGB').resize((806,605)).save('/tmp/v/noche.jpg')
