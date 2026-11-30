// "배경 퀴즈" (extension): pure rules, no DOM, unit-tested.

export const START_SCORE = 0;
export const WRONG_GUESS_COST = 1;

export interface Hint {
  id: 'outline' | 'colors' | 'silhouette' | 'tiles' | 'size' | 'aspect' | 'roundness' | 'corners' | 'solidity' | 'texture' | 'brightness';
  label: string;
  cost: number;
}

/** Independent cards: each new disclosure costs one point, in any order. */
export const HINTS: readonly Hint[] = [
  { id: 'outline', label: '윤곽선', cost: 1 },
  { id: 'colors', label: '대표 색', cost: 1 },
  { id: 'silhouette', label: '실루엣', cost: 1 },
  { id: 'tiles', label: '일부 조각', cost: 1 },
  { id: 'size', label: '크기 비중', cost: 1 },
  { id: 'aspect', label: '체형', cost: 1 },
  { id: 'roundness', label: '둥근 정도', cost: 1 },
  { id: 'corners', label: '꼭짓점', cost: 1 },
  { id: 'solidity', label: '오목함', cost: 1 },
  { id: 'texture', label: '표면 무늬', cost: 1 },
  { id: 'brightness', label: '밝기', cost: 1 },
];

/** Lower-case, remove spaces and common punctuation so "Travel  Suitcase!" == "travelsuitcase". */
export function normalizeAnswer(s: string): string {
  return s.normalize('NFC').toLowerCase().replace(/[\s.,!?'"·\-_()[\]]+/g, '');
}

/** Accepted answers are entered as a comma/slash separated list, e.g. "여행가방, 캐리어, suitcase". */
export function parseAnswers(raw: string): string[] {
  return [...new Set(raw.split(/[,/]/).map(normalizeAnswer).filter((x) => x.length > 0))];
}

export function isCorrect(guess: string, answers: readonly string[]): boolean {
  const g = normalizeAnswer(guess);
  return g.length > 0 && answers.includes(g);
}

export function scoreOf(hintsUsed: number, guesses: number): number {
  return START_SCORE + hintsUsed + guesses;
}

export function ratingOf(score: number): string {
  return score <= 3 ? '누끼 명탐정' : score <= 6 ? '예리한 관찰자' : score <= 9 ? '단서 수집가' : score <= 12 ? '끈기의 탐정' : '새싹 탐정';
}

/** Deterministic PRNG (mulberry32) so a quiz shows the same tiles every time it is replayed. */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Pick tiles of a grid over the product's bounding box that overlap the product, revealing about `fraction` of them.
 * Returns tile rectangles in image pixels.
 */
export function pickTiles(binary: Uint8Array, w: number, h: number, grid: number, fraction: number, seed: number) {
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (binary[y * w + x]) {
    if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
  }
  if (x1 < 0) return [];
  const tw = Math.max(1, Math.ceil((x1 - x0 + 1) / grid));
  const th = Math.max(1, Math.ceil((y1 - y0 + 1) / grid));
  const cand: { x: number; y: number; width: number; height: number }[] = [];
  for (let gy = 0; gy < grid; gy++) for (let gx = 0; gx < grid; gx++) {
    const rx = x0 + gx * tw, ry = y0 + gy * th;
    let hit = false;
    for (let y = ry; y < Math.min(h, ry + th) && !hit; y += 2) for (let x = rx; x < Math.min(w, rx + tw); x += 2) if (binary[y * w + x]) { hit = true; break; }
    if (hit) cand.push({ x: rx, y: ry, width: Math.min(tw, w - rx), height: Math.min(th, h - ry) });
  }
  const r = rng(seed);
  for (let i = cand.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [cand[i], cand[j]] = [cand[j], cand[i]]; }
  return cand.slice(0, Math.max(1, Math.round(cand.length * fraction)));
}
