"""Build the real-photo evaluation set from COCO val2017 (images + human-annotated instance masks).

Inputs : evaluation/real/selection.json, evaluation/real/coco_candidates.json,
         COCO instances_val2017.json (path argument), COCO images (downloaded from coco_url).
Outputs: evaluation/real/images/<id>.jpg, evaluation/real/gt/<id>.png (0/255, COCO human mask of the main object),
         evaluation/real/cases.json (ROI, split, condition, source), evaluation/sources.csv rows.
The GT comes from COCO annotators, not from this project's algorithm. ROI = COCO bbox + margin (simulated user rectangle).
"""
import csv, hashlib, json, sys, urllib.request
from pathlib import Path
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parents[1]
REAL = ROOT / "evaluation/real"
LICENSES = {1: ("CC BY-NC-SA 2.0", "https://creativecommons.org/licenses/by-nc-sa/2.0/"),
            2: ("CC BY-NC 2.0", "https://creativecommons.org/licenses/by-nc/2.0/"),
            4: ("CC BY 2.0", "https://creativecommons.org/licenses/by/2.0/"),
            5: ("CC BY-SA 2.0", "https://creativecommons.org/licenses/by-sa/2.0/"),
            7: ("No known copyright restrictions", "https://flickr.com/commons/usage/"),
            8: ("United States Government Work", "http://www.usa.gov/copyright.shtml")}

def rle_decode(seg, w, h):
    counts = seg["counts"]
    if isinstance(counts, str):
        raise ValueError("compressed RLE not supported")
    flat = bytearray(w * h); pos = 0; val = 0
    for c in counts:
        if val: flat[pos:pos + c] = b"\xff" * c
        pos += c; val ^= 1
    # COCO RLE is column-major
    img = Image.frombytes("L", (h, w), bytes(flat)).transpose(Image.Transpose.TRANSPOSE)
    return img

def main(ann_path):
    coco = json.load(open(ann_path))
    anns = {a["id"]: a for a in coco["annotations"]}
    cands = json.load(open(REAL / "coco_candidates.json"))
    sel = json.load(open(REAL / "selection.json"))
    (REAL / "images").mkdir(exist_ok=True); (REAL / "gt").mkdir(exist_ok=True)
    cases, sources = [], []
    for split in ("dev", "test"):
        for idx, condition in sel[split]:
            c = cands[idx]; a = anns[c["ann_id"]]
            sid = f"coco{c['id']}_{c['cat'].replace(' ', '-')}"
            img_path = REAL / "images" / f"{sid}.jpg"
            if not img_path.exists():
                urllib.request.urlretrieve(c["url"], img_path)
            im = Image.open(img_path); w, h = im.size
            assert max(w, h) <= 1200, "COCO images are <= 640 px; the app would not resize them"
            if isinstance(a["segmentation"], list):
                gt = Image.new("L", (w, h), 0); d = ImageDraw.Draw(gt)
                for poly in a["segmentation"]:
                    d.polygon(poly, fill=255)
            else:
                gt = rle_decode(a["segmentation"], w, h)
            gt.save(REAL / "gt" / f"{sid}.png")
            x, y, bw, bh = a["bbox"]
            m = round(0.05 * max(bw, bh)) + 4
            x0, y0 = max(1, int(x) - m), max(1, int(y) - m)
            x1, y1 = min(w - 1, int(x + bw + 0.999) + m), min(h - 1, int(y + bh + 0.999) + m)
            cases.append({"sample_id": sid, "split": split, "condition": condition, "category": c["cat"],
                          "image": f"real/images/{sid}.jpg", "gt": f"real/gt/{sid}.png", "width": w, "height": h,
                          "roi": {"x": x0, "y": y0, "width": x1 - x0, "height": y1 - y0}, "roi_margin_px": m,
                          "coco_image_id": c["id"], "coco_annotation_id": c["ann_id"]})
            lic, lic_url = LICENSES[c["license"]]
            sources.append({"asset_id": sid, "filename": f"evaluation/real/images/{sid}.jpg", "source_url": c["flickr"],
                            "creator": "Flickr user (name not included in COCO metadata); via COCO 2017 val, cocodataset.org",
                            "license": f"{lic} ({lic_url}); COCO annotations CC BY 4.0",
                            "permitted_use": "non-commercial coursework evaluation; not deployed in the web app" if c["license"] in (1, 2) else "evaluation; redistribution with attribution",
                            "accessed_at": "2026-11-18", "sha256": hashlib.sha256(img_path.read_bytes()).hexdigest(),
                            "notes": f"GT = COCO human instance mask (annotation {c['ann_id']}, category {c['cat']}); condition label by Claude"})
    json.dump(cases, open(REAL / "cases.json", "w"), indent=1, ensure_ascii=False)
    with open(ROOT / "evaluation/sources.csv", "w", newline="", encoding="utf-8") as f:
        wr = csv.DictWriter(f, fieldnames=["asset_id", "filename", "source_url", "creator", "license", "permitted_use", "accessed_at", "sha256", "notes"])
        wr.writeheader(); wr.writerows(sources)
    print(f"{len(cases)} cases: dev {sum(c['split']=='dev' for c in cases)}, test {sum(c['split']=='test' for c in cases)}")

if __name__ == "__main__":
    main(sys.argv[1])
