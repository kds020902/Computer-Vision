"""Assemble the submission folder/ZIP: 과목명_학번_이름.zip (course_student-id_name).

python scripts/make_submission.py --student-id 20261234 --name 홍길동 [--video path/to/시연.mp4]
Without arguments it builds a draft with [학번]/[이름] placeholders and no video (marked as missing).
Output: ../outputs/<name>.zip and ../outputs/<name>/ (outside the repository's source tree).
"""
import argparse, json, shutil, subprocess, sys, zipfile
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
    pandoc = shutil.which("pandoc")
    soffice = shutil.which("soffice") or shutil.which("soffice.exe") or shutil.which("libreoffice")
    if not pandoc:
        sys.exit("pandoc이 없습니다. https://pandoc.org/installing.html 에서 설치하거나, 저장소의 docs/보고서_초안.docx를 직접 수정해 쓰세요.")
    tmp = ROOT / "docs/_report_tmp.md"; tmp.write_text(md, encoding="utf-8")
    try:
        subprocess.run([pandoc, str(tmp), "-o", str(out / "보고서.docx"), "--resource-path", str(ROOT / "docs")], check=True)
    finally:
        tmp.unlink()
    if soffice:
        pdf = subprocess.run([soffice, "--headless", "--convert-to", "pdf", "--outdir", str(out), str(out / "보고서.docx")], capture_output=True)
        if pdf.returncode != 0: print("PDF 변환 실패: DOCX만 포함합니다.")
    else:
        print("LibreOffice(soffice)가 없어 PDF는 만들지 않았습니다. Word에서 DOCX를 PDF로 저장해도 됩니다.")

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
    verification = json.loads((ROOT / "evaluation/sources_verification.json").read_text(encoding="utf-8"))
    unverified = sorted(k for k, v in verification.items() if v["status"] != "verified")
    def skip_unverified(directory, names):
        # Do not redistribute photos whose current source/licence could not be confirmed (metrics and GT stay).
        return [n for n in names if any(n.startswith(u) and n.endswith((".jpg", ".png")) for u in unverified)
                and Path(directory).name in ("images", "failures")] + [n for n in names if n in ("smoke-results", "__pycache__") or n.startswith("local-")]
    # evaluation/ and evidence/ live inside source/ so every script (ROOT/evaluation) and the run guide work unchanged.
    shutil.copytree(ROOT / "evaluation", out / "source/evaluation", ignore=skip_unverified)
    (out / "source/evaluation/real/images/NOT_INCLUDED.txt").write_text(
        "출처 재확인(2026-11-18)에서 원본 페이지·라이선스를 확인할 수 없었던 사진은 이 ZIP에 넣지 않았습니다.\n"
        "정답 마스크·예측 마스크·점수는 포함되어 있습니다. 점수 재집계(evaluate_masks.py)에는 사진이 필요 없습니다.\n"
        "분할을 다시 실행하려면 `node scripts/run_eval.mjs --only <포함된 사진 id>`를 쓰거나, COCO instances_val2017.json으로 scripts/prepare_real_eval.py를 실행해 사진을 복원하세요.\n"
        + "\n".join(f"- {u}: {verification[u]['status']}" for u in unverified) + "\n", encoding="utf-8")
    credits = ["# 평가·샘플 사진 출처 (CREDITS)", "",
               "변경 표시: 아래 사진은 원본에서 객체 영역을 분리한 마스크·배경 제거 결과·비교 그림을 만드는 데 사용했습니다(원본 사진 자체는 수정하지 않음).",
               "NC 라이선스 사진은 비상업 과제 평가에만 사용했고 웹 앱에는 포함하지 않았습니다. SA 사진에서 파생된 결과물은 같은 라이선스 조건을 따릅니다.", "",
               "| 사진 | 제목 | 저작자 | 라이선스 | 원본 페이지 | 상태 |", "| --- | --- | --- | --- | --- | --- |"]
    for k, v in verification.items():
        credits.append(f"| {k} | {v.get('title') or '-'} | {v.get('author') or '확인 불가'} | {v.get('license_on_page') or v['coco_license'] + ' (COCO 기록)'} | {v.get('page') or '-'} | {v['status']} |")
    credits += ["", "정답 마스크: COCO 2017 instance annotations (CC BY 4.0), 다각형을 래스터화해 사용. OpenCV.js 4.13.0: Apache License 2.0."]
    (out / "references/CREDITS.md").write_text("\n".join(credits) + "\n", encoding="utf-8")
    shutil.copytree(ROOT / "evidence", out / "source/evidence")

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
