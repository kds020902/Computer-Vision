// Pure pixel operations for alpha and background compositing (no DOM), so they can be unit-tested.

/**
 * Transparent cut-out: RGB copied from the original, A = original alpha if foreground, else 0.
 * Pixels that were already fully transparent in the input stay transparent.
 */
export function applyMaskAlpha(rgba: Uint8ClampedArray, binary: Uint8Array): Uint8ClampedArray<ArrayBuffer> {
  if (rgba.length !== binary.length * 4) throw new Error('mask size does not match image');
  const out = new Uint8ClampedArray(rgba.length);
  for (let i = 0, j = 0; i < binary.length; i++, j += 4) {
    out[j] = rgba[j];
    out[j + 1] = rgba[j + 1];
    out[j + 2] = rgba[j + 2];
    out[j + 3] = binary[i] ? rgba[j + 3] : 0;
  }
  return out;
}

/** Source-over composite of a straight-alpha RGBA foreground onto an opaque RGB background buffer. */
export function compositeOver(fg: Uint8ClampedArray, bg: Uint8ClampedArray): Uint8ClampedArray<ArrayBuffer> {
  if (fg.length !== bg.length) throw new Error('size mismatch');
  const out = new Uint8ClampedArray(fg.length);
  for (let j = 0; j < fg.length; j += 4) {
    const a = fg[j + 3] / 255;
    out[j] = Math.round(fg[j] * a + bg[j] * (1 - a));
    out[j + 1] = Math.round(fg[j + 1] * a + bg[j + 1] * (1 - a));
    out[j + 2] = Math.round(fg[j + 2] * a + bg[j + 2] * (1 - a));
    out[j + 3] = 255;
  }
  return out;
}

export function solidBuffer(w: number, h: number, hex: string): Uint8ClampedArray<ArrayBuffer> {
  const [r, g, b] = parseHexColor(hex);
  const out = new Uint8ClampedArray(w * h * 4);
  for (let j = 0; j < out.length; j += 4) {
    out[j] = r;
    out[j + 1] = g;
    out[j + 2] = b;
    out[j + 3] = 255;
  }
  return out;
}

export function parseHexColor(hex: string): [number, number, number] {
  const m = /^#([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) throw new Error(`Invalid colour ${hex}`);
  const n = parseInt(m[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/** Whether the input already has transparent or semi-transparent pixels. */
export function hasTransparency(rgba: Uint8ClampedArray): boolean {
  for (let j = 3; j < rgba.length; j += 4) if (rgba[j] < 255) return true;
  return false;
}

/** Binary mask (0/255) -> opaque grayscale RGBA for display/download. */
export function maskToRgba(binary: Uint8Array): Uint8ClampedArray<ArrayBuffer> {
  const out = new Uint8ClampedArray(binary.length * 4);
  for (let i = 0, j = 0; i < binary.length; i++, j += 4) {
    const v = binary[i] ? 255 : 0;
    out[j] = v;
    out[j + 1] = v;
    out[j + 2] = v;
    out[j + 3] = 255;
  }
  return out;
}
