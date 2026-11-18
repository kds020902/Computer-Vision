// GrabCut pipeline on OpenCV.js. Runs inside the segmentation worker; takes the `cv` object as a parameter.
import { buildSeedMask, countLabels, labelsToBinary, seedMaskProblem } from '../core/labels';
import type { SegmentRequest, SegmentResult } from '../core/types';

// Minimal typing of the OpenCV.js surface we use (opencv.js ships without TypeScript types).
/* eslint-disable @typescript-eslint/no-explicit-any */
export type CV = any;

/**
 * One segmentation job.
 *  - RGBA (browser pixels) -> RGB 8UC3 with cv.COLOR_RGBA2RGB (GrabCut needs 3 channels; we stay in RGB, no BGR swap).
 *  - mode 'rect': GC_INIT_WITH_RECT from the ROI (outside = definite background).
 *  - mode 'mask': seed labels = ROI-only result labels + user strokes (GC_FGD / GC_BGD), GC_INIT_WITH_MASK.
 *    Both GMMs are re-estimated from that seed mask every time, so Undo just means "fewer strokes".
 *  - labels {1,3} -> 255, {0,2} -> 0. Optional 3x3 opening+closing on the binary mask only.
 * Every Mat is deleted in finally, on success and on error.
 */
export function runGrabCut(cv: CV, req: SegmentRequest): SegmentResult {
  const { width: w, height: h } = req;
  const t0 = performance.now();
  if (req.rgba.byteLength !== w * h * 4) throw new Error('픽셀 데이터 크기가 이미지 크기와 맞지 않습니다.');
  if (!(req.iterations >= 1 && req.iterations <= 5)) throw new Error('반복 횟수는 1~5 사이여야 합니다.');

  const mats: any[] = [];
  const track = <T>(m: T): T => { mats.push(m); return m; };
  try {
    const rgba = track(cv.matFromArray(h, w, cv.CV_8UC4, new Uint8Array(req.rgba)));
    const rgb = track(new cv.Mat());
    cv.cvtColor(rgba, rgb, cv.COLOR_RGBA2RGB);
    const mask = track(new cv.Mat());
    const bgdModel = track(new cv.Mat());
    const fgdModel = track(new cv.Mat());
    const rect = new cv.Rect(req.roi.x, req.roi.y, req.roi.width, req.roi.height);
    let initMode: SegmentResult['initMode'];

    if (req.mode === 'rect') {
      initMode = 'GC_INIT_WITH_RECT';
    } else {
      if (!req.baseLabels) throw new Error('먼저 영역 기반 분할을 실행해야 합니다.');
      const seed = buildSeedMask(new Uint8Array(req.baseLabels), w, h, req.strokes);
      const problem = seedMaskProblem(seed);
      if (problem) throw new Error(problem);
      const seeded = track(cv.matFromArray(h, w, cv.CV_8UC1, seed));
      seeded.copyTo(mask);
      initMode = 'GC_INIT_WITH_MASK';
    }
    if (typeof cv.setRNGSeed === 'function') cv.setRNGSeed(req.rngSeed);
    const t1 = performance.now();
    cv.grabCut(rgb, mask, rect, bgdModel, fgdModel, req.iterations,
      initMode === 'GC_INIT_WITH_RECT' ? cv.GC_INIT_WITH_RECT : cv.GC_INIT_WITH_MASK);
    const t2 = performance.now();

    if (mask.rows !== h || mask.cols !== w || mask.type() !== cv.CV_8UC1) {
      throw new Error('GrabCut 결과 마스크 형식이 예상과 다릅니다.');
    }
    const labels = new Uint8Array(mask.data); // copy out of the WASM heap
    const labelCounts = countLabels(labels);
    let binary = labelsToBinary(labels);

    if (req.postprocess) {
      const bin = track(cv.matFromArray(h, w, cv.CV_8UC1, binary));
      const kernel = track(cv.getStructuringElement(cv.MORPH_RECT, new cv.Size(3, 3)));
      const tmp = track(new cv.Mat());
      cv.morphologyEx(bin, tmp, cv.MORPH_OPEN, kernel);
      cv.morphologyEx(tmp, bin, cv.MORPH_CLOSE, kernel);
      binary = new Uint8Array(bin.data);
    }
    const t3 = performance.now();
    return {
      type: 'result', jobId: req.jobId, imageId: req.imageId, width: w, height: h,
      labels: labels.buffer as ArrayBuffer, binary: binary.buffer as ArrayBuffer, labelCounts, initMode,
      timings: { buildMs: t1 - t0, grabCutMs: t2 - t1, postMs: t3 - t2, totalMs: t3 - t0 },
      heapBytes: cv.HEAPU8 ? cv.HEAPU8.length : 0,
    };
  } finally {
    for (const m of mats) {
      try { m.delete(); } catch { /* already deleted */ }
    }
  }
}
