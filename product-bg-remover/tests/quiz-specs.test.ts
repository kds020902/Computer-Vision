import { describe, expect, it } from 'vitest';
import { circularityOf, describeSpecs, rectangularityOf, solidityOf, type RawSpecs } from '../src/core/quiz-specs';

const base: RawSpecs = { areaRatio: 0.3, aspect: 1, circularity: 0.7, rectangularity: 0.7, solidity: 0.95, vertices: 4, edgeDensity: 0.02, brightness: 200 };
const card = (s: Partial<RawSpecs>, id: string) => describeSpecs({ ...base, ...s }).find((c) => c.id === id)!;

describe('quiz spec cards', () => {
  it('returns 7 cards in a fixed order with source functions', () => {
    const cards = describeSpecs(base);
    expect(cards.map((c) => c.id)).toEqual(['size', 'aspect', 'roundness', 'corners', 'solidity', 'texture', 'brightness']);
    for (const c of cards) expect(c.label && c.value && c.detail && c.source).toBeTruthy();
  });
  it('maps measurements to categories', () => {
    expect(card({ areaRatio: 0.05 }, 'size').value).toBe('아주 작게 찍힘');
    expect(card({ areaRatio: 0.5 }, 'size').detail).toBe('사진의 50%');
    expect(card({ aspect: 2 }, 'aspect').value).toBe('가로로 긴 모양');
    expect(card({ aspect: 0.5 }, 'aspect').detail).toBe('가로:세로 = 1 : 2.00');
    expect(card({ aspect: 1.1 }, 'aspect').value).toBe('정사각형에 가까움');
    expect(card({ aspect: 0.7 }, 'aspect').value).toBe('세로로 약간 긴 모양');
    expect(card({ aspect: 0 }, 'aspect').value).toBe('정사각형에 가까움');
    expect(card({ circularity: 0.9 }, 'roundness').value).toBe('거의 원형');
    expect(card({ vertices: 4 }, 'corners').value).toBe('사각형에 가까움');
    expect(card({ vertices: 12 }, 'corners').value).toBe('곡선이 많음');
    expect(card({ vertices: 8 }, 'corners').value).toBe('모서리 약 8개');
    expect(card({ solidity: 0.6 }, 'solidity').value).toBe('움푹·돌출이 많음');
    expect(card({ edgeDensity: 0.2 }, 'texture').value).toBe('무늬·글자 많음');
    expect(card({ brightness: 30 }, 'brightness').value).toBe('어두운 편');
  });
  it('does not call rectangles round (real phone-wallet mask, 2026-11-30)', () => {
    // 실측: 휴대폰 지갑 aspect 1.338, circularity 0.647. 정사각형 원형도는 π/4 ≈ 0.785라 원형도만으로는 구분 불가.
    expect(card({ aspect: 1.338 }, 'aspect').value).toBe('가로로 약간 긴 모양');
    expect(card({ circularity: 0.785, rectangularity: 0.97 }, 'roundness').value).toBe('각진 직사각형에 가까움');
    expect(card({ circularity: 0.8, rectangularity: 0.78 }, 'roundness').value).toBe('둥그스름함'); // 타원의 직사각형 채움은 π/4 ≈ 0.785라 0.8 기준 아래
    expect(rectangularityOf(80, 100)).toBe(0.8);
    expect(rectangularityOf(5, 0)).toBe(0);
  });
  it('computes circularity and solidity safely', () => {
    const r = 10;
    expect(circularityOf(Math.PI * r * r, 2 * Math.PI * r)).toBeCloseTo(1);
    expect(circularityOf(100, 40)).toBeCloseTo(Math.PI / 4); // 10x10 square
    expect(circularityOf(0, 10)).toBe(0);
    expect(solidityOf(50, 100)).toBe(0.5);
    expect(solidityOf(10, 0)).toBe(0);
  });
});
