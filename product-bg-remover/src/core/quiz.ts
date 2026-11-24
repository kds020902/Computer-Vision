// "배경 퀴즈" (extension): pure rules, no DOM, unit-tested.

export const START_SCORE = 100;
export const WRONG_GUESS_COST = 5;

export interface Hint {
  id: 'outline' | 'colors' | 'silhouette' | 'tiles';
  label: string;
  cost: number;
}

/** Hints open in this order; each one costs points. The answer itself is never a hint. */
export const HINTS: readonly Hint[] = [
  { id: 'outline', label: '윤곽선', cost: 15 },
  { id: 'colors', label: '대표 색', cost: 15 },
  { id: 'silhouette', label: '실루엣', cost: 20 },
  { id: 'tiles', label: '일부 조각', cost: 25 },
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

export function scoreOf(hintsUsed: number, wrongGuesses: number): number {
  const hintCost = HINTS.slice(0, hintsUsed).reduce((n, h) => n + h.cost, 0);
  return Math.max(0, START_SCORE - hintCost - wrongGuesses * WRONG_GUESS_COST);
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
