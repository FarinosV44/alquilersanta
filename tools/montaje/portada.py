import numpy as np
from PIL import Image, ImageFilter, ImageDraw, ImageChops, ImageEnhance
rng=np.random.default_rng(5)
W,H=1600,2400
src=Image.open('monasterio_noche_real.png').convert('RGB')
PW=2050; ph=int(src.size[1]*PW/src.size[0])        # 2050 x 1158, recortada al ancho del lienzo
photo=src.resize((PW,ph),Image.LANCZOS).crop((230,0,230+W,ph))
photo=ImageEnhance.Color(photo).enhance(1.1)
PY=330                                             # posición vertical de la foto en el lienzo
canvas=np.zeros((H,W,3),np.float32)
yy=np.arange(H)[:,None].astype(np.float32)
# cielo nocturno extendido
top=np.array([4,7,22],np.float32); low=np.array([6,7,8],np.float32)
t=np.clip(yy/PY,0,1)
canvas[:]=top*(1-t[...,None])+low*t[...,None]
# estrellas
for _ in range(220):
    x,y=rng.integers(0,W),rng.integers(0,PY+150)
    canvas[y,x]=np.array([255,250,235])*rng.uniform(.4,1)
canvas=np.asarray(Image.fromarray(np.clip(canvas,0,255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(.8))).astype(np.float32)
canvas=canvas*1.0
# foto con fundido superior (cielo negro de la foto se funde con el cielo extendido)
pa=np.asarray(photo).astype(np.float32)
mask=np.ones((ph,W),np.float32)
fade=np.clip(np.arange(ph)/140.0,0,1)[:,None]
mask*=fade
# en la parte alta solo dejamos lo luminoso (edificio), el cielo negro pasa a transparente
lum=pa.mean(-1)
mask=np.maximum(mask, np.clip((lum-18)/30,0,1)*(np.arange(ph)[:,None]<300))
mask=np.asarray(Image.fromarray((mask*255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(3))).astype(np.float32)/255
# plaza: continúa bajo la foto hacia un suelo nevado (se pinta antes y la foto se funde encima)
bot=pa[-40:].mean((0,1))
yb=PY+ph-140
tt=np.clip((yy[yb:]-yb)/(H-yb),0,1)
canvas[yb:]=bot*(1-tt[...,None])+np.array([62,64,84])*tt[...,None]
xs=np.arange(W)[None,:].astype(np.float32)
refl=np.exp(-((xs-330)/220.0)**2)*np.exp(-((yy[yb:]-yb)/160.0)**2)*np.array([0])[0]
canvas[yb:]+= (np.exp(-((xs-330)/200.0)**2)*np.exp(-((yy[yb:]-yb)/150.0)**2))[...,None]*np.array([90,110,150])
canvas[yb:]+= (np.exp(-((xs-1150)/420.0)**2)*np.exp(-((yy[yb:]-yb)/180.0)**2))[...,None]*np.array([90,60,25])
bfade=np.clip((ph-np.arange(ph))/140.0,0,1)[:,None]
mask=mask*bfade
region=canvas[PY:PY+ph]
canvas[PY:PY+ph]=region*(1-mask[...,None])+pa*mask[...,None]
bg=Image.fromarray(np.clip(canvas,0,255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(2.2)).convert('RGBA')
# santa
s=Image.open('orig_u2net_human_seg.png'); s=s.crop(s.getbbox())
scale=1450/s.size[1]; s=s.resize((int(s.size[0]*scale),int(s.size[1]*scale)),Image.LANCZOS)
sx=(W-s.size[0])//2+120; sy=2235-s.size[1]
rgb=s.convert('RGB'); al=s.getchannel('A')
arr=np.asarray(ImageEnhance.Brightness(rgb).enhance(0.9)).astype(np.float32)*np.array([1.03,0.95,0.86])
A=np.asarray(al).astype(np.float32)/255
rim=np.clip(A-np.roll(A,-14,axis=1),0,1)
rim=np.asarray(Image.fromarray((rim*255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(5))).astype(np.float32)/255
arr=arr+rim[...,None]*np.array([255,180,95])*0.7
rimL=np.clip(A-np.roll(A,14,axis=1),0,1)
rimL=np.asarray(Image.fromarray((rimL*255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(5))).astype(np.float32)/255
arr=arr+rimL[...,None]*np.array([150,190,255])*0.35   # luz fría del árbol a la izquierda
s2=Image.fromarray(np.clip(arr,0,255).astype(np.uint8)); s2.putalpha(al.filter(ImageFilter.GaussianBlur(0.8)))
sh=Image.new('RGBA',(W,H),(0,0,0,0)); ImageDraw.Draw(sh).ellipse([sx+60,1985,sx+s.size[0]-20,2080],fill=(10,10,30,150))
bg.alpha_composite(sh.filter(ImageFilter.GaussianBlur(30)))
gl=Image.new('RGBA',(W,H),(0,0,0,0)); ImageDraw.Draw(gl).ellipse([sx-80,sy+150,sx+s.size[0]+80,sy+s.size[1]-100],fill=(255,170,90,55))
bg.alpha_composite(gl.filter(ImageFilter.GaussianBlur(120)))
bg.alpha_composite(s2,(sx,sy))
# montículo de nieve delante
snow=Image.new('RGBA',(W,H),(0,0,0,0)); dsn=ImageDraw.Draw(snow)
pts=[(0,2030)]+[(x,2015+30*np.sin(x/230.0+0.6)+16*np.sin(x/77.0+1)) for x in range(0,W+1,40)]+[(W,H),(0,H)]
dsn.polygon(pts,fill=(176,182,208,255)); snow=snow.filter(ImageFilter.GaussianBlur(16))
sa=np.asarray(snow).astype(np.float32); shade=np.clip((yy-2000)/400,0,1)
sa[...,:3]=sa[...,:3]*(1-0.35*shade[...,None])+np.array([255,190,120])*0.1*(1-shade[...,None])
sa[...,:3]=np.clip(sa[...,:3]+rng.normal(0,6,(H,W,1)),0,255)
bg.alpha_composite(Image.fromarray(sa.astype(np.uint8),'RGBA'))
# bokeh y nieve
fg=Image.new('RGBA',(W,H),(0,0,0,0)); df=ImageDraw.Draw(fg)
cols=[(255,205,120),(255,90,70),(200,225,255),(110,220,140)]
for _ in range(24):
    x=rng.integers(-60,W+60); y=rng.integers(1950,H+40); r=rng.integers(25,70)
    if 450<x<1350 and y<2250: continue
    c=cols[rng.integers(0,4)]; df.ellipse([x-r,y-r,x+r,y+r],fill=c+(int(rng.integers(60,120)),))
bg.alpha_composite(fg.filter(ImageFilter.GaussianBlur(10)))
sn=Image.new('RGBA',(W,H),(0,0,0,0)); dn=ImageDraw.Draw(sn)
for _ in range(380):
    x=rng.integers(0,W); y=rng.integers(0,H); r=rng.uniform(1.5,5)
    dn.ellipse([x-r,y-r,x+r,y+r],fill=(255,255,255,int(rng.integers(80,190))))
bg.alpha_composite(sn.filter(ImageFilter.GaussianBlur(1)))
v=Image.new('L',(W,H),0); ImageDraw.Draw(v).ellipse([-500,-300,W+500,H+500],fill=255)
v=v.filter(ImageFilter.GaussianBlur(250)); dark=Image.new('RGBA',(W,H),(10,4,8,255)); dark.putalpha(ImageChops.invert(v).point(lambda p:int(p*0.7)))
bg.alpha_composite(dark)
out=bg.convert('RGB'); out.save('hero_monasterio2.jpg',quality=88)
out.resize((533,800)).save('/tmp/v/hero2.jpg')
