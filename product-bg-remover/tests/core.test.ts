import { describe, expect, it } from 'vitest';
import { clientToImage, containBox, coverCrop, fitWithin, rectFromPoints, validateRoi } from '../src/core/coordinates';
import { applyStrokes, buildSeedMask, countLabels, fnv1aHex, labelsToBinary, seedMaskProblem } from '../src/core/labels';
import { applyMaskAlpha, compositeOver, parseHexColor, solidBuffer } from '../src/core/composite';
import { checkDecodedSize, precheckFile, sniffImageType } from '../src/core/input';

describe('labels', () => {
  it('maps only GC_FGD(1) and GC_PR_FGD(3) to foreground; GC_PR_BGD(2) stays background', () => {
    expect(Array.from(labelsToBinary(new Uint8Array([0, 1, 2, 3])))).toEqual([0, 255, 0, 255]);
  });
  it('counts labels and rejects values outside 0..3', () => {
    expect(countLabels(new Uint8Array([0, 0, 1, 2, 3, 3]))).toEqual([2, 1, 1, 2]);
    expect(() => countLabels(new Uint8Array([4]))).toThrow();
  });
  it('rasterises strokes as GC_FGD / GC_BGD, later strokes win, base is not mutated', () => {
    const base = new Uint8Array(10 * 10).fill(2);
    const seed = buildSeedMask(base, 10, 10, [
      { kind: 'fg', radius: 2, points: [{ x: 5, y: 5 }] },
      { kind: 'bg', radius: 1, points: [{ x: 5, y: 5 }] },
    ]);
    expect(base.every((v) => v === 2)).toBe(true);
    expect(seed[5 * 10 + 5]).toBe(0); // bg stroke on top
    expect(seed[5 * 10 + 6]).toBe(1); // fg disc remains around it
    expect(seed[0]).toBe(2);
  });
  it('fills the gap between distant stroke points', () => {
    const m = applyStrokes(new Uint8Array(50 * 5).fill(2), 50, 5, [{ kind: 'fg', radius: 1, points: [{ x: 2, y: 2.5 }, { x: 47, y: 2.5 }] }]);
    for (let x = 2; x < 47; x++) expect(m[2 * 50 + x]).toBe(1);
  });
  it('hashes label masks with FNV-1a (known vectors)', () => {
    expect(fnv1aHex(new Uint8Array([]))).toBe('811c9dc5');
    expect(fnv1aHex(new TextEncoder().encode('a'))).toBe('e40c292c');
    expect(fnv1aHex(new Uint8Array([0, 3]))).not.toBe(fnv1aHex(new Uint8Array([3, 0])));
  });
  it('requires both foreground and background samples for GC_INIT_WITH_MASK', () => {
    expect(seedMaskProblem(new Uint8Array([0, 2, 2]))).toMatch(/전경/);
    expect(seedMaskProblem(new Uint8Array([1, 3]))).toMatch(/배경/);
    expect(seedMaskProblem(new Uint8Array([0, 3]))).toBeNull();
  });
});

describe('coordinates', () => {
  it('maps pointer positions through letterboxing (object-fit: contain)', () => {
    // 200x100 image in a 400x400 element at (10, 20): drawn 400x200, vertical letterbox 100 px.
    const box = containBox(10, 20, 400, 400, 200, 100);
    expect(box).toEqual({ left: 10, top: 120, width: 400, height: 200 });
    expect(clientToImage(10, 120, box, 200, 100)).toEqual({ x: 0, y: 0 });
    expect(clientToImage(410, 320, box, 200, 100)).toEqual({ x: 200, y: 100 });
    expect(clientToImage(210, 220, box, 200, 100)).toEqual({ x: 100, y: 50 });
    expect(clientToImage(-50, 0, box, 200, 100)).toEqual({ x: 0, y: 0 }); // clamped
  });
  it('normalises drags in any direction to an integer rect inside the image', () => {
    expect(rectFromPoints({ x: 80.6, y: 70.2 }, { x: 10.4, y: 5.9 }, 100, 100)).toEqual({ x: 10, y: 5, width: 71, height: 66 });
    expect(rectFromPoints({ x: -5, y: -5 }, { x: 150, y: 50 }, 100, 100)).toEqual({ x: 0, y: 0, width: 100, height: 50 });
  });
  it('validates ROI', () => {
    expect(validateRoi({ x: 10, y: 10, width: 1, height: 50 }, 100, 100)).toMatch(/작습니다/);
    expect(validateRoi({ x: 0, y: 0, width: 100, height: 100 }, 100, 100)).toMatch(/전체/);
    expect(validateRoi({ x: 90, y: 0, width: 20, height: 10 }, 100, 100)).toMatch(/밖/);
    expect(validateRoi({ x: 0, y: 0, width: 200, height: 199 }, 200, 200)).toMatch(/배경이 너무 적/);
    expect(validateRoi({ x: 10, y: 10, width: 60, height: 70 }, 100, 100)).toBeNull();
  });
  it('fits within the work size without upscaling', () => {
    expect(fitWithin(4000, 3000, 1200)).toMatchObject({ width: 1200, height: 900 });
    expect(fitWithin(3000, 4000, 1200)).toMatchObject({ width: 900, height: 1200 });
    expect(fitWithin(640, 480, 1200)).toMatchObject({ width: 640, height: 480, scale: 1 });
  });
  it('cover-crops the centre while keeping aspect ratio', () => {
    expect(coverCrop(400, 100, 100, 100)).toEqual({ x: 150, y: 0, width: 100, height: 100 });
    expect(coverCrop(100, 400, 200, 100)).toEqual({ x: 0, y: 175, width: 100, height: 50 });
  });
});

describe('composite', () => {
  const rgba = new Uint8ClampedArray([10, 20, 30, 255, 40, 50, 60, 255, 70, 80, 90, 0]);
  it('alpha = mask x original alpha; transparent input stays transparent', () => {
    expect(Array.from(applyMaskAlpha(rgba, new Uint8Array([255, 0, 255])))).toEqual([10, 20, 30, 255, 40, 50, 60, 0, 70, 80, 90, 0]);
  });
  it('composites onto a solid colour', () => {
    const fg = applyMaskAlpha(rgba, new Uint8Array([255, 0, 0]));
    expect(Array.from(compositeOver(fg, solidBuffer(3, 1, '#ff0000')))).toEqual([10, 20, 30, 255, 255, 0, 0, 255, 255, 0, 0, 255]);
  });
  it('parses colours', () => {
    expect(parseHexColor('#0a0B0c')).toEqual([10, 11, 12]);
    expect(() => parseHexColor('red')).toThrow();
  });
});

describe('input checks', () => {
  const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  it('sniffs real formats from magic bytes', () => {
    expect(sniffImageType(png)).toBe('image/png');
    expect(sniffImageType(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]))).toBe('image/jpeg');
    expect(sniffImageType(new TextEncoder().encode('RIFF\0\0\0\0WEBPVP8 '))).toBe('image/webp');
    expect(sniffImageType(new TextEncoder().encode('hello world!'))).toBeNull();
  });
  it('rejects empty, oversized and non-image files', () => {
    expect(precheckFile(0, png)).toMatch(/빈 파일/);
    expect(precheckFile(16 * 1024 * 1024, png)).toMatch(/너무 큽니다/);
    expect(precheckFile(100, new TextEncoder().encode('GIF89a'))).toMatch(/아닙니다/);
    expect(precheckFile(100, png)).toBeNull();
    expect(checkDecodedSize(8, 100)).toMatch(/작습니다/);
    expect(checkDecodedSize(5000, 4000)).toMatch(/픽셀 수/);
    expect(checkDecodedSize(4000, 4000)).toBeNull();
  });
});
