// "배경 퀴즈" (extension): the product is erased with cv.inpaint so only the background remains.
// Players open hints one by one (each costs points) and type what the product is.
import { HINTS, isCorrect, normalizeAnswer, parseAnswers, pickTiles, scoreOf, ratingOf } from './core/quiz';
import { describeSpecs } from './core/quiz-specs';
import type { QuizPrepareResult, Rect, Stroke } from './core/types';
import type { SegmentationEngine } from './opencv/loader';

export interface QuizSource {
  imageId: number;
  name: string;
  width: number;
  height: number;
  rgba: Uint8ClampedArray; // original work image
  binary: Uint8Array; // applied 0/255 mask
  pending: boolean; // corrections not yet applied
}

/** One prepared problem in /quiz/pack.json (photo + answers + ROI; the cut-out is generated live in the browser). */
export interface PackItem {
  id: string;
  file: string;
  label: string;
  answers: string[];
  roi: Rect;
  iterations: number;
  strokes: Stroke[];
  credit: { title: string; author: string; license: string; licenseUrl: string; source: string; changes: string };
}

interface QuizState {
  name: string;
  label: string | null;
  credit: PackItem['credit'] | null;
  packId: string | null;
  genMs: number | null;
  width: number;
  height: number;
  original: ImageData;
  binary: Uint8Array;
  prep: QuizPrepareResult;
  answers: string[];
  hintsUsed: number;
  openedHints: Set<string>;
  wrong: number;
  guesses: string[];
  finished: null | 'solved' | 'gave-up';
  tiles: { x: number; y: number; width: number; height: number }[];
}

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

export function initQuiz(opts: { engine: SegmentationEngine; getSource: () => QuizSource | null; log: (t: string) => void }) {
  const makeBtn = $<HTMLButtonElement>('quizMake');
  const answerIn = $<HTMLInputElement>('quizAnswer');
  const answerToggle = $<HTMLButtonElement>('quizAnswerToggle');
  const answerPreview = $('quizAnswerPreview');
  // The setter can show the answer field to check it (the player should not be looking yet).
  function setAnswerVisible(show: boolean) {
    answerIn.type = show ? 'text' : 'password';
    answerToggle.setAttribute('aria-pressed', String(show));
    answerToggle.textContent = show ? '🙈 숨기기' : '👁 보기';
    updateAnswerPreview();
  }
  function updateAnswerPreview() {
    const show = answerIn.type === 'text';
    const raw = answerIn.value.split(/[,/]/).map((x) => x.trim()).filter(Boolean);
    answerPreview.hidden = !show;
    answerPreview.replaceChildren();
    if (!show) return;
    if (raw.length === 0) { answerPreview.textContent = '아직 입력한 정답이 없습니다.'; return; }
    answerPreview.append(`인정되는 정답 ${parseAnswers(answerIn.value).length}개: `);
    raw.forEach((r, i) => { const b = document.createElement('b'); b.textContent = r; answerPreview.append(...(i ? [' · ', b] : [b])); });
    answerPreview.append(' (띄어쓰기·대소문자·기호는 무시하고 비교)');
  }
  answerToggle.addEventListener('click', () => setAnswerVisible(answerIn.type === 'password'));
  answerIn.addEventListener('input', updateAnswerPreview);
  const setupMsg = $('quizSetupMsg');
  const play = $('quizPlay');
  const canvas = $<HTMLCanvasElement>('quizCanvas');
  const scoreEl = $('quizScore');
  const hintsEl = $('quizHints');
  const colorsEl = $('quizColors');
  const guessForm = $<HTMLFormElement>('quizGuessForm');
  const guessIn = $<HTMLInputElement>('quizGuess');
  const giveUpBtn = $<HTMLButtonElement>('quizGiveUp');
  const statusEl = $('quizStatus');
  const saveBtn = $<HTMLButtonElement>('quizSaveBg');
  const randomBtn = $<HTMLButtonElement>('quizRandom');
  const packMsg = $('quizPackMsg');
  const creditEl = $('quizCredit');
  let pack: PackItem[] | null = null;
  let order: string[] = [];
  let quiz: QuizState | null = null;
  let preparing = false;
  let jobId = 100000;

  function setSetup(text: string, error = false) {
    setupMsg.textContent = text;
    setupMsg.className = 'help' + (error ? ' error-text' : '');
  }

  function refreshMake() {
    const src = opts.getSource();
    makeBtn.disabled = preparing || !src || opts.engine.state.kind !== 'ready' || opts.engine.busy;
    randomBtn.disabled = preparing || opts.engine.state.kind !== 'ready' || opts.engine.busy;
    ($('quizNext') as HTMLButtonElement).disabled = randomBtn.disabled;
  }

  function startQuiz(q: Omit<QuizState, 'hintsUsed' | 'openedHints' | 'wrong' | 'guesses' | 'finished' | 'tiles'>, seed: number) {
    quiz = { ...q, hintsUsed: 0, openedHints: new Set(), wrong: 0, guesses: [], finished: null, tiles: pickTiles(q.binary, q.width, q.height, 6, 0.2, seed) };
    guessIn.value = '';
    play.hidden = false;
    render();
    play.scrollIntoView({ block: 'nearest' });
  }

  async function loadPack(): Promise<PackItem[]> {
    if (pack) return pack;
    const res = await fetch('/quiz/pack.json');
    if (!res.ok) throw new Error(`문제 묶음을 불러오지 못했습니다 (HTTP ${res.status}).`);
    pack = (await res.json()) as PackItem[];
    return pack;
  }

  /** Pick an unplayed problem at random (all played -> reshuffle). `id` forces one (used by tests). */
  async function playPack(id?: string) {
    if (preparing || opts.engine.busy || opts.engine.state.kind !== 'ready') return;
    preparing = true; refreshMake();
    try {
      const items = await loadPack();
      if (!id) {
        if (order.length === 0) {
          order = items.map((x) => x.id);
          for (let i = order.length - 1; i > 0; i--) {
            const j = Math.floor(Math.random() * (i + 1));
            [order[i], order[j]] = [order[j], order[i]];
          }
          if (order.length > 1 && order[0] === quiz?.packId) [order[0], order[1]] = [order[1], order[0]];
        }
        id = order.shift()!;
      }
      const item = items.find((x) => x.id === id);
      if (!item) throw new Error(`문제 ${id}가 없습니다.`);
      packMsg.textContent = `문제 만드는 중…`;
      const t0 = performance.now();
      const blob = await (await fetch(item.file)).blob();
      const bmp = await createImageBitmap(blob, { imageOrientation: 'from-image' });
      const c = document.createElement('canvas');
      c.width = bmp.width; c.height = bmp.height;
      const ctx = c.getContext('2d', { willReadFrequently: true })!;
      ctx.drawImage(bmp, 0, 0); bmp.close();
      const img = ctx.getImageData(0, 0, c.width, c.height);
      const imageId = 900000 + (++jobId);
      const base = { type: 'segment' as const, imageId, width: img.width, height: img.height, roi: item.roi, iterations: item.iterations, postprocess: false, rngSeed: 12345 };
      let seg = await opts.engine.segment({ ...base, jobId: ++jobId, rgba: img.data.slice().buffer, mode: 'rect', strokes: [] });
      if (item.strokes.length) {
        seg = await opts.engine.segment({ ...base, jobId: ++jobId, rgba: img.data.slice().buffer, mode: 'mask', baseLabels: seg.labels, strokes: item.strokes });
      }
      const binary = new Uint8Array(seg.binary);
      const prep = await opts.engine.prepareQuiz({
        type: 'quiz-prepare', jobId: ++jobId, imageId, width: img.width, height: img.height,
        rgba: img.data.slice().buffer, binary: binary.slice().buffer, dilatePx: 5, inpaintRadius: 5, rngSeed: 12345,
      });
      const genMs = performance.now() - t0;
      startQuiz({ name: item.id + '.jpg', label: item.label, credit: item.credit, packId: item.id, genMs, width: img.width, height: img.height,
        original: img, binary, prep, answers: parseAnswers(item.answers.join(',')) }, imageId);
      packMsg.textContent = `문제 준비 완료 (${(genMs / 1000).toFixed(1)}초: GrabCut ${Math.round(seg.timings.grabCutMs)} ms, inpaint ${Math.round(prep.timings.inpaintMs)} ms).`;
      opts.log(`누끼피디아 랜덤 문제 생성: ${item.id} (${Math.round(genMs)} ms)`);
    } catch (e) {
      packMsg.textContent = `문제를 만들지 못했습니다: ${(e as Error).message}`;
    } finally {
      preparing = false; refreshMake();
    }
  }
  randomBtn.addEventListener('click', () => void playPack());
  $('quizNext').addEventListener('click', () => void playPack());

  makeBtn.addEventListener('click', async () => {
    const src = opts.getSource();
    if (!src) return;
    const answers = parseAnswers(answerIn.value);
    if (answers.length === 0) { setSetup('정답을 먼저 입력해 주세요. 여러 개는 쉼표로 구분합니다(예: 여행가방, 캐리어).', true); answerIn.focus(); return; }
    if (opts.engine.busy) { setSetup('배경 제거 계산이 끝난 뒤에 다시 눌러 주세요.', true); return; }
    preparing = true; refreshMake();
    setSetup('상품을 지우고 배경을 채우는 중… (cv.inpaint)');
    const original = new ImageData(new Uint8ClampedArray(src.rgba), src.width, src.height);
    const binary = new Uint8Array(src.binary);
    try {
      const prep = await opts.engine.prepareQuiz({
        type: 'quiz-prepare', jobId: ++jobId, imageId: src.imageId, width: src.width, height: src.height,
        rgba: src.rgba.slice().buffer, binary: binary.slice().buffer, dilatePx: 6, inpaintRadius: 5, rngSeed: 12345,
      });
      startQuiz({ name: src.name, label: null, credit: null, packId: null, genMs: null, width: src.width, height: src.height, original, binary, prep, answers },
        src.imageId * 7919 + 1);
      answerIn.value = '';
      setAnswerVisible(false);
      setSetup(`퀴즈 준비 완료 (inpaint ${Math.round(prep.timings.inpaintMs)} ms). 정답 입력칸은 비웠습니다. 화면을 다른 사람에게 보여 주세요.` +
        (src.pending ? ' 참고: 반영되지 않은 보정 획이 있어 마지막 계산 결과의 마스크를 썼습니다.' : ''));
      opts.log(`배경 퀴즈 생성: ${src.name}, 정답 ${answers.length}개, inpaint ${prep.timings.inpaintMs.toFixed(0)} ms`);
    } catch (e) {
      setSetup(`퀴즈를 만들지 못했습니다: ${(e as Error).message}`, true);
    } finally {
      preparing = false; refreshMake();
    }
  });

  function openHint(i: number) {
    if (!quiz || quiz.finished || !HINTS[i] || quiz.openedHints.has(HINTS[i].id)) return;
    quiz.openedHints.add(HINTS[i].id);
    quiz.hintsUsed = quiz.openedHints.size;
    opts.log(`퀴즈 힌트: ${HINTS[i].label} (+1)`);
    render();
  }

  guessForm.addEventListener('submit', (e) => {
    e.preventDefault();
    if (!quiz || quiz.finished) return;
    const g = guessIn.value.trim();
    if (!g) return;
    quiz.guesses.push(g);
    guessIn.value = '';
    if (isCorrect(g, quiz.answers)) quiz.finished = 'solved';
    else quiz.wrong++;
    render();
  });

  giveUpBtn.addEventListener('click', () => {
    if (!quiz || quiz.finished) return;
    if (!window.confirm('추리를 마치고 정답을 공개할까요?')) return;
    quiz.finished = 'gave-up';
    render();
  });

  saveBtn.addEventListener('click', () => {
    if (!quiz) return;
    const fileName = `${quiz.name.replace(/\.[^.]+$/, '')}_quiz-background.png`;
    const c = document.createElement('canvas');
    c.width = quiz.width; c.height = quiz.height;
    c.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(quiz.prep.background), quiz.width, quiz.height), 0, 0);
    c.toBlob((b) => {
      if (!b) return;
      const url = URL.createObjectURL(b);
      const a = document.createElement('a');
      a.href = url; a.download = fileName;
      document.body.append(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
    }, 'image/png');
  });

  function render() {
    if (!quiz) return;
    const q = quiz;
    const open = (id: string) => q.openedHints.has(id);
    canvas.width = q.width; canvas.height = q.height;
    const ctx = canvas.getContext('2d')!;
    if (q.finished) {
      ctx.putImageData(q.original, 0, 0);
    } else {
      ctx.putImageData(new ImageData(new Uint8ClampedArray(q.prep.background), q.width, q.height), 0, 0);
      const lay = document.createElement('canvas');
      lay.width = q.width; lay.height = q.height;
      const lctx = lay.getContext('2d')!;
      if (open('silhouette')) {
        const sil = lctx.createImageData(q.width, q.height);
        for (let i = 0; i < q.binary.length; i++) if (q.binary[i]) { sil.data[i * 4] = sil.data[i * 4 + 1] = sil.data[i * 4 + 2] = 24; sil.data[i * 4 + 3] = 235; }
        lctx.putImageData(sil, 0, 0);
        ctx.drawImage(lay, 0, 0);
      }
      if (open('tiles')) {
        const tileLayer = lctx.createImageData(q.width, q.height);
        for (const t of q.tiles) for (let y = t.y; y < t.y + t.height; y++) for (let x = t.x; x < t.x + t.width; x++) {
          const i = y * q.width + x;
          if (!q.binary[i]) continue;
          tileLayer.data.set(q.original.data.subarray(i * 4, i * 4 + 4), i * 4);
        }
        lctx.clearRect(0, 0, q.width, q.height);
        lctx.putImageData(tileLayer, 0, 0);
        ctx.drawImage(lay, 0, 0);
      }
      if (open('outline')) {
        const lw = Math.max(2, Math.round(Math.max(q.width, q.height) / 250));
        for (const [color, width] of [['#000', lw + 2], ['#fff', lw]] as const) {
          ctx.strokeStyle = color; ctx.lineWidth = width; ctx.lineJoin = 'round';
          for (const pts of q.prep.outlines) {
            ctx.beginPath();
            for (let k = 0; k < pts.length; k += 2) (k ? ctx.lineTo : ctx.moveTo).call(ctx, pts[k], pts[k + 1]);
            ctx.closePath(); ctx.stroke();
          }
        }
      }
    }
    colorsEl.replaceChildren();
    if (open('colors') || q.finished) {
      for (const c of q.prep.colors) {
        const sw = document.createElement('span');
        sw.className = 'swatch';
        sw.style.background = `rgb(${c.rgb.join(',')})`;
        sw.title = `rgb(${c.rgb.join(', ')}) · ${Math.round(c.share * 100)}%`;
        sw.textContent = `${Math.round(c.share * 100)}%`;
        colorsEl.append(sw);
      }
    }
    hintsEl.replaceChildren();
    const specs = describeSpecs(q.prep.specs);
    const visualMeta: Record<string, { value: string; detail: string; cv: string }> = {
      outline: { value: '외곽선 표시됨', detail: q.finished ? '정답 공개' : '캔버스 경계선 표시', cv: 'findContours' },
      colors: { value: `주요 ${q.prep.colors.length}색 추출`, detail: q.prep.colors.map((c) => `${Math.round(c.share * 100)}%`).join(' · '), cv: 'kmeans (K=3)' },
      silhouette: { value: '실루엣 표시됨', detail: q.finished ? '정답 공개' : '전경 영역 음영 표시', cv: 'GrabCut mask' },
      tiles: { value: '일부 조각 공개', detail: q.finished ? '정답 공개' : '원본 화소 일부 복원', cv: 'mask tiles' },
    };
    HINTS.forEach((h, i) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.dataset.hint = h.id;
      const used = open(h.id);
      const revealed = used || !!q.finished;
      const spec = specs.find((s) => s.id === h.id);
      const vmeta = visualMeta[h.id];
      const valText = spec?.value ?? vmeta?.value ?? '공개됨 ✓';
      const detText = spec?.detail ?? vmeta?.detail ?? (q.finished ? '정답 공개' : '사진 위에 표시 중');
      const cvTag = spec?.source ?? vmeta?.cv ?? 'OpenCV';
      b.className = 'hint-card' + (revealed ? ' is-open' : '') + (vmeta ? ' is-visual' : ' is-spec');
      b.setAttribute('aria-label', revealed ? `${h.label}: ${valText}` : `${h.label} 힌트 열기, 1점 추가`);
      b.setAttribute('aria-pressed', String(revealed));
      b.title = revealed ? `OpenCV: ${cvTag}` : `${h.label} 단서 열기 (+1점)`;
      const head = document.createElement('span'); head.className = 'hint-head';
      const label = document.createElement('span'); label.className = 'hint-label'; label.textContent = h.label;
      const badge = document.createElement('span'); badge.className = 'hint-badge'; badge.textContent = revealed ? cvTag : '+1';
      head.append(label, badge);
      const value = document.createElement('strong'); value.className = 'hint-value'; value.textContent = revealed ? valText : '?';
      const detail = document.createElement('small'); detail.textContent = revealed ? detText : '클릭해 단서 열기';
      b.append(head, value);
      if (revealed && h.id === 'colors' && q.prep.colors.length) {
        const dots = document.createElement('span'); dots.className = 'hint-color-dots';
        for (const c of q.prep.colors) {
          const d = document.createElement('i');
          d.style.background = `rgb(${c.rgb.join(',')})`;
          dots.append(d);
        }
        b.append(dots);
      }
      b.append(detail);
      b.disabled = used || !!q.finished;
      b.addEventListener('click', () => openHint(i));
      hintsEl.append(b);
    });
    const score = scoreOf(q.hintsUsed, q.guesses.length);
    scoreEl.textContent = `${score}점`;
    guessIn.disabled = giveUpBtn.disabled = !!q.finished;
    guessForm.querySelector('button')!.disabled = !!q.finished;
    $('quizNext').hidden = !q.finished;
    $('quizRating').textContent = q.finished === 'solved' ? `🏆 ${ratingOf(score)}` : q.finished === 'gave-up' ? '정답 공개됨' : '적은 단서로 도전하세요';
    $('quizProgress').textContent = `힌트 ${q.hintsUsed}개 · 추측 ${q.guesses.length}회`;
    const wrongEl = $('quizWrong'); wrongEl.replaceChildren();
    q.guesses.filter((g) => !isCorrect(g, q.answers)).forEach((g) => { const chip = document.createElement('span'); chip.className = 'wrong-chip'; chip.textContent = g; wrongEl.append(chip); });
    const last = q.guesses[q.guesses.length - 1];
    const solvedExtra = q.label && last && normalizeAnswer(last) !== normalizeAnswer(q.label) ? ` (대표명: ${q.label})` : '';
    statusEl.textContent = q.finished === 'solved' ? `정답입니다! "${last}"${solvedExtra} — 최종 ${score}점 · ${ratingOf(score)}`
      : q.finished === 'gave-up' ? `원래 사진과 모든 도감 단서를 공개했습니다. 정답: ${q.label ?? q.answers.join(' / ')}`
      : last ? `"${last}"는 오답입니다. 다른 도감 단서를 열어 보세요. (추측 +1점)` : '빈자리에 있던 상품은 무엇일까요? 필요한 도감 칸만 골라 열어 보세요.';
    statusEl.className = 'quiz-status' + (q.finished === 'solved' ? ' ok' : q.finished === 'gave-up' ? ' revealed' : '');
    creditEl.replaceChildren();
    if (q.credit) {
      // The file title and source URL name the product, so they are shown only after the answer is revealed.
      const l = document.createElement('a'); l.href = q.credit.licenseUrl; l.target = '_blank'; l.rel = 'noopener'; l.textContent = q.credit.license;
      if (q.finished) {
        const a = document.createElement('a'); a.href = q.credit.source; a.target = '_blank'; a.rel = 'noopener'; a.textContent = q.credit.title;
        creditEl.append('사진: ', a, ` — ${q.credit.author}, `, l, `. 변경: ${q.credit.changes}`);
      } else {
        creditEl.append(`사진: ${q.credit.author} (Wikimedia Commons), `, l, `. 변경: ${q.credit.changes} 사진 제목과 원본 링크는 정답 공개 후 표시합니다.`);
      }
    }
  }

  setInterval(refreshMake, 500); // reflect runtime/result state without coupling to main's render loop
  refreshMake();
  return { get state() { return quiz; }, playPack };
}
