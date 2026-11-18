"""Convert opaque RGBA mask PNGs written by the browser (R=G=B=mask, A=255) to 1-channel 0/255 PNGs."""
import sys
from pathlib import Path
from PIL import Image
n = 0
for p in sys.argv[1:]:
    im = Image.open(p); im.load()
    if im.mode == "L":
        continue
    rgba = im.convert("RGBA"); r, g, b, a = rgba.split()
    if r.tobytes() != g.tobytes() or g.tobytes() != b.tobytes() or a.getextrema() != (255, 255):
        raise SystemExit(f"{p}: not an opaque grayscale mask")
    r.point(lambda v: 255 if v >= 128 else 0).save(p); n += 1
print(f"converted {n} masks to grayscale")
