# Montaje de la portada

Requisitos: Python 3 con `pillow`, `numpy`, `scipy` y `rembg` (`pip install "rembg[cpu]" scipy`).

1. Deja en esta carpeta `monasterio.png` (foto diurna del monasterio) y `papanoel-6050479.jpg` (Pexels 6050479).
2. Recorta a Papá Noel: `python -c "from rembg import remove,new_session;from PIL import Image;remove(Image.open('papanoel-6050479.jpg'),session=new_session('u2net_human_seg'),post_process_mask=True).save('orig_u2net_human_seg.png')"`
3. `python monasterio_noche.py` crea la versión nocturna con luces (`monasterio_noche.jpg`). Las coordenadas de cornisas y la detección de ventanas están ajustadas a la foto actual: si cambias de foto, revisa `segs` y los umbrales.
4. `python portada.py` compone `hero_monasterio.jpg` (1600×2400). Cópiala a `public/images/hero-papa-noel-monasterio.jpg`.
