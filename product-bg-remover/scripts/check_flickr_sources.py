"""Re-check the original Flickr page of every evaluation photo listed in evaluation/sources.csv.

For each photo id it opens https://www.flickr.com/photo.gne?id=<id> and compares what the page shows with the
licence recorded by COCO. A photo is "verified" only when the page has a title, an author and exactly one
Creative Commons licence that equals the COCO record (scheme, www, trailing slash, deed/legalcode normalised).
Other outcomes are recorded as observed facts, not legal conclusions:
  unavailable                      page missing / login required (deleted or private)
  current-license-not-confirmed    page shows no CC licence now (does not prove the original grant was invalid)
  license-mismatch                 page shows a different CC licence than COCO recorded
  conflicting-licenses             page shows more than one distinct CC licence
  metadata-missing                 licence matches but author or title could not be read
  parse-error / error              page could not be parsed / network error
Writes evaluation/sources_verification.json. `python scripts/check_flickr_sources.py --self-test` runs offline checks.
"""
import csv, html, json, re, sys, urllib.request
from datetime import date
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
UA = {"User-Agent": "Mozilla/5.0"}


def norm_license(url):
    """'https://creativecommons.org/licenses/by-nc/2.0/deed.en' -> 'creativecommons.org/licenses/by-nc/2.0'"""
    if not url:
        return None
    u = url.strip().lower()
    u = re.sub(r"^https?://", "", u)
    u = re.sub(r"^www\.", "", u)
    u = re.sub(r"/(deed|legalcode)(\.[a-z-]+)?$", "", u.rstrip("/"))
    return u.rstrip("/")


def expected_license(coco_license_field):
    m = re.search(r"\((https?://creativecommons\.org/[^)\s]+)\)", coco_license_field)
    return norm_license(m.group(1)) if m else None


def classify(page_url, page, expected):
    """Pure function: (resolved page URL, HTML, expected normalised licence) -> info dict with 'status'."""
    if "/photos/" not in page_url or "/photos///" in page_url:
        return {"status": "unavailable", "resolved": page_url, "detail": "photo page not found or login required (deleted or private)"}
    a = re.search(r'"author":\{"@type":"Person","name":"([^"]*)","url":"([^"]*)"', page)
    t = re.search(r'og:title" content="([^"]*)', page)
    found = re.findall(r'"license":"(https?://[^"]+)"', page) + re.findall(r'href="(https?://(?:www\.)?creativecommons\.org/licenses/[^"]+)"', page)
    cc = sorted({norm_license(x) for x in found if "creativecommons.org/licenses/" in x})
    info = {"page": page_url, "title": html.unescape(t.group(1)) if t and t.group(1).strip() else None,
            "author": html.unescape(a.group(1)) if a and a.group(1).strip() else None, "author_url": a.group(2) if a else None,
            "licenses_on_page": cc, "expected_license": expected}
    if not t and not a and not found:
        info.update(status="parse-error", detail="no title, author or licence fields found")
    elif not cc:
        info.update(status="current-license-not-confirmed", detail="page shows no Creative Commons licence now")
    elif len(cc) > 1:
        info.update(status="conflicting-licenses", detail="more than one distinct CC licence on the page")
    elif expected is None or cc[0] != expected:
        info.update(status="license-mismatch", detail=f"page {cc[0]} vs COCO record {expected}")
    elif not info["title"] or not info["author"]:
        info.update(status="metadata-missing", detail="licence matches but author or title missing")
    else:
        info.update(status="verified")
    info["license_on_page"] = cc[0] if len(cc) == 1 else None
    return info


def self_test():
    ok_page = '<meta property="og:title" content="Suitcase">"author":{"@type":"Person","name":"A B","url":"https://www.flickr.com/photos/ab"} "license":"https://creativecommons.org/licenses/by/2.0/"'
    exp = norm_license("http://creativecommons.org/licenses/by/2.0/")
    page = "https://www.flickr.com/photos/ab/1"
    cases = {
        "verified": classify(page, ok_page, exp)["status"] == "verified",
        "different CC (ND)": classify(page, ok_page.replace("licenses/by/2.0", "licenses/by-nc-nd/2.0"), exp)["status"] == "license-mismatch",
        "author missing": classify(page, ok_page.replace('"name":"A B"', '"name":""'), exp)["status"] == "metadata-missing",
        "two licences": classify(page, ok_page + ' "license":"https://creativecommons.org/licenses/by-sa/2.0/"', exp)["status"] == "conflicting-licenses",
        "no CC": classify(page, ok_page.replace("creativecommons.org/licenses/by/2.0/", "www.flickrhelp.com/arr"), exp)["status"] == "current-license-not-confirmed",
        "unparseable": classify(page, "<html>nothing</html>", exp)["status"] == "parse-error",
        "deleted": classify("https://www.flickr.com/photos///", "", exp)["status"] == "unavailable",
        "deed suffix normalised": classify(page, ok_page.replace("by/2.0/", "by/2.0/deed.en"), exp)["status"] == "verified",
    }
    for k, v in cases.items():
        print(("PASS " if v else "FAIL ") + k)
    return all(cases.values())


def fetch(url):
    with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=30) as f:
        return f.geturl(), f.read().decode("utf-8", "replace")


def main():
    out = {}
    for row in csv.DictReader(open(ROOT / "evaluation/sources.csv", encoding="utf-8")):
        m = re.search(r"/(\d+)_[0-9a-f]+", row["source_url"]) or re.search(r"/(\d+)/?$", row["source_url"]) or re.search(r"COCO image URL \S+/(\d+)_", row["notes"])
        pid = m.group(1) if m else None
        expected = expected_license(row["license"])
        info = {"photo_id": pid, "coco_license": row["license"].split(" (")[0], "checked_at": str(date.today())}
        try:
            info.update(classify(*fetch(f"https://www.flickr.com/photo.gne?id={pid}"), expected))
        except Exception as e:  # network errors are recorded, not hidden
            info.update(status="error", detail=str(e), expected_license=expected)
        out[row["asset_id"]] = info
        print(row["asset_id"], info["status"], info.get("author"), info.get("license_on_page"))
    (ROOT / "evaluation/sources_verification.json").write_text(json.dumps(out, ensure_ascii=False, indent=1), encoding="utf-8")


if __name__ == "__main__":
    if "--self-test" in sys.argv:
        sys.exit(0 if self_test() else 1)
    main()
