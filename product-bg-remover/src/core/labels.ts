import { GC_BGD, GC_FGD, GC_PR_BGD, GC_PR_FGD, type Stroke } from './types';

/**
 * GrabCut 4-label mask -> binary foreground mask (0/255).
 * Only GC_FGD (1) and GC_PR_FGD (3) are foreground. GC_PR_BGD (2) is background even though it is > 0.
 */
export function labelsToBinary(labels: Uint8Array, out = new Uint8Array(labels.length)): Uint8Array {
  for (let i = 0; i < labels.length; i++) {
    const v = labels[i];
    out[i] = v === GC_FGD || v === GC_PR_FGD ? 255 : 0;
  }
  return out;
}

export function countLabels(labels: Uint8Array): [number, number, number, number] {
  const c: [number, number, number, number] = [0, 0, 0, 0];
  for (let i = 0; i < labels.length; i++) {
    const v = labels[i];
    if (v > 3) throw new Error(`Unexpected GrabCut label ${v} at ${i}`);
    c[v]++;
  }
  return c;
}

/** Paint a filled disc of label `value` into a W x H label mask. */
function disc(mask: Uint8Array, w: number, h: number, cx: number, cy: number, r: number, value: number) {
  const x0 = Math.max(0, Math.floor(cx - r));
  const x1 = Math.min(w - 1, Math.ceil(cx + r));
  const y0 = Math.max(0, Math.floor(cy - r));
  const y1 = Math.min(h - 1, Math.ceil(cy + r));
  const r2 = r * r;
  for (let y = y0; y <= y1; y++) {
    const dy = y + 0.5 - cy;
    for (let x = x0; x <= x1; x++) {
      const dx = x + 0.5 - cx;
      if (dx * dx + dy * dy <= r2) mask[y * w + x] = value;
    }
  }
}

/** Rasterise strokes on top of a label mask in order: 'fg' -> GC_FGD, 'bg' -> GC_BGD. Later strokes win. */
export function applyStrokes(mask: Uint8Array, w: number, h: number, strokes: readonly Stroke[]): Uint8Array {
  for (const s of strokes) {
    const value = s.kind === 'fg' ? GC_FGD : GC_BGD;
    const r = Math.max(0.5, s.radius);
    const pts = s.points;
    if (pts.length === 0) continue;
    disc(mask, w, h, pts[0].x, pts[0].y, r, value);
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1];
      const b = pts[i];
      const dist = Math.hypot(b.x - a.x, b.y - a.y);
      const steps = Math.max(1, Math.ceil(dist / Math.max(1, r / 2)));
      for (let k = 1; k <= steps; k++) {
        const t = k / steps;
        disc(mask, w, h, a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t, r, value);
      }
    }
  }
  return mask;
}

/**
 * Rebuild the seed mask for GC_INIT_WITH_MASK: copy of the ROI-only result labels + all strokes.
 * Never derived from the binary mask, so GC_PR_* information from the first run is preserved.
 */
export function buildSeedMask(baseLabels: Uint8Array, w: number, h: number, strokes: readonly Stroke[]): Uint8Array {
  if (baseLabels.length !== w * h) throw new Error('baseLabels size does not match the image');
  return applyStrokes(new Uint8Array(baseLabels), w, h, strokes);
}

/** GC_INIT_WITH_MASK needs both foreground (1/3) and background (0/2) samples to initialise the two GMMs. */
export function seedMaskProblem(mask: Uint8Array): string | null {
  let fg = 0;
  let bg = 0;
  for (let i = 0; i < mask.length; i++) {
    const v = mask[i];
    if (v === GC_FGD || v === GC_PR_FGD) fg++;
    else if (v === GC_BGD || v === GC_PR_BGD) bg++;
  }
  if (fg === 0) return '전경 표본이 없습니다. "살리기" 브러시로 상품 부분을 표시해 주세요.';
  if (bg === 0) return '배경 표본이 없습니다. "지우기" 브러시로 배경 부분을 표시해 주세요.';
  return null;
}

/** FNV-1a 32-bit hash of a label mask, as 8 hex digits. Identifies a base label mask; not a substitute for its inputs. */
export function fnv1aHex(data: Uint8Array): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < data.length; i++) {
    h ^= data[i];
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, '0');
}
