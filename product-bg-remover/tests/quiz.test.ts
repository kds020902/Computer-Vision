import { describe, expect, it } from 'vitest';
import { HINTS, isCorrect, normalizeAnswer, parseAnswers, pickTiles, rng, scoreOf, START_SCORE, WRONG_GUESS_COST } from '../src/core/quiz';

describe('quiz rules', () => {
  it('normalises answers (case, spaces, punctuation) and splits aliases', () => {
    expect(normalizeAnswer(' Travel  Suitcase! ')).toBe('travelsuitcase');
    expect(parseAnswers('여행가방, 캐리어 / Suitcase,,')).toEqual(['여행가방', '캐리어', 'suitcase']);
    expect(isCorrect(' SUITCASE ', parseAnswers('여행가방, suitcase'))).toBe(true);
    expect(isCorrect('가방', parseAnswers('여행가방'))).toBe(false);
    expect(isCorrect('   ', parseAnswers('여행가방'))).toBe(false);
  });
  it('scores: 100 minus opened hint costs in order, minus 5 per wrong guess, never below 0', () => {
    expect(scoreOf(0, 0)).toBe(START_SCORE);
    const costs = HINTS.map((h) => h.cost);
    expect(scoreOf(2, 0)).toBe(100 - costs[0] - costs[1]);
    expect(scoreOf(1, 3)).toBe(100 - costs[0] - 3 * WRONG_GUESS_COST);
    expect(scoreOf(HINTS.length, 100)).toBe(0);
  });
  it('picks tiles deterministically and only where the product is', () => {
    const w = 40, h = 30, bin = new Uint8Array(w * h);
    for (let y = 10; y < 20; y++) for (let x = 10; x < 30; x++) bin[y * w + x] = 255;
    const a = pickTiles(bin, w, h, 4, 0.5, 7), b = pickTiles(bin, w, h, 4, 0.5, 7);
    expect(a).toEqual(b);
    expect(a.length).toBe(Math.round(16 * 0.5));
    for (const t of a) expect(t.x >= 10 && t.y >= 10 && t.x < 30 && t.y < 20).toBe(true);
    expect(pickTiles(new Uint8Array(w * h), w, h, 4, 0.5, 7)).toEqual([]);
    expect(rng(1)()).not.toBe(rng(2)());
  });
});
