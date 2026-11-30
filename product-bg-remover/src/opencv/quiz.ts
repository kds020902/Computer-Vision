// "배경 퀴즈" preparation on OpenCV.js (runs in the segmentation worker).
//  1) dilate the product mask a little so edge pixels of the product are removed too,
//  2) cv.inpaint (Telea) fills the product area from the surrounding background -> "background only" image,
//  3) cv.kmeans on product pixels -> dominant colours (hint),
//  4) cv.findContours on the mask -> outline (hint).
import type { CV } from './grabcut';
import type { QuizPrepareRequest, QuizPrepareResult } from '../core/types';
import { measureSpecs } from './quiz-specs';

export function prepareQuiz(cv: CV, req: QuizPrepareRequest): QuizPrepareResult {
  const { width: w, height: h } = req;
  if (req.rgba.byteLength !== w * h * 4 || req.binary.byteLength !== w * h) throw new Error('퀴즈 입력 크기가 맞지 않습니다.');
  const t0 = performance.now();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const mats: any[] = [];
  const track = <T>(m: T): T => { mats.push(m); return m; };
  try {
    const rgba = track(cv.matFromArray(h, w, cv.CV_8UC4, new Uint8Array(req.rgba)));
    const rgb = track(new cv.Mat());
    cv.cvtColor(rgba, rgb, cv.COLOR_RGBA2RGB);
    const bin = new Uint8Array(req.binary);
    const mask = track(cv.matFromArray(h, w, cv.CV_8UC1, bin));
    const k = 2 * req.dilatePx + 1;
    const kernel = track(cv.getStructuringElement(cv.MORPH_ELLIPSE, new cv.Size(k, k)));
    const grown = track(new cv.Mat());
    cv.dilate(mask, grown, kernel);
    const filled = track(new cv.Mat());
    const t1 = performance.now();
    cv.inpaint(rgb, grown, filled, req.inpaintRadius, cv.INPAINT_TELEA);
    const t2 = performance.now();
    const outRgba = track(new cv.Mat());
    cv.cvtColor(filled, outRgba, cv.COLOR_RGB2RGBA);
    const background = new Uint8ClampedArray(outRgba.data); // copy out of the WASM heap

    // Dominant colours of the product (k-means on up to 4000 sampled product pixels).
    const idx: number[] = [];
    for (let i = 0; i < bin.length; i++) if (bin[i]) idx.push(i);
    const step = Math.max(1, Math.floor(idx.length / 4000));
    const sample: number[] = [];
    for (let i = 0; i < idx.length; i += step) { const j = idx[i] * 4; sample.push(rgba.data[j], rgba.data[j + 1], rgba.data[j + 2]); }
    const n = sample.length / 3;
    const K = Math.min(3, n);
    const colors: { rgb: [number, number, number]; share: number }[] = [];
    if (K > 0) {
      const data = track(cv.matFromArray(n, 3, cv.CV_32F, sample));
      const labels = track(new cv.Mat());
      const centers = track(new cv.Mat());
      if (typeof cv.setRNGSeed === 'function') cv.setRNGSeed(req.rngSeed);
      const criteria = new cv.TermCriteria(cv.TermCriteria_EPS + cv.TermCriteria_MAX_ITER, 20, 1.0);
      cv.kmeans(data, K, labels, criteria, 3, cv.KMEANS_PP_CENTERS, centers);
      const counts = new Array(K).fill(0);
      for (let i = 0; i < n; i++) counts[labels.data32S[i]]++;
      for (let c = 0; c < K; c++) {
        colors.push({ rgb: [0, 1, 2].map((ch) => Math.round(centers.data32F[c * 3 + ch])) as [number, number, number], share: counts[c] / n });
      }
      colors.sort((a, b) => b.share - a.share);
    }

    // Outline: external contours of the mask, simplified.
    const contours = track(new cv.MatVector());
    const hierarchy = track(new cv.Mat());
    cv.findContours(mask, contours, hierarchy, cv.RETR_EXTERNAL, cv.CHAIN_APPROX_SIMPLE);
    const outlines: number[][] = [];
    const minArea = w * h * 0.002;
    for (let i = 0; i < contours.size(); i++) {
      const c = contours.get(i);
      try {
        if (cv.contourArea(c) >= minArea) outlines.push(Array.from(c.data32S as Int32Array));
      } finally { c.delete(); }
    }
    const specs = measureSpecs(cv, new Uint8Array(req.rgba), bin, w, h);
    const t3 = performance.now();
    return {
      type: 'quiz-ready', jobId: req.jobId, imageId: req.imageId, width: w, height: h,
      background: background.buffer as ArrayBuffer, colors, outlines, specs,
      timings: { inpaintMs: t2 - t1, totalMs: t3 - t0 },
    };
  } finally {
    for (const m of mats) { try { m.delete(); } catch { /* already deleted */ } }
  }
}
