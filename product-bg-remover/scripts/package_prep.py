"""Validate and package this preparation kit, without app/user-runtime state."""
from __future__ import annotations
import ast
import hashlib
import json
import re
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
EXCLUDED = {".git", "__pycache__", "node_modules", "dist", ".firebase", ".venv", "local-test-work", "smoke-results", "local-private"}


def main():
    required = [
        "START_CLAUDE.txt", "README.md", "AGENTS.md", "CLAUDE.md", "firebase.json",
        "docs/01_SPEC.md", "docs/02_TECHNICAL.md", "docs/03_TASKS.md", "docs/04_EVALUATION.md",
        "docs/05_FIREBASE.md", "docs/06_SUBMISSION.md", "docs/07_SOURCES_DECISIONS.md", "docs/STATUS.md",
        "references/컴퓨터비전_OpenCV_미니프로젝트_과제안내.docx",
        "references/OpenCV_미니프로젝트_이미지목록형_가이드.html",
    ]
    for path in required:
        if not (ROOT / path).is_file():
            raise ValueError(f"Missing deliverable: {path}")
    for path in ROOT.rglob("*.md"):
        for match in re.findall(r"\]\(([^)]+)\)", path.read_text(encoding="utf-8")):
            if "://" not in match and not match.startswith("#") and not (path.parent / match.split("#")[0]).exists():
                raise ValueError(f"Broken local link in {path.name}: {match}")
    for path in (ROOT / "scripts").glob("*.py"):
        ast.parse(path.read_text(encoding="utf-8"), filename=str(path))
    config = json.loads((ROOT / "firebase.json").read_text(encoding="utf-8"))
    if config["hosting"]["public"] != "dist":
        raise ValueError("Unexpected deployment directory")

    paths = sorted(p for p in ROOT.rglob("*") if p.is_file()
                   and not (set(p.relative_to(ROOT).parts) & EXCLUDED)
                   and p.name not in {".firebaserc", "CHECKSUMS.json"}
                   and not p.name.startswith(".env") and p.suffix != ".zip")
    checksum = {
        "prepared_at": "2026-11-18",
        "stage": "Preparation only; application, real-photo evaluation and deployment are pending",
        "files": {p.relative_to(ROOT).as_posix(): hashlib.sha256(p.read_bytes()).hexdigest() for p in paths},
    }
    checksum_path = ROOT / "CHECKSUMS.json"
    checksum_path.write_text(json.dumps(checksum, ensure_ascii=False, indent=2), encoding="utf-8")
    paths.append(checksum_path)
    destination = ROOT.parent / "outputs" / "제품사진_배경제거기_Claude_사전준비.zip"
    destination.parent.mkdir(parents=True, exist_ok=True)
    with zipfile.ZipFile(destination, "w", zipfile.ZIP_DEFLATED) as archive:
        for path in paths:
            archive.write(path, f"product-bg-remover/{path.relative_to(ROOT).as_posix()}")
    with zipfile.ZipFile(destination) as archive:
        if archive.testzip() is not None:
            raise ValueError("Archive integrity failure")
        for relative, digest in checksum["files"].items():
            actual = hashlib.sha256(archive.read("product-bg-remover/" + relative)).hexdigest()
            if actual != digest:
                raise ValueError(f"Archive checksum mismatch: {relative}")
    print(json.dumps({"files": len(paths), "bytes": destination.stat().st_size, "archive": str(destination),
                      "checks": "required files, local links, Python syntax, Firebase JSON, ZIP integrity, checksums passed"},
                     ensure_ascii=False))


if __name__ == "__main__":
    main()
