import type { Point, Rect } from './types';

/** Box of the drawn image inside an element that uses object-fit: contain (letterboxing). */
export interface ContentBox {
  left: number;
  top: number;
  width: number;
  height: number;
}

/**
 * Where an image of imgW x imgH is drawn inside an element box (CSS pixels) with object-fit: contain.
 * The leftover space (letterbox) is split evenly on both sides.
 */
export function containBox(elemLeft: number, elemTop: number, elemW: number, elemH: number, imgW: number, imgH: number): ContentBox {
  const scale = Math.min(elemW / imgW, elemH / imgH);
  const width = imgW * scale;
  const height = imgH * scale;
  return { left: elemLeft + (elemW - width) / 2, top: elemTop + (elemH - height) / 2, width, height };
}

/**
 * Convert a pointer position (clientX/clientY) to work-image pixel coordinates.
 * Subtracts the element offset and letterbox, rescales CSS px -> image px, then clamps into the image.
 * Returned coordinates are continuous (not rounded); callers round when they need integer pixels.
 */
export function clientToImage(clientX: number, clientY: number, box: ContentBox, imgW: number, imgH: number): Point {
  const x = ((clientX - box.left) / box.width) * imgW;
  const y = ((clientY - box.top) / box.height) * imgH;
  return { x: clamp(x, 0, imgW), y: clamp(y, 0, imgH) };
}

export function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

/** Normalise a drag from any direction into an integer rectangle clamped to the image. */
export function rectFromPoints(a: Point, b: Point, imgW: number, imgH: number): Rect {
  const x0 = Math.floor(clamp(Math.min(a.x, b.x), 0, imgW));
  const y0 = Math.floor(clamp(Math.min(a.y, b.y), 0, imgH));
  const x1 = Math.ceil(clamp(Math.max(a.x, b.x), 0, imgW));
  const y1 = Math.ceil(clamp(Math.max(a.y, b.y), 0, imgH));
  return { x: x0, y: y0, width: x1 - x0, height: y1 - y0 };
}

/**
 * Validate a ROI for GC_INIT_WITH_RECT. Returns a Korean error message, or null when usable.
 * Pixels outside the rectangle become "definite background", so some background must remain outside.
 */
export function validateRoi(r: Rect, imgW: number, imgH: number): string | null {
  if (!Number.isInteger(r.x) || !Number.isInteger(r.y) || !Number.isInteger(r.width) || !Number.isInteger(r.height)) {
    return '영역 좌표가 정수가 아닙니다.';
  }
  if (r.width < 2 || r.height < 2) return '영역이 너무 작습니다. 상품 전체를 감싸도록 드래그해 주세요.';
  if (r.x < 0 || r.y < 0 || r.x + r.width > imgW || r.y + r.height > imgH) return '영역이 이미지 밖으로 나갔습니다.';
  if (r.x === 0 && r.y === 0 && r.width === imgW && r.height === imgH) {
    return '영역이 사진 전체와 같습니다. 사각형 바깥이 배경 표본이 되므로 상품 주변에 여백을 남겨 주세요.';
  }
  const outside = imgW * imgH - r.width * r.height;
  if (outside < Math.max(64, imgW * imgH * 0.01)) {
    return '사각형 바깥 배경이 너무 적습니다. 사각형을 조금 더 작게 그려 바깥에 배경을 남겨 주세요.';
  }
  return null;
}

/** True when the ROI touches the image border on any side (product may be cut off by the frame). */
export function roiTouchesBorder(r: Rect, imgW: number, imgH: number): boolean {
  return r.x <= 0 || r.y <= 0 || r.x + r.width >= imgW || r.y + r.height >= imgH;
}

/** Work-resolution size: keep aspect ratio, longest side at most maxSide, never upscale. */
export function fitWithin(w: number, h: number, maxSide: number): { width: number; height: number; scale: number } {
  const scale = Math.min(1, maxSide / Math.max(w, h));
  return { width: Math.max(1, Math.round(w * scale)), height: Math.max(1, Math.round(h * scale)), scale };
}

/** Rectangle covering dst with src, keeping aspect ratio and cropping the centre (CSS background-size: cover). */
export function coverCrop(srcW: number, srcH: number, dstW: number, dstH: number): Rect {
  const scale = Math.max(dstW / srcW, dstH / srcH);
  const w = dstW / scale;
  const h = dstH / scale;
  return { x: (srcW - w) / 2, y: (srcH - h) / 2, width: w, height: h };
}
