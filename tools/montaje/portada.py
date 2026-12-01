import numpy as np
from PIL import Image, ImageFilter, ImageDraw, ImageChops, ImageEnhance
rng=np.random.default_rng(3)
W,H=1600,2400
bg=Image.open('monasterio_noche.jpg')
x0=430; cw=int(907*W/H)
bg=bg.crop((x0,0,x0+cw,907)).resize((W,H),Image.LANCZOS).filter(ImageFilter.GaussianBlur(3.5))
bg=ImageEnhance.Brightness(bg).enhance(0.92).convert('RGBA')
# warm ground haze
ov=Image.new('RGBA',(W,H),(0,0,0,0)); d=ImageDraw.Draw(ov)
for i in range(60):
    y=1650+i*13; a=int(min(200,i*4))
    d.rectangle([0,y,W,y+13],fill=(28,10,12,a))
bg.alpha_composite(ov)
# santa
s=Image.open('orig_u2net_human_seg.png')
bb=s.getbbox(); s=s.crop(bb)
scale=1550/s.size[1]
s=s.resize((int(s.size[0]*scale),int(s.size[1]*scale)),Image.LANCZOS)
sx=(W-s.size[0])//2+40; sy=2215-s.size[1]
# grade
rgb=s.convert('RGB'); al=s.getchannel('A')
rgb=ImageEnhance.Brightness(rgb).enhance(0.93)
arr=np.asarray(rgb).astype(np.float32)*np.array([1.03,0.95,0.86]); rgb=Image.fromarray(np.clip(arr,0,255).astype(np.uint8))
# rim light from right (floodlights) and left (cool)
A=np.asarray(al).astype(np.float32)/255
shiftL=np.roll(A,-14,axis=1); rimR=np.clip(A-shiftL,0,1)
rimR=np.asarray(Image.fromarray((rimR*255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(5))).astype(np.float32)/255
arr=np.asarray(rgb).astype(np.float32)+rimR[...,None]*np.array([255,170,80])*0.8
rgb=Image.fromarray(np.clip(arr,0,255).astype(np.uint8))
s2=rgb.copy(); s2.putalpha(al.filter(ImageFilter.GaussianBlur(0.8)))
# plano nevado (detrás de Papá Noel)
yy2=np.arange(H)[:,None].astype(np.float32)
tpl=np.clip((yy2-1765)/(H-1765),0,1)
col=np.array([40,34,52],np.float32)*(1-tpl[...,None])+np.array([200,200,222],np.float32)*tpl[...,None]
plane=np.zeros((H,W,4),np.float32); plane[...,:3]=col+rng.normal(0,4,(H,W,1))
edge=np.clip((yy2-1730)/140,0,1); plane[...,3]=255*edge
# reflejo cálido de las luces sobre la nieve
xs=np.arange(W)[None,:]
refl=np.exp(-((xs-W*0.55)/500.0)**2)*np.exp(-((yy2-1820)/120.0)**2)
plane[...,:3]+=refl[...,None]*np.array([120,70,30])
bg.alpha_composite(Image.fromarray(np.clip(plane,0,255).astype(np.uint8),'RGBA'))
# shadow
sh=Image.new('RGBA',(W,H),(0,0,0,0)); ds=ImageDraw.Draw(sh)
ds.ellipse([sx+60,1960,sx+s.size[0]-20,2060],fill=(10,10,30,150))
sh=sh.filter(ImageFilter.GaussianBlur(30)); bg.alpha_composite(sh)
# glow behind santa (warm)
gl=Image.new('RGBA',(W,H),(0,0,0,0)); dg=ImageDraw.Draw(gl)
dg.ellipse([sx-100,sy+150,sx+s.size[0]+100,sy+s.size[1]-100],fill=(255,170,90,70))
bg.alpha_composite(gl.filter(ImageFilter.GaussianBlur(120)))
bg.alpha_composite(s2,(sx,sy))
# suelo nevado que apoya a Papá Noel
snow=Image.new('RGBA',(W,H),(0,0,0,0)); dsn=ImageDraw.Draw(snow)
pts=[(0,2010)]
for x in range(0,W+1,40):
    y=1995+30*np.sin(x/230.0+0.6)+16*np.sin(x/77.0+1)
    pts.append((x,y))
pts+= [(W,H),(0,H)]
dsn.polygon(pts,fill=(196,200,222,255))
snow=snow.filter(ImageFilter.GaussianBlur(16))
sa=np.asarray(snow).astype(np.float32)
yy=np.arange(H)[:,None]
shade=np.clip((yy-1980)/420,0,1)
sa[...,:3]=sa[...,:3]*(1-0.35*shade[...,None])+np.array([255,190,120])*0.12*(1-shade[...,None])
noise=rng.normal(0,6,(H,W,1)); sa[...,:3]=np.clip(sa[...,:3]+noise,0,255)
snow=Image.fromarray(sa.astype(np.uint8),'RGBA')
bg.alpha_composite(snow)
# foreground bokeh + snow
fg=Image.new('RGBA',(W,H),(0,0,0,0)); df=ImageDraw.Draw(fg)
cols=[(255,205,120),(255,90,70),(255,220,160),(110,220,140)]
for _ in range(26):
    x=rng.integers(-60,W+60); y=rng.integers(1900,H+40); r=rng.integers(25,70)
    if 380<x<1250 and y<2250: continue
    c=cols[rng.integers(0,4)]; df.ellipse([x-r,y-r,x+r,y+r],fill=c+(int(rng.integers(60,120)),))
fg=fg.filter(ImageFilter.GaussianBlur(10)); bg.alpha_composite(fg)
sn=Image.new('RGBA',(W,H),(0,0,0,0)); dn=ImageDraw.Draw(sn)
for _ in range(420):
    x=rng.integers(0,W); y=rng.integers(0,H); r=rng.uniform(1.5,5)
    dn.ellipse([x-r,y-r,x+r,y+r],fill=(255,255,255,int(rng.integers(90,200))))
bg.alpha_composite(sn.filter(ImageFilter.GaussianBlur(1)))
# vignette
v=Image.new('L',(W,H),0); dv=ImageDraw.Draw(v); dv.ellipse([-500,-300,W+500,H+500],fill=255)
v=v.filter(ImageFilter.GaussianBlur(250)); dark=Image.new('RGBA',(W,H),(20,6,8,255)); dark.putalpha(ImageChops.invert(v).point(lambda p:int(p*0.75)))
bg.alpha_composite(dark)
out=bg.convert('RGB'); out.save('hero_monasterio.jpg',quality=88)
out.resize((533,800)).save('/tmp/v/hero_m.jpg')
