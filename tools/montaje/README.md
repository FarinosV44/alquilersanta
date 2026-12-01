# Montaje de la portada

Requisitos: Python 3 con `pillow`, `numpy` y `rembg` (`pip install "rembg[cpu]"`).

1. Deja en esta carpeta `monasterio_noche_real.png` (foto nocturna del Monasterio del Puig con el árbol de Navidad) y `papanoel-6050479.jpg` (Pexels 6050479).
2. Recorta a Papá Noel: `python -c "from rembg import remove,new_session;from PIL import Image;remove(Image.open('papanoel-6050479.jpg'),session=new_session('u2net_human_seg'),post_process_mask=True).save('orig_u2net_human_seg.png')"`
3. `python portada.py` compone `hero_monasterio2.jpg` (1600×2400): amplía la foto y prolonga el cielo y la plaza, coloca a Papá Noel con luz cálida y luz fría del árbol, añade suelo nevado, nieve y desenfoque de fondo.
4. Copia el resultado a `public/images/hero-monasterio-navidad.jpg`.
