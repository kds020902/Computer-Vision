"""Known-count checks for real metric math and malformed-data rejection."""
import csv
import tempfile
import unittest
from pathlib import Path
from PIL import Image
from evaluate_masks import score, evaluate


class EvaluationChecks(unittest.TestCase):
    def setUp(self):
        local_temp = Path(__file__).resolve().parents[1] / "evaluation" / "local-test-work"
        local_temp.mkdir(parents=True, exist_ok=True)
        self.temp = tempfile.TemporaryDirectory(dir=local_temp)
        self.root = Path(self.temp.name)
        self.addCleanup(self.temp.cleanup)
        self.gt = self.image("gt.png", [255, 255, 0, 0])

    def image(self, name, pixels, mode="L", size=(2, 2)):
        image = Image.new(mode, size)
        image.putdata(pixels)
        path = self.root / name
        image.save(path)
        return path

    def test_exact_and_disjoint(self):
        self.assertEqual(score(self.gt, self.gt)["iou"], 1)
        other = self.image("opposite.png", [0, 0, 255, 255])
        self.assertEqual(score(other, self.gt)["f1"], 0)

    def test_hand_calculated_overlap(self):
        result = score(self.image("overlap.png", [255, 0, 255, 0]), self.gt)
        self.assertEqual((result["tp"], result["fp"], result["fn"], result["tn"]), (1, 1, 1, 1))
        self.assertAlmostEqual(result["iou"], 1 / 3)
        self.assertEqual(result["f1"], 0.5)

    def test_empty_prediction_counts_as_failure(self):
        result = score(self.image("empty.png", [0, 0, 0, 0]), self.gt)
        self.assertEqual([result[x] for x in ("iou", "f1", "precision", "recall")], [0, 0, 0, 0])

    def test_reject_empty_truth_and_mismatched_size(self):
        with self.assertRaises(ValueError):
            score(self.gt, self.image("empty.png", [0, 0, 0, 0]))
        with self.assertRaises(ValueError):
            score(self.image("small.png", [255], size=(1, 1)), self.gt)

    def test_rgba_uses_alpha_not_black_rgb(self):
        pred = self.image("transparent.png", [(0, 0, 0, 255), (0, 0, 0, 255), (255, 255, 255, 0), (255, 255, 255, 0)], mode="RGBA")
        self.assertEqual(score(pred, self.gt)["iou"], 1)

    def test_app_mask_png_rgba_gray_with_opaque_alpha_reads_rgb(self):
        # web app "마스크 PNG 저장": RGB = 0/255, alpha = 255 everywhere
        pred = self.image("app-mask.png", [(255, 255, 255, 255), (255, 255, 255, 255), (0, 0, 0, 255), (0, 0, 0, 255)], mode="RGBA")
        self.assertEqual(score(pred, self.gt)["iou"], 1)
        self.assertEqual(score(pred, self.gt)["fp"], 0)

    def test_forced_modes(self):
        pred = self.image("app-mask2.png", [(255, 255, 255, 255), (0, 0, 0, 255), (0, 0, 0, 255), (0, 0, 0, 255)], mode="RGBA")
        self.assertEqual(score(pred, self.gt, mode="gray")["tp"], 1)
        self.assertEqual(score(pred, self.gt, mode="alpha")["tp"], 2)  # alpha all 255 -> everything foreground
        with self.assertRaises(ValueError):
            score(self.image("gray-only.png", [255, 0, 0, 0]), self.gt, mode="alpha")

    def test_reject_opaque_colour_rgba(self):
        pred = self.image("photo-rgba.png", [(12, 24, 33, 255)] * 4, mode="RGBA")
        with self.assertRaises(ValueError):
            score(pred, self.gt)

    def test_reject_color_photo_as_rgb_mask(self):
        pred = self.image("photo.png", [(12, 24, 33)] * 4, mode="RGB")
        with self.assertRaises(ValueError):
            score(pred, self.gt)

    def manifest(self, rows):
        path = self.root / "manifest.csv"
        with path.open("w", encoding="utf-8", newline="") as handle:
            writer = csv.writer(handle)
            writer.writerow(["sample_id", "variant", "run_id", "split", "condition", "pred_mask", "gt_mask", "processing_ms"])
            writer.writerows(rows)
        return path

    def test_unmeasured_timing_is_not_zero(self):
        path = self.manifest([["A", "B0", "1", "test", "plain", "gt.png", "gt.png", ""]])
        group = evaluate(path, self.root / "out")["groups"][0]
        self.assertIsNone(group["median_processing_ms"])

    def test_reject_nan_and_duplicate(self):
        row = ["A", "B0", "1", "test", "plain", "gt.png", "gt.png", "nan"]
        with self.assertRaises(ValueError):
            evaluate(self.manifest([row]), self.root / "out")
        row[-1] = "1"
        with self.assertRaises(ValueError):
            evaluate(self.manifest([row, row]), self.root / "out")

    def test_macro_does_not_overweight_repeated_samples(self):
        self.image("empty.png", [0, 0, 0, 0])
        rows = [["A", "B0", str(i), "test", "plain", "gt.png", "gt.png", ""] for i in range(3)]
        rows.append(["B", "B0", "1", "test", "plain", "empty.png", "gt.png", ""])
        result = evaluate(self.manifest(rows), self.root / "out")["groups"][0]
        self.assertEqual(result["images"], 2)
        self.assertEqual(result["mean_iou"], 0.5)


if __name__ == "__main__":
    unittest.main(verbosity=2)
