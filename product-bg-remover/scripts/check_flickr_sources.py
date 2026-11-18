"""Re-check the original Flickr page of every evaluation photo listed in evaluation/sources.csv.

For each photo id (taken from the COCO static image URL) it opens https://www.flickr.com/photo.gne?id=<id>,
and records the resolved page, title, author (JSON-LD) and the licence link shown on the page.
Writes evaluation/sources_verification.json. Network access to flickr.com is required.
"""
import csv, html, json, re, urllib.request
from datetime import date
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
UA = {"User-Agent": "Mozilla/5.0"}

def fetch(url):
    with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=30) as f:
        return f.geturl(), f.read().decode("utf-8", "replace")

def main():
    out = {}
    for row in csv.DictReader(open(ROOT / "evaluation/sources.csv", encoding="utf-8")):
        pid = re.search(r"/(\d+)_[0-9a-f]+", row["source_url"]) or re.search(r"/(\d+)/?$", row["source_url"])
        info = {"photo_id": pid.group(1) if pid else None, "coco_license": row["license"].split(" (")[0], "checked_at": str(date.today())}
        try:
            page_url, page = fetch(f"https://www.flickr.com/photo.gne?id={info['photo_id']}")
            if "/photos/" not in page_url or "/photos///" in page_url:
                info.update(status="unavailable", resolved=page_url, detail="photo page not found or login required (deleted or private)")
            else:
                a = re.search(r'"author":\{"@type":"Person","name":"([^"]*)","url":"([^"]*)"', page)
                t = re.search(r'og:title" content="([^"]*)', page)
                lic = sorted(set(re.findall(r'"license":"(https?://[^"]+)"', page)))
                cc = [l for l in lic if "creativecommons.org" in l]
                info.update(page=page_url, title=html.unescape(t.group(1)) if t else None,
                            author=html.unescape(a.group(1)) if a else None, author_url=a.group(2) if a else None,
                            license_on_page=cc[0] if cc else (lic[0] if lic else None))
                info["status"] = "verified" if cc else "license-changed"
                if not cc:
                    info["detail"] = "page no longer shows a Creative Commons licence (all rights reserved)"
        except Exception as e:  # network errors are recorded, not hidden
            info.update(status="error", detail=str(e))
        out[row["asset_id"]] = info
        print(row["asset_id"], info["status"], info.get("author"), info.get("license_on_page"))
    (ROOT / "evaluation/sources_verification.json").write_text(json.dumps(out, ensure_ascii=False, indent=1), encoding="utf-8")

if __name__ == "__main__":
    main()
