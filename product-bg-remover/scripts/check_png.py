"""Pixel checks for PNGs downloaded by scripts/e2e_browser.mjs. Prints JSON."""
import json, sys
from pathlib import Path
from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
transparent, mask, solid, image, alpha_png, final_mask = map(Path, sys.argv[1:7])
orig = Image.open(ROOT / "evaluation/fixtures/simple.png").convert("RGBA")

def data(im):
    return list(im.get_flattened_data()) if hasattr(im, "get_flattened_data") else list(im.getdata())

def load(p): 
    im = Image.open(p); im.load(); return im

out = {}
t = load(transparent); m = load(mask).convert("L")
ta = data(t.getchannel("A")) if t.mode == "RGBA" else []
mv = data(m)
consistent = t.mode == "RGBA" and all((a > 0) == (v >= 128) for a, v in zip(ta, mv))
fg_idx = [i for i, v in enumerate(mv) if v >= 128]
rgb_same = all(t.getpixel((i % t.width, i // t.width))[:3] == orig.getpixel((i % t.width, i // t.width))[:3] for i in fg_idx[::97])
out["transparent"] = {"mode": t.mode, "size": t.size, "alpha0_pixels": ta.count(0), "alpha255_pixels": ta.count(255),
    "corner_alpha": t.getpixel((0, 0))[3] if t.mode == "RGBA" else None, "alpha_matches_mask": consistent, "fg_rgb_matches_original": rgb_same}
out["transparent"]["ok"] = bool(consistent and rgb_same and ta.count(0) > 0 and ta.count(255) > 0 and t.size == (480, 360))

fm = data(load(final_mask).convert("L"))
s = load(solid).convert("RGBA")
sp = data(s)
bg_ok = all(sp[i] == (0, 255, 0, 255) for i, v in enumerate(fm) if v < 128)
out["solid"] = {"size": s.size, "all_opaque": all(p[3] == 255 for p in sp), "bg_is_green": bg_ok,
                "bg_pixels": sum(1 for v in fm if v < 128)}
out["solid"]["ok"] = bool(out["solid"]["all_opaque"] and bg_ok and s.size == (480, 360))

g = load(image).convert("RGBA"); gp = data(g)
bgcols = {gp[i][:3] for i, v in enumerate(fm) if v < 128}
fg_same = all(gp[i][:3] == orig.getpixel((i % g.width, i // g.width))[:3] for i, v in enumerate(fm) if v >= 128 and i % 53 == 0)
out["image"] = {"size": g.size, "all_opaque": all(p[3] == 255 for p in gp), "distinct_bg_colours": len(bgcols),
                "fg_matches_original": fg_same, "corner_rgb": gp[0][:3]}
out["image"]["ok"] = bool(out["image"]["all_opaque"] and len(bgcols) > 100 and fg_same and gp[0][:3] != (0, 255, 0))

a = load(alpha_png).convert("RGBA")
left = [a.getpixel((x, y))[3] for x in range(15) for y in range(a.height)]
out["alpha"] = {"size": a.size, "left_columns_alpha_max": max(left), "opaque_pixels": sum(1 for p in data(a) if p[3] == 255)}
out["alpha"]["ok"] = bool(max(left) == 0 and out["alpha"]["opaque_pixels"] > 0)
print(json.dumps(out))
