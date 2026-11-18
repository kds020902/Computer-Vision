"""Create synthetic pipeline fixtures with known foreground, not real evaluation photos."""
from pathlib import Path
from PIL import Image, ImageDraw


ROOT = Path(__file__).resolve().parents[1]
DESTINATION = ROOT / "evaluation" / "fixtures"


def main():
    DESTINATION.mkdir(parents=True, exist_ok=True)
    w, h = 480, 360
    cases = ("simple", "similar-color", "cluttered")
    for case in cases:
        background = Image.new("RGB", (w, h), "#ecddd0")
        canvas = ImageDraw.Draw(background)
        if case == "cluttered":
            for y in range(0, h, 30):
                for x in range(0, w, 30):
                    canvas.rectangle((x, y, x + 29, y + 29), fill=(80 + (x * 3) % 130, 90 + y % 120, 120))
        if case == "similar-color":
            background.paste((68, 137, 126), (0, 0, w, h))
        mask = Image.new("L", (w, h), 0)
        pen = ImageDraw.Draw(mask)
        pen.rounded_rectangle((180, 105, 300, 295), radius=23, fill=255)
        pen.rounded_rectangle((211, 64, 269, 122), radius=9, fill=255)
        foreground = Image.new("RGB", (w, h), "#418b80")
        item = ImageDraw.Draw(foreground)
        item.rectangle((210, 169, 270, 225), fill="#f4f3de")
        item.line((220, 186, 260, 186), fill="#418b80", width=5)
        image = Image.composite(foreground, background, mask)
        image.save(DESTINATION / f"{case}.png")
        mask.save(DESTINATION / f"{case}-gt.png")
    manifest = "sample_id,variant,run_id,split,condition,pred_mask,gt_mask,processing_ms,notes\n"
    for case in cases:
        manifest += f"{case},SELF_CHECK,1,synthetic-smoke,{case},fixtures/{case}-gt.png,fixtures/{case}-gt.png,,GT compared to itself; not algorithm output\n"
    (ROOT / "evaluation" / "fixtures-smoke.csv").write_text(manifest, encoding="utf-8")
    (DESTINATION / "README.txt").write_text(
        "Synthetic illustrations generated with Pillow for functional checks only.\n"
        "They are not photographs, GrabCut results or evidence of real performance.\n"
        "Suggested initial ROI at 480x360: x=150 y=40 width=180 height=280.\n"
        "similar-color and cluttered are challenge inputs; success is not guaranteed.\n",
        encoding="utf-8",
    )
    print(f"Generated {len(cases)} synthetic inputs and {len(cases)} independent known masks in {DESTINATION}")


if __name__ == "__main__":
    main()
