"""Assemble the submission folder/ZIP: 과목명_학번_이름.zip (course_student-id_name).

python scripts/make_submission.py --student-id 20261234 --name 홍길동 [--video path/to/시연.mp4]
Without arguments it builds a draft with [학번]/[이름] placeholders and no video (marked as missing).
Output: ../outputs/<name>.zip and ../outputs/<name>/ (outside the repository's source tree).
"""
import argparse, json, shutil, subprocess, zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
COURSE = "컴퓨터비전응용"
EXCLUDE_DIRS = {"node_modules", ".git", ".firebase", "__pycache__", "outputs"}
EXCLUDE_FILES = {".firebaserc", "too-big.png"}

def git_files():
    out = subprocess.run(["git", "ls-files", "-z"], cwd=ROOT, capture_output=True, check=True).stdout.decode().split("\0")
    return [ROOT / p for p in out if p and (ROOT / p).is_file()]

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--student-id", default="[학번]"); ap.add_argument("--name", default="[이름]"); ap.add_argument("--video")
    a = ap.parse_args()
    folder = f"{COURSE}_{a.student_id}_{a.name}"
    out = ROOT.parent / "outputs" / folder
    if out.exists(): shutil.rmtree(out)
    (out / "presentation").mkdir(parents=True)

    # 1. report: DOCX + PDF from docs/REPORT_DRAFT.md with student info filled in
    md = (ROOT / "docs/REPORT_DRAFT.md").read_text(encoding="utf-8")
    if a.student_id != "[학번]": md = md.replace("[학번]", a.student_id)
    if a.name != "[이름]": md = md.replace("[이름]", a.name)
    tmp = ROOT / "docs/_report_tmp.md"; tmp.write_text(md, encoding="utf-8")
    try:
        subprocess.run(["pandoc", str(tmp), "-o", str(out / "보고서.docx"), "--resource-path", str(ROOT / "docs")], check=True)
    finally:
        tmp.unlink()
    pdf = subprocess.run(["soffice", "--headless", "--convert-to", "pdf", "--outdir", str(out), str(out / "보고서.docx")], capture_output=True)
    if pdf.returncode != 0: print("PDF conversion failed; DOCX only")

    # 2. run guide, sources
    shutil.copy(ROOT / "docs/실행방법.txt", out / "실행방법.txt")
    (out / "references").mkdir(); shutil.copy(ROOT / "evaluation/sources.csv", out / "references/출처.csv")

    # 3. source (tracked files only; no secrets, no node_modules) + built dist
    for f in git_files():
        rel = f.relative_to(ROOT)
        if set(rel.parts) & EXCLUDE_DIRS or rel.name in EXCLUDE_FILES or rel.parts[0] in ("evaluation", "evidence"): continue
        dst = out / "source" / rel; dst.parent.mkdir(parents=True, exist_ok=True); shutil.copy2(f, dst)
    if (ROOT / "dist").is_dir(): shutil.copytree(ROOT / "dist", out / "source/dist")

    # 4. samples: inputs and outputs that may be redistributed
    s = out / "samples"; (s / "input").mkdir(parents=True); (s / "output").mkdir()
    for f in (ROOT / "public/samples").iterdir(): shutil.copy(f, s / "input" / f.name)
    for f in (ROOT / "evidence/e2e-downloads").iterdir(): shutil.copy(f, s / "output" / f.name)
    for f in (ROOT / "docs/images").glob("app-*.png"): shutil.copy(f, s / "output" / f.name)
    (s / "README.txt").write_text("input: 앱 샘플(합성 2장, CC BY/BY-SA 사진 2장 — 출처는 references/출처.csv와 앱의 '한계와 출처').\n"
                                  "output: 브라우저 종단 검사에서 실제로 저장한 PNG/마스크/설정 JSON, 앱 화면 캡처.\n", encoding="utf-8")

    # 5. evaluation: everything needed to re-score (images, GT, predictions, manifest, metrics, failures, logs)
    shutil.copytree(ROOT / "evaluation", out / "evaluation", ignore=shutil.ignore_patterns("smoke-results", "local-*", "__pycache__"))
    shutil.copytree(ROOT / "evidence", out / "evaluation/browser-evidence")

    # 6. presentation
    if a.video:
        shutil.copy(a.video, out / "presentation" / "시연.mp4")
    else:
        (out / "presentation/영상_미포함_본인녹화필요.txt").write_text(
            "시연 영상(5~10분, 본인 얼굴 필수)은 본인이 직접 녹화해 이 폴더에 '시연.mp4'로 넣거나 --video 옵션으로 다시 만드세요.\n"
            "대본: source/docs/PRESENTATION_SCRIPT.md\n", encoding="utf-8")

    missing = [m for m, ok in [("학번", a.student_id != "[학번]"), ("이름", a.name != "[이름]"), ("시연 영상", bool(a.video))] if not ok]
    zpath = out.with_suffix(".zip")
    if zpath.exists(): zpath.unlink()
    with zipfile.ZipFile(zpath, "w", zipfile.ZIP_DEFLATED) as z:
        for f in sorted(out.rglob("*")):
            if f.is_file(): z.write(f, f"{folder}/{f.relative_to(out).as_posix()}")
    with zipfile.ZipFile(zpath) as z:
        assert z.testzip() is None
        names = z.namelist()
    bad = [n for n in names if any(x in n for x in ("node_modules", "service-account", "/.env")) or n.endswith(".firebaserc")]
    assert not bad, bad
    print(json.dumps({"zip": str(zpath), "files": len(names), "mb": round(zpath.stat().st_size / 1e6, 1),
                      "missing_before_submission": missing}, ensure_ascii=False))

if __name__ == "__main__":
    main()
