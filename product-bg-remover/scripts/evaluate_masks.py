"""Evaluate foreground masks. Inputs are images and a CSV, never fabricated results."""
from __future__ import annotations

import argparse
import csv
import json
import math
import statistics
from collections import defaultdict
from pathlib import Path

from PIL import Image


METRICS = ("iou", "precision", "recall", "f1")
REQUIRED = {"sample_id", "variant", "run_id", "split", "condition", "pred_mask", "gt_mask"}


MODES = ("auto", "gray", "alpha")


def foreground(path: Path, threshold: int, mode: str = "auto") -> tuple[tuple[int, int], bytes]:
    """Read a mask as 0/1 bytes.

    Format contract (mode="auto"):
      * L / 1-channel PNG                -> gray value
      * RGB or RGBA with R=G=B and an alpha channel that is 255 everywhere (or absent)
                                         -> gray value (this is what the web app's "마스크 PNG 저장" writes)
      * RGBA whose alpha is not 255 everywhere -> alpha (transparent cut-out PNG from "PNG 저장")
      * fully opaque RGBA/RGB that is not gray -> error (a colour photo is not a mask)
    mode="gray" or mode="alpha" forces one interpretation.
    """
    if mode not in MODES:
        raise ValueError(f"mode must be one of {MODES}")
    with Image.open(path) as image:
        image.load()
        has_alpha = "A" in image.getbands() or "transparency" in image.info
        rgba = image.convert("RGBA") if has_alpha else None
        if mode == "alpha" or (mode == "auto" and has_alpha and rgba.getchannel("A").getextrema() != (255, 255)):
            if not has_alpha:
                raise ValueError(f"No alpha channel for alpha-mode mask: {path}")
            channel = rgba.getchannel("A")
        elif image.mode in ("RGB", "RGBA", "P") or has_alpha:
            r, g, b = (rgba or image.convert("RGB")).convert("RGB").split()
            if r.tobytes() != g.tobytes() or g.tobytes() != b.tobytes():
                raise ValueError(f"Not a grayscale mask (and alpha is fully opaque): {path}")
            channel = r
        else:
            channel = image.convert("L")
        return channel.size, bytes(1 if x >= threshold else 0 for x in channel.tobytes())


def score(prediction: Path, truth: Path, threshold: int = 128, mode: str = "auto") -> dict:
    psize, p = foreground(prediction, threshold, mode)
    gsize, g = foreground(truth, threshold, "auto")
    if psize != gsize:
        raise ValueError(f"Mask sizes differ: {psize} != {gsize}; no automatic resizing")
    if not any(g):
        raise ValueError("Ground truth has no foreground; review the annotation")
    tp = sum(a and b for a, b in zip(p, g))
    fp = sum(a and not b for a, b in zip(p, g))
    fn = sum(not a and b for a, b in zip(p, g))
    tn = len(p) - tp - fp - fn
    return {
        "width": psize[0], "height": psize[1],
        "tp": tp, "fp": fp, "fn": fn, "tn": tn,
        "iou": tp / (tp + fp + fn),
        "precision": tp / (tp + fp) if tp + fp else 0.0,
        "recall": tp / (tp + fn),
        "f1": 2 * tp / (2 * tp + fp + fn),
    }


def evaluate(manifest: Path, output: Path, threshold: int = 128, mode: str = "auto") -> dict:
    if not 1 <= threshold <= 255:
        raise ValueError("Threshold must be between 1 and 255")
    manifest = manifest.resolve()
    rows = []
    keys = set()
    with manifest.open(encoding="utf-8-sig", newline="") as handle:
        reader = csv.DictReader(handle)
        if not REQUIRED.issubset(reader.fieldnames or []):
            raise ValueError(f"Missing columns: {sorted(REQUIRED - set(reader.fieldnames or []))}")
        for line, raw in enumerate(reader, 2):
            row = {k: (v or "").strip() for k, v in raw.items() if k is not None}
            if any(not row.get(k) for k in REQUIRED):
                raise ValueError(f"Line {line}: required field is empty")
            key = (row["sample_id"], row["variant"], row["run_id"], row["split"])
            if key in keys:
                raise ValueError(f"Line {line}: duplicate sample/variant/run/split {key}")
            keys.add(key)
            elapsed = row.get("processing_ms", "")
            if elapsed:
                elapsed = float(elapsed)
                if not math.isfinite(elapsed) or elapsed < 0:
                    raise ValueError(f"Line {line}: processing_ms must be finite and nonnegative")
            row["processing_ms"] = elapsed
            row.update(score(manifest.parent / row["pred_mask"], manifest.parent / row["gt_mask"], threshold, mode))
            rows.append(row)
    if not rows:
        raise ValueError("No measurements in manifest; the template is not experimental evidence")

    groups = defaultdict(list)
    for row in rows:
        groups[(row["variant"], row["split"])].append(row)
    summaries = []
    for (variant, split), group in sorted(groups.items()):
        by_sample = defaultdict(list)
        for row in group:
            by_sample[row["sample_id"]].append(row)
        summary = {
            "variant": variant, "split": split,
            "images": len(by_sample), "observations": len(group),
            "averaging": "mean runs per image, then macro mean across images",
        }
        for metric in METRICS:
            summary["mean_" + metric] = statistics.mean(
                statistics.mean(r[metric] for r in same_image) for same_image in by_sample.values()
            )
        timings = [r["processing_ms"] for r in group if r["processing_ms"] != ""]
        summary["timed_observations"] = len(timings)
        summary["median_processing_ms"] = statistics.median(timings) if timings else None
        summaries.append(summary)

    result = {
        "manifest": manifest.name, "threshold": threshold,
        "foreground": f"mode={mode}: gray masks (L, or RGB/RGBA with R=G=B and opaque alpha) use gray >= threshold; RGBA with non-opaque alpha uses alpha >= threshold",
        "groups": summaries,
        "limitations": "Input masks must be independently reviewed. Synthetic smoke cases are not real-photo algorithm performance.",
    }
    output.mkdir(parents=True, exist_ok=True)
    fieldnames = list(dict.fromkeys(k for row in rows for k in row))
    with (output / "metrics.csv").open("w", encoding="utf-8-sig", newline="") as handle:
        writer = csv.DictWriter(handle, fieldnames=fieldnames)
        writer.writeheader()
        writer.writerows(rows)
    (output / "summary.json").write_text(json.dumps(result, ensure_ascii=False, indent=2), encoding="utf-8")
    return result


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--manifest", required=True, type=Path)
    parser.add_argument("--out-dir", required=True, type=Path)
    parser.add_argument("--threshold", type=int, default=128)
    parser.add_argument("--mode", choices=MODES, default="auto", help="how prediction PNGs are read (see foreground())")
    args = parser.parse_args()
    try:
        result = evaluate(args.manifest, args.out_dir, args.threshold, args.mode)
    except (ValueError, OSError) as error:
        parser.exit(2, f"Evaluation failed: {error}\n")
    print(json.dumps(result, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
