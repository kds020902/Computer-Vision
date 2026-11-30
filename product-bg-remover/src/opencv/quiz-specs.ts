// 누끼피디아 "도감 카드" 원시 수치 측정 (segmentation Worker 안에서 OpenCV.js로 실행).
// 입력: 원본 RGBA + 상품 이진 마스크(0/255). 출력: RawSpecs (src/core/quiz-specs.ts가 단서 문장으로 변환).
import type { CV } from './grabcut';
import { circularityOf, rectangularityOf, solidityOf, type RawSpecs } from '../core/quiz-specs';

export function measureSpecs(cv: CV, rgba: Uint8Array, binary: Uint8Array, w: number, h: number): RawSpecs {
  if (rgba.byteLength !== w * h * 4 || binary.byteLength !== w * h) throw new Error('스펙 측정 입력 크기가 맞지 않습니다.');
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const mats: any[] = [];
  const track = <T>(m: T): T => { mats.push(m); return m; };
  try {
    const mask = track(cv.matFromArray(h, w, cv.CV_8UC1, binary));
    const fg = cv.countNonZero(mask);
    const empty: RawSpecs = { areaRatio: 0, aspect: 1, circularity: 0, rectangularity: 0, solidity: 0, vertices: 0, edgeDensity: 0, brightness: 0 };
    if (fg === 0) return empty;

    // 가장 큰 외곽선 하나로 모양을 잰다 (작은 잡음 조각 무시).
    const contours = track(new cv.MatVector());
    const hierarchy = track(new cv.Mat());
    cv.findContours(mask.clone ? track(mask.clone()) : mask, contours, hierarchy, cv.RETR_EXTERNAL, cv.CHAIN_APPROX_NONE);
    let best = -1, bestArea = 0;
    for (let i = 0; i < contours.size(); i++) {
      const c = contours.get(i);
      try { const a = cv.contourArea(c); if (a > bestArea) { bestArea = a; best = i; } } finally { c.delete(); }
    }
    let aspect = 1, circularity = 0, rectangularity = 0, solidity = 0, vertices = 0;
    if (best >= 0) {
      const c = track(contours.get(best));
      const perimeter = cv.arcLength(c, true);
      const r = cv.boundingRect(c);
      aspect = r.height > 0 ? r.width / r.height : 1;
      circularity = circularityOf(bestArea, perimeter);
      const rr = cv.minAreaRect(c);
      rectangularity = rectangularityOf(bestArea, rr.size.width * rr.size.height);
      const hull = track(new cv.Mat());
      cv.convexHull(c, hull, false, true);
      solidity = solidityOf(bestArea, cv.contourArea(hull));
      const approx = track(new cv.Mat());
      cv.approxPolyDP(c, approx, 0.02 * perimeter, true);
      vertices = approx.rows;
    }

    // 밝기·무늬: 그레이 변환 후 마스크 안쪽만.
    const src = track(cv.matFromArray(h, w, cv.CV_8UC4, rgba));
    const gray = track(new cv.Mat());
    cv.cvtColor(src, gray, cv.COLOR_RGBA2GRAY);
    const brightness = cv.mean(gray, mask)[0];
    const edges = track(new cv.Mat());
    cv.Canny(gray, edges, 60, 150);
    // 상품 외곽선 자체는 무늬가 아니므로 마스크를 3 px 깎은 안쪽만 센다.
    const kernel = track(cv.getStructuringElement(cv.MORPH_ELLIPSE, new cv.Size(7, 7)));
    const inner = track(new cv.Mat());
    cv.erode(mask, inner, kernel);
    const innerCount = cv.countNonZero(inner);
    const innerEdges = track(new cv.Mat());
    cv.bitwise_and(edges, inner, innerEdges);
    const edgeDensity = innerCount > 0 ? cv.countNonZero(innerEdges) / innerCount : 0;

    return { areaRatio: fg / (w * h), aspect, circularity, rectangularity, solidity, vertices, edgeDensity, brightness };
  } finally {
    for (const m of mats) { try { m.delete(); } catch { /* already deleted */ } }
  }
}
