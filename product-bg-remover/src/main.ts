import './styles.css';
import { clientToImage, containBox, coverCrop, fitWithin, rectFromPoints, roiTouchesBorder, validateRoi } from './core/coordinates';
import { applyMaskAlpha, compositeOver, hasTransparency, maskToRgba, solidBuffer } from './core/composite';
import { checkDecodedSize, precheckFile, WORK_MAX_SIDE } from './core/input';
import type { Point, Rect, SegmentResult, Stroke } from './core/types';
import { fnv1aHex } from './core/labels';
import { CancelledError, SegmentationEngine, type RuntimeState } from './opencv/loader';
import { SAMPLES } from './samples';
import { initQuiz } from './quiz-ui';

const APP_VERSION = '1.0.0';
const RNG_SEED = 12345;

// ---------- DOM ----------
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const runtimeEl = $('runtime');
const fileInput = $<HTMLInputElement>('file');
const samplesEl = $('samples');
const itersSel = $<HTMLSelectElement>('iters');
const runBtn = $<HTMLButtonElement>('run');
const recomputeBtn = $<HTMLButtonElement>('recompute');
const undoBtn = $<HTMLButtonElement>('undo');
const clearBtn = $<HTMLButtonElement>('clearStrokes');
const cancelBtn = $<HTMLButtonElement>('cancel');
const resetBtn = $<HTMLButtonElement>('reset');
const postChk = $<HTMLInputElement>('post');
const brush = $<HTMLInputElement>('brush');
const brushOut = $<HTMLOutputElement>('brushOut');
const strokeInfo = $('strokeInfo');
const stage = $<HTMLCanvasElement>('stage');
const overlay = $<HTMLCanvasElement>('overlay');
const emptyEl = $('empty');
const busyEl = $('busy');
const busyText = $('busyText');
const messageEl = $('message');
const bgColor = $<HTMLInputElement>('bgColor');
const bgFile = $<HTMLInputElement>('bgFile');
const bgInfo = $('bgInfo');
const sizeIn = $('sizeIn');
const sizeWork = $('sizeWork');
const timeInfo = $('timeInfo');
const saveBtn = $<HTMLButtonElement>('save');
const saveMaskBtn = $<HTMLButtonElement>('saveMask');
const saveJsonBtn = $<HTMLButtonElement>('saveJson');
const logEl = $('log');
const toolBtns = Array.from(document.querySelectorAll<HTMLButtonElement>('.tool'));
const tabBtns = Array.from(document.querySelectorAll<HTMLButtonElement>('.tabs button'));
const bgRadios = Array.from(document.querySelectorAll<HTMLInputElement>('input[name="bg"]'));

// ---------- State ----------
type Tool = 'rect' | 'fg' | 'bg';
type View = 'original' | 'result' | 'mask';
type Phase = 'idle' | 'image-ready' | 'processing' | 'result-ready' | 'recoverable-error';

interface ImageSession {
  imageId: number;
  name: string;
  origW: number;
  origH: number;
  work: ImageData; // RGBA at work resolution, orientation already applied by the decoder
  hadTransparency: boolean;
  roi: Rect | null;
  baseLabels: Uint8Array | null; // labels of the ROI-only run (seed base for corrections)
  baseRun: BaseRun | null; // how baseLabels were produced
  labels: Uint8Array | null; // latest 4-label mask
  binary: Uint8Array | null; // latest 0/255 mask
  strokes: Stroke[]; // current editing draft (may differ from what the result used)
  lastRun: RunRecord | null; // immutable record of the run that produced `binary`
}

/** Exact inputs of a successful run, deep-copied at request time. */
interface AppliedSettings {
  roi: Rect;
  iterations: number;
  postprocess: boolean;
  mode: 'rect' | 'mask';
  strokes: Stroke[];
  /** For mode 'mask': the ROI-only run whose labels were the seed base (corrections depend on it). */
  baseRun: BaseRun | null;
}

/** The GC_INIT_WITH_RECT run that produced baseLabels. Replaying it, then the strokes, reproduces a correction result. */
interface BaseRun {
  resultId: number;
  imageId: number;
  roi: Rect;
  iterations: number;
  postprocess: boolean;
  rngSeed: number;
  labelsFnv1a: string;
  opencvVersion: string;
}

interface RunRecord {
  resultId: number; // = jobId of the run that produced the current result
  applied: AppliedSettings;
  initMode: string;
  strokes: number;
  strokePoints: number;
  timings: SegmentResult['timings'];
  roundTripMs: number;
  labelCounts: number[];
  foregroundPixels: number;
  heapBytes: number;
  at: string;
}

let session: ImageSession | null = null;
let nextImageId = 1;
let nextJobId = 1;
// Selection tokens: issued when the user picks a file/sample, checked after every await (latest selection wins).
let loadSeq = 0;
let bgSeq = 0;
let phase: Phase = 'idle';
let tool: Tool = 'rect';
// ROI selection is armed only after pressing '배경 제거' (button then reads '제거하기'). Uploading a photo arms nothing.
let roiMode = false;
let view: View = 'original';
type BgKind = 'transparent' | 'solid' | 'image';
let bgKind: BgKind = 'transparent';
let bgImage: ImageBitmap | null = null;
let bgImageName = '';
let drag: { kind: 'rect'; start: Point; cur: Point } | { kind: 'stroke'; stroke: Stroke } | null = null;

const engine = new SegmentationEngine();

// ---------- Logging / messages ----------
function log(text: string) {
  const li = document.createElement('li');
  li.textContent = `${new Date().toLocaleTimeString('ko-KR')} ${text}`;
  logEl.prepend(li);
  while (logEl.children.length > 80) logEl.lastElementChild!.remove();
}
function showMessage(text: string, kind: 'error' | 'info' = 'info') {
  messageEl.textContent = text;
  messageEl.className = `message ${kind}`;
  messageEl.hidden = false;
  if (kind === 'error') log('오류: ' + text);
}
function clearMessage() { messageEl.hidden = true; messageEl.textContent = ''; }

const cloneStrokes = (list: readonly Stroke[]): Stroke[] => list.map((st) => ({ kind: st.kind, radius: st.radius, points: st.points.map((p) => ({ x: p.x, y: p.y })) }));
const sameStroke = (a: Stroke, b: Stroke) => JSON.stringify(a) === JSON.stringify(b);
/** True when the editing draft differs (by content, not count) from the strokes used by the current result. */
function hasPendingEdits(s: ImageSession): boolean {
  if (!s.binary || !s.lastRun) return false;
  const applied = s.lastRun.applied.strokes;
  return s.strokes.length !== applied.length || s.strokes.some((st, i) => !sameStroke(st, applied[i]));
}

// ---------- Runtime ----------
engine.onState = (s: RuntimeState) => {
  if (s.kind === 'loading') { runtimeEl.className = 'runtime loading'; runtimeEl.textContent = 'OpenCV 불러오는 중…'; }
  else if (s.kind === 'ready') {
    runtimeEl.className = 'runtime ready';
    runtimeEl.textContent = `OpenCV ${s.version} 준비됨`;
    log(`OpenCV.js ${s.version} 준비 (${Math.round(s.initMs)} ms, Worker)`);
  } else {
    runtimeEl.className = 'runtime failed';
    runtimeEl.textContent = 'OpenCV 불러오기 실패';
    showMessage(`OpenCV를 불러오지 못했습니다: ${s.message} 페이지를 새로 고쳐 주세요.`, 'error');
  }
  updateControls();
};

// ---------- Image input ----------
async function loadFile(file: Blob, name: string, token: number) {
  const stale = () => token !== loadSeq; // a newer selection was made meanwhile
  const head = new Uint8Array(await file.slice(0, 16).arrayBuffer());
  if (stale()) return;
  clearMessage();
  const pre = precheckFile(file.size, head);
  if (pre) { showMessage(pre, 'error'); return; }
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
  } catch {
    if (!stale()) showMessage('이미지를 해석할 수 없습니다. 손상된 파일일 수 있습니다. 다른 사진을 선택해 주세요.', 'error');
    return;
  }
  if (stale()) { bitmap.close(); return; }
  try {
    const sizeErr = checkDecodedSize(bitmap.width, bitmap.height);
    if (sizeErr) { showMessage(sizeErr, 'error'); return; }
    const { width, height } = fitWithin(bitmap.width, bitmap.height, WORK_MAX_SIDE);
    const c = document.createElement('canvas');
    c.width = width; c.height = height;
    const ctx = c.getContext('2d', { willReadFrequently: true });
    if (!ctx) throw new Error('Canvas를 만들 수 없습니다.');
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(bitmap, 0, 0, width, height);
    const work = ctx.getImageData(0, 0, width, height);

    // A new image invalidates the previous job and every per-image state.
    const hadResult = !!session?.binary;
    if (engine.busy) engine.cancel('새 사진을 넣어 이전 작업을 중단했습니다.');
    session = {
      imageId: nextImageId++, name, origW: bitmap.width, origH: bitmap.height, work,
      hadTransparency: hasTransparency(work.data), roi: null, baseLabels: null, baseRun: null, labels: null, binary: null,
      strokes: [], lastRun: null,
    };
    syncRoiInputs(null);
    roiMode = false;
    phase = 'image-ready';
    view = 'original';
    setTool('rect');
    stage.width = overlay.width = width;
    stage.height = overlay.height = height;
    sizeIn.textContent = `${bitmap.width} × ${bitmap.height}`;
    sizeWork.textContent = `${width} × ${height}${width !== bitmap.width ? ' (축소)' : ''}`;
    timeInfo.textContent = '-';
    log(`사진 불러옴: ${name} (${bitmap.width}×${bitmap.height} → ${width}×${height})`);
    const notes: string[] = [];
    if (hadResult) notes.push('이전 결과를 지우고 새 사진을 불러왔습니다.');
    if (session.hadTransparency) notes.push('이 사진에는 이미 투명한 부분이 있습니다. 원래 투명했던 픽셀은 결과에서도 투명하게 유지됩니다.');
    notes.push('"배경 제거"를 누른 뒤 상품 전체를 감싸도록 드래그하세요.');
    showMessage(notes.join(' '), 'info');
    render();
  } catch (e) {
    if (!stale()) showMessage(`사진을 준비하는 중 오류가 발생했습니다: ${(e as Error).message}`, 'error');
  } finally {
    bitmap.close();
  }
}

fileInput.addEventListener('change', () => {
  const f = fileInput.files?.[0];
  if (f) void loadFile(f, f.name, ++loadSeq);
  fileInput.value = ''; // allow choosing the same file again
});
// The central image box is the input: click it while it is empty, drop a file on it, or paste an image.
// Once a photo is loaded, clicks and drags on the box belong to ROI/brush work and never open the file dialog.
const stageWrap = $('stageWrap');
const isGame = () => document.body.classList.contains('game');
overlay.addEventListener('click', () => { if (!session && phase !== 'processing') fileInput.click(); });
stageWrap.addEventListener('keydown', (e) => {
  if ((e.key === 'Enter' || e.key === ' ') && e.target === stageWrap) { e.preventDefault(); fileInput.click(); }
});
const hasFiles = (e: DragEvent) => !!e.dataTransfer && Array.from(e.dataTransfer.types).includes('Files');
['dragenter', 'dragover'].forEach((t) => stageWrap.addEventListener(t, (e) => {
  if (!hasFiles(e as DragEvent)) return;
  e.preventDefault(); stageWrap.classList.add('over');
}));
['dragleave', 'drop'].forEach((t) => stageWrap.addEventListener(t, () => stageWrap.classList.remove('over')));
document.addEventListener('paste', (e) => {
  if (isGame()) return;
  const t = e.target;
  if (t instanceof Element && t.closest('input, textarea, select, [contenteditable="true"]')) return; // pasting text into a field
  const item = Array.from(e.clipboardData?.items ?? []).find((it) => it.kind === 'file' && it.type.startsWith('image/'));
  const f = item?.getAsFile();
  if (!f) return;
  e.preventDefault();
  void loadFile(f, f.name && f.name !== 'image.png' ? f.name : 'clipboard.png', ++loadSeq);
});
stageWrap.addEventListener('drop', (e) => {
  e.preventDefault();
  const f = (e as DragEvent).dataTransfer?.files?.[0];
  if (f) void loadFile(f, f.name, ++loadSeq);
});

for (const s of SAMPLES) {
  const b = document.createElement('button');
  b.type = 'button';
  b.textContent = s.label;
  b.title = s.credit;
  b.dataset.sample = s.id;
  b.addEventListener('click', async () => {
    const token = ++loadSeq; // issued at selection time, before the fetch
    try {
      const res = await fetch(s.url);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const blob = await res.blob();
      if (token !== loadSeq) return;
      await loadFile(blob, s.file, token);
    } catch (e) {
      if (token === loadSeq) showMessage(`샘플을 불러오지 못했습니다: ${(e as Error).message}`, 'error');
    }
  });
  samplesEl.append(b);
}
$('sampleCredits').textContent = '샘플: ' + SAMPLES.map((s) => `${s.label} — ${s.credit}`).join(' / ');

// ---------- Pointer: ROI and strokes ----------
function pointerToImage(e: PointerEvent): Point {
  const r = overlay.getBoundingClientRect();
  const box = containBox(r.left, r.top, r.width, r.height, overlay.width, overlay.height);
  return clientToImage(e.clientX, e.clientY, box, overlay.width, overlay.height);
}

overlay.addEventListener('pointerdown', (e) => {
  if (!session || phase === 'processing' || e.button !== 0) return;
  overlay.setPointerCapture(e.pointerId);
  const p = pointerToImage(e);
  if (tool === 'rect') {
    if (!roiMode) return; // not armed: uploading a photo must not start region selection
    drag = { kind: 'rect', start: p, cur: p };
  }
  else {
    if (!session.baseLabels) return;
    drag = { kind: 'stroke', stroke: { kind: tool, radius: Number(brush.value), points: [p] } };
  }
  drawOverlay();
});
overlay.addEventListener('pointermove', (e) => {
  if (!drag) return;
  const p = pointerToImage(e);
  if (drag.kind === 'rect') drag.cur = p;
  else {
    const pts = drag.stroke.points;
    const last = pts[pts.length - 1];
    if (Math.hypot(p.x - last.x, p.y - last.y) >= 1) pts.push(p);
  }
  drawOverlay();
});
function endDrag(e: PointerEvent) {
  if (!drag || !session) { drag = null; return; }
  if (overlay.hasPointerCapture(e.pointerId)) overlay.releasePointerCapture(e.pointerId);
  const d = drag;
  drag = null;
  if (d.kind === 'rect') {
    const r = rectFromPoints(d.start, d.cur, session.work.width, session.work.height);
    if (r.width < 2 && r.height < 2) { drawOverlay(); return; } // a click, not a drag
    applyRoi(r);
    return;
  } else {
    if (d.stroke.points.length > 0) {
      session.strokes.push(d.stroke);
      log(`${d.stroke.kind === 'fg' ? '살리기' : '지우기'} 획 추가 (${d.stroke.points.length}점, 반경 ${d.stroke.radius}px)`);
    }
  }
  render();
}
/** Validate and set a ROI (from a drag or the keyboard number inputs). A new ROI resets results and strokes. */
function applyRoi(r: Rect) {
  const s = session;
  if (!s || phase === 'processing') return;
  const err = validateRoi(r, s.work.width, s.work.height);
  if (err) { showMessage(err, 'error'); render(); return; }
  const changed = !!s.baseLabels;
  s.roi = r;
  roiMode = true;
  s.baseLabels = s.labels = s.binary = null; s.baseRun = null;
  s.strokes = []; s.lastRun = null;
  phase = 'image-ready';
  view = 'original';
  syncRoiInputs(r);
  log(`상품 영역: x=${r.x} y=${r.y} w=${r.width} h=${r.height}`);
  const warn = roiTouchesBorder(r, s.work.width, s.work.height)
    ? ' 사각형이 사진 가장자리에 닿았습니다. 가장자리 밖으로 잘린 상품은 분리가 어려우니 상품 주변에 여백이 있는 사진을 권장합니다.' : '';
  showMessage((changed ? '영역을 바꿔 이전 결과와 보정 획을 초기화했습니다. ' : '') + '"제거하기"를 누르세요.' + warn, 'info');
  render();
}

// Keyboard alternative for the ROI: integer x / y / width / height in work-image pixels.
const roiInputs = (['roiX', 'roiY', 'roiW', 'roiH'] as const).map((id) => $<HTMLInputElement>(id));
function syncRoiInputs(r: Rect | null) {
  const v = r ? [r.x, r.y, r.width, r.height] : ['', '', '', ''];
  roiInputs.forEach((el, i) => { el.value = String(v[i]); });
}
$('roiForm').addEventListener('submit', (e) => {
  e.preventDefault();
  if (!session) return;
  const [x, y, w, h] = roiInputs.map((el) => Number(el.value));
  if (![x, y, w, h].every((n) => Number.isFinite(n))) { showMessage('영역 숫자를 모두 입력해 주세요.', 'error'); return; }
  applyRoi({ x: Math.round(x), y: Math.round(y), width: Math.round(w), height: Math.round(h) });
});

overlay.addEventListener('pointerup', endDrag);
overlay.addEventListener('pointercancel', endDrag);

// ---------- Segmentation ----------
async function segment(mode: 'rect' | 'mask') {
  const s = session;
  if (!s || !s.roi || engine.state.kind !== 'ready' || engine.busy) return;
  const iterations = Number(itersSel.value);
  const postprocess = postChk.checked;
  // Snapshot every input now; the session is only updated when the run succeeds (failure/cancel keep the old state).
  const strokes = mode === 'mask' ? cloneStrokes(s.strokes) : [];
  const applied: AppliedSettings = { roi: { ...s.roi }, iterations, postprocess, mode, strokes,
    baseRun: mode === 'mask' && s.baseRun ? { ...s.baseRun, roi: { ...s.baseRun.roi } } : null };
  const dropsStrokes = mode === 'rect' && s.strokes.length > 0;
  const jobId = nextJobId++;
  const imageId = s.imageId;
  phase = 'processing';
  clearMessage();
  busyText.textContent = mode === 'rect' ? `GrabCut 계산 중… (반복 ${iterations}회)${dropsStrokes ? ' — 성공하면 보정 획이 초기화됩니다' : ''}` : `보정 반영해 다시 계산 중… (획 ${strokes.length}개)`;
  render();
  const t0 = performance.now();
  try {
    const res = await engine.segment({
      type: 'segment', jobId, imageId, width: s.work.width, height: s.work.height,
      rgba: s.work.data.slice().buffer, // copy: the original stays on the UI thread
      roi: s.roi, iterations, mode, baseLabels: mode === 'mask' && s.baseLabels ? s.baseLabels.slice().buffer : undefined,
      strokes, postprocess, rngSeed: RNG_SEED,
    });
    if (session !== s || res.imageId !== s.imageId) return; // stale
    const roundTripMs = performance.now() - t0;
    s.labels = new Uint8Array(res.labels);
    s.binary = new Uint8Array(res.binary);
    if (mode === 'rect') {
      s.baseLabels = new Uint8Array(s.labels);
      s.baseRun = { resultId: jobId, imageId, roi: { ...applied.roi }, iterations, postprocess, rngSeed: RNG_SEED,
        labelsFnv1a: fnv1aHex(s.baseLabels), opencvVersion: engine.state.kind === 'ready' ? engine.state.version : 'unknown' };
      if (dropsStrokes) { s.strokes = []; log('보정 획을 초기화했습니다.'); }
    }
    if (mode === 'rect') roiMode = false;
    const fgPixels = s.binary.reduce((n, v) => n + (v ? 1 : 0), 0);
    s.lastRun = {
      resultId: jobId, applied, initMode: res.initMode, strokes: strokes.length,
      strokePoints: strokes.reduce((n, st) => n + st.points.length, 0), timings: res.timings, roundTripMs,
      labelCounts: res.labelCounts, foregroundPixels: fgPixels, heapBytes: res.heapBytes, at: new Date().toISOString(),
    };
    phase = 'result-ready';
    view = 'result';
    timeInfo.textContent = `GrabCut ${Math.round(res.timings.grabCutMs)} ms · 전체 ${Math.round(roundTripMs)} ms`;
    log(`${res.initMode} 반복 ${iterations}회: GrabCut ${res.timings.grabCutMs.toFixed(0)} ms, 라벨 [${res.labelCounts.join(', ')}], 전경 ${fgPixels}px` +
      (postprocess ? ', 후처리 적용' : ''));
    if (fgPixels === 0) showMessage('전경이 하나도 남지 않았습니다. 영역을 다시 그리거나 "살리기" 획으로 상품을 표시해 주세요.', 'error');
    else if (mode === 'rect') showMessage((dropsStrokes ? '영역 기반으로 다시 분할해 보정 획을 초기화했습니다. ' : '') + '분리 완료. 잘못된 부분은 "＋ 살리기" / "－ 지우기"로 표시하고 "다시 계산"을 누르세요.', 'info');
  } catch (e) {
    if (session !== s) return;
    phase = s.binary ? 'result-ready' : e instanceof CancelledError ? 'image-ready' : 'recoverable-error';
    if (e instanceof CancelledError) { showMessage(e.message + ' 사진, 이전 결과, 보정 획은 그대로 남아 있습니다.', 'info'); log('작업 취소'); }
    else showMessage(`처리 실패: ${(e as Error).message} 사진, 이전 결과, 보정 획은 그대로 남아 있습니다.`, 'error');
  } finally {
    if (session === s) render();
  }
}

runBtn.addEventListener('click', () => {
  if (!session) return;
  if (!roiMode) { // 1st press: arm region selection
    roiMode = true;
    setTool('rect');
    view = 'original';
    showMessage('상품 전체를 감싸도록 사진 위에서 드래그한 뒤 "제거하기"를 누르세요.', 'info');
    render();
    return;
  }
  void segment('rect'); // 2nd press (with a ROI): run GrabCut
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && roiMode && !drag && phase !== 'processing') { roiMode = false; render(); }
});
recomputeBtn.addEventListener('click', () => void segment(session && session.strokes.length > 0 ? 'mask' : 'rect'));
cancelBtn.addEventListener('click', () => { if (engine.busy) engine.cancel(); });
undoBtn.addEventListener('click', () => {
  if (!session || session.strokes.length === 0) return;
  session.strokes.pop();
  log('마지막 획 취소');
  render();
});
clearBtn.addEventListener('click', () => {
  if (!session) return;
  session.strokes = [];
  log('보정 획 모두 지움');
  render();
});
resetBtn.addEventListener('click', () => {
  if (!session) return;
  if (engine.busy) engine.cancel('원본으로 되돌려 작업을 중단했습니다.');
  Object.assign(session, { roi: null, baseLabels: null, baseRun: null, labels: null, binary: null, strokes: [], lastRun: null });
  syncRoiInputs(null);
  roiMode = false;
  phase = 'image-ready';
  view = 'original';
  setTool('rect');
  timeInfo.textContent = '-';
  showMessage('원본 상태로 되돌렸습니다. "배경 제거"를 눌러 영역을 다시 지정하세요.', 'info');
  log('원본으로 되돌림');
  render();
});

// ---------- Tools / view / background ----------
function setTool(t: Tool) {
  tool = t;
  for (const b of toolBtns) b.setAttribute('aria-checked', String(b.dataset.tool === t));
  overlay.style.cursor = t === 'rect' ? 'crosshair' : 'cell';
}
for (const b of toolBtns) b.addEventListener('click', () => {
  setTool(b.dataset.tool as Tool);
  if (b.dataset.tool === 'rect' && session && phase !== 'processing') { roiMode = true; render(); }
});
brush.addEventListener('input', () => { brushOut.textContent = `${brush.value} px`; });
for (const b of tabBtns) b.addEventListener('click', () => { view = b.dataset.view as View; render(); });
for (const r of bgRadios) r.addEventListener('change', () => {
  if (!r.checked) return;
  if (r.value === 'image' && !bgImage) {
    showMessage('먼저 "배경 이미지 선택"으로 배경 사진을 넣어 주세요.', 'error');
    bgRadios.find((x) => x.value === bgKind)!.checked = true;
    return;
  }
  bgKind = r.value as typeof bgKind;
  render();
});
bgColor.addEventListener('input', () => {
  bgKind = 'solid';
  bgRadios.find((x) => x.value === 'solid')!.checked = true;
  render();
});
bgFile.addEventListener('change', async () => {
  const f = bgFile.files?.[0];
  bgFile.value = '';
  if (!f) return;
  const token = ++bgSeq; // latest background selection wins
  const pre = precheckFile(f.size, new Uint8Array(await f.slice(0, 16).arrayBuffer()));
  if (token !== bgSeq) return;
  if (pre) { showMessage('배경 이미지: ' + pre, 'error'); return; }
  try {
    const bmp = await createImageBitmap(f, { imageOrientation: 'from-image' });
    if (token !== bgSeq) { bmp.close(); return; }
    const err = checkDecodedSize(bmp.width, bmp.height);
    if (err) { bmp.close(); showMessage('배경 이미지: ' + err, 'error'); return; }
    bgImage?.close();
    bgImage = bmp;
    bgImageName = f.name;
    bgKind = 'image';
    bgRadios.find((x) => x.value === 'image')!.checked = true;
    bgInfo.textContent = `배경 이미지: ${f.name} (${bmp.width}×${bmp.height}). 비율을 유지해 가운데를 채웁니다. 새 상품 사진을 넣어도 배경은 유지됩니다.`;
    log(`배경 이미지 선택: ${f.name}`);
    render();
  } catch {
    if (token === bgSeq) showMessage('배경 이미지를 해석할 수 없습니다. 다른 파일을 선택해 주세요.', 'error');
  }
});

// ---------- Rendering ----------
function stageCtx() { return stage.getContext('2d', { willReadFrequently: true })!; }

/** Final output pixels at work resolution (no checkerboard). Null when there is no result. */
function buildOutputPixels(): ImageData | null {
  const s = session;
  if (!s || !s.binary) return null;
  const { width: w, height: h } = s.work;
  const fg = applyMaskAlpha(s.work.data, s.binary);
  if (bgKind === 'transparent') return new ImageData(fg, w, h);
  let bg: Uint8ClampedArray;
  if (bgKind === 'solid') bg = solidBuffer(w, h, bgColor.value);
  else {
    if (!bgImage) return new ImageData(fg, w, h);
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    const ctx = c.getContext('2d', { willReadFrequently: true })!;
    const crop = coverCrop(bgImage.width, bgImage.height, w, h);
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(bgImage, crop.x, crop.y, crop.width, crop.height, 0, 0, w, h);
    bg = ctx.getImageData(0, 0, w, h).data;
  }
  return new ImageData(compositeOver(fg, bg), w, h);
}

function drawChecker(ctx: CanvasRenderingContext2D, w: number, h: number) {
  const size = Math.max(8, Math.round(Math.max(w, h) / 60));
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = '#d9dde5';
  for (let y = 0; y < h; y += size) for (let x = (y / size) % 2 ? size : 0; x < w; x += size * 2) ctx.fillRect(x, y, size, size);
}

function drawStage() {
  const s = session;
  const ctx = stageCtx();
  if (!s) { ctx.clearRect(0, 0, stage.width, stage.height); return; }
  const { width: w, height: h } = s.work;
  if (view === 'original' || !s.binary) { ctx.putImageData(s.work, 0, 0); return; }
  if (view === 'mask') { ctx.putImageData(new ImageData(maskToRgba(s.binary), w, h), 0, 0); return; }
  const out = buildOutputPixels()!;
  if (bgKind === 'transparent') {
    // Checkerboard is drawn only on the display canvas; the exported PNG keeps real alpha.
    drawChecker(ctx, w, h);
    const tmp = document.createElement('canvas');
    tmp.width = w; tmp.height = h;
    tmp.getContext('2d')!.putImageData(out, 0, 0);
    ctx.drawImage(tmp, 0, 0);
  } else ctx.putImageData(out, 0, 0);
}

function drawStroke(ctx: CanvasRenderingContext2D, st: Stroke, alpha: number) {
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.strokeStyle = ctx.fillStyle = st.kind === 'fg' ? '#12a150' : '#d6336c';
  ctx.lineWidth = st.radius * 2;
  ctx.lineCap = ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(st.points[0].x, st.points[0].y);
  if (st.points.length === 1) ctx.lineTo(st.points[0].x + 0.01, st.points[0].y);
  for (const p of st.points.slice(1)) ctx.lineTo(p.x, p.y);
  ctx.stroke();
  ctx.restore();
}

function drawOverlay() {
  const ctx = overlay.getContext('2d')!;
  ctx.clearRect(0, 0, overlay.width, overlay.height);
  const s = session;
  if (!s) return;
  const lw = Math.max(2, Math.round(Math.max(overlay.width, overlay.height) / 300));
  const roi = drag?.kind === 'rect' ? rectFromPoints(drag.start, drag.cur, overlay.width, overlay.height) : s.roi;
  if (roi && (view === 'original' || drag?.kind === 'rect')) {
    ctx.save();
    ctx.lineWidth = lw;
    ctx.setLineDash([lw * 4, lw * 3]);
    ctx.strokeStyle = '#000';
    ctx.strokeRect(roi.x + 0.5, roi.y + 0.5, roi.width, roi.height);
    ctx.strokeStyle = '#ffb703';
    ctx.lineDashOffset = lw * 3.5;
    ctx.strokeRect(roi.x + 0.5, roi.y + 0.5, roi.width, roi.height);
    ctx.restore();
  }
  if (view !== 'mask') {
    const applied = s.lastRun?.applied.strokes ?? [];
    s.strokes.forEach((st, i) => drawStroke(ctx, st, applied[i] && sameStroke(st, applied[i]) ? 0.35 : 0.6));
    if (drag?.kind === 'stroke') drawStroke(ctx, drag.stroke, 0.6);
  }
}

function updateControls() {
  const ready = engine.state.kind === 'ready';
  const s = session;
  const busy = phase === 'processing';
  const hasResult = !!s?.binary;
  runBtn.disabled = !ready || busy || !s || (roiMode && !s.roi);
  runBtn.textContent = roiMode ? '✂ 제거하기' : '✂ 배경 제거';
  runBtn.setAttribute('aria-pressed', String(roiMode));
  overlay.classList.toggle('armed', roiMode || tool !== 'rect');
  for (const b of toolBtns) b.disabled = busy || !s || (b.dataset.tool !== 'rect' && !s.baseLabels);
  undoBtn.disabled = busy || !s || s.strokes.length === 0;
  clearBtn.disabled = undoBtn.disabled;
  recomputeBtn.disabled = !ready || busy || !s?.baseLabels;
  cancelBtn.disabled = !busy;
  resetBtn.disabled = !s || (!s.roi && !hasResult);
  fileInput.disabled = false; // a new image may always replace the current one (cancels a running job)
  itersSel.disabled = busy;
  saveBtn.disabled = saveMaskBtn.disabled = saveJsonBtn.disabled = busy || !hasResult;
  for (const b of tabBtns) {
    b.disabled = b.dataset.view !== 'original' && !hasResult;
    b.setAttribute('aria-selected', String(b.dataset.view === view));
  }
  busyEl.hidden = !busy;
  emptyEl.hidden = !!s;
  if (s) {
    const pending = hasPendingEdits(s);
    strokeInfo.textContent = s.baseLabels
      ? `보정 획 ${s.strokes.length}개${pending ? ' — 아직 결과에 반영되지 않았습니다. "다시 계산"을 누르세요.' : ''}`
      : '배경 제거를 한 번 실행하면 보정 도구를 쓸 수 있습니다.';
  } else strokeInfo.textContent = '';
}

function render() {
  document.body.classList.toggle('has-image', !!session);
  drawStage();
  drawOverlay();
  updateControls();
}

// ---------- Export ----------
function baseName(s: ImageSession) { return s.name.replace(/\.[^.]+$/, '').replace(/[^\w\-가-힣]+/g, '_').slice(0, 60); }

/** Everything an export needs, frozen at click time (before any await), so file name, content and log always agree. */
interface ExportSnapshot { session: ImageSession; name: string; resultId: number; bgKind: BgKind; color: string; bgImageName: string; pending: boolean }
function exportSnapshot(): ExportSnapshot | null {
  const s = session;
  if (!s?.binary || !s.lastRun) return null;
  return { session: s, name: baseName(s), resultId: s.lastRun.resultId, bgKind, color: bgColor.value, bgImageName, pending: hasPendingEdits(s) };
}
function afterExportNotice(snap: ExportSnapshot, what: string) {
  if (session !== snap.session) showMessage(`저장하는 동안 사진이 바뀌었습니다. 저장된 ${what}은 이전 사진 "${snap.session.name}"의 결과(${snap.name}_r${snap.resultId})입니다.`, 'info');
  else if (snap.pending) showMessage(`보정 획 변경이 아직 반영되지 않았습니다. 저장된 ${what}은 마지막 "다시 계산" 결과(r${snap.resultId})입니다.`, 'info');
}

function download(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

function canvasToPng(img: ImageData): Promise<Blob> {
  const c = document.createElement('canvas');
  c.width = img.width; c.height = img.height;
  c.getContext('2d')!.putImageData(img, 0, 0);
  return new Promise((resolve, reject) => c.toBlob((b) => (b ? resolve(b) : reject(new Error('PNG를 만들지 못했습니다.'))), 'image/png'));
}

/** Decode the produced PNG again and check size and alpha before offering it (catches silent canvas problems). */
async function verifyPng(blob: Blob, expect: ImageData): Promise<void> {
  const bmp = await createImageBitmap(blob, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
  try {
    if (bmp.width !== expect.width || bmp.height !== expect.height) throw new Error('저장 파일 크기가 결과와 다릅니다.');
    const c = document.createElement('canvas');
    c.width = bmp.width; c.height = bmp.height;
    const ctx = c.getContext('2d', { willReadFrequently: true })!;
    ctx.drawImage(bmp, 0, 0);
    const got = ctx.getImageData(0, 0, c.width, c.height).data;
    for (let j = 3; j < got.length; j += 4) {
      if ((got[j] === 0) !== (expect.data[j] === 0)) throw new Error('저장 파일의 투명도가 결과와 다릅니다.');
    }
  } finally {
    bmp.close();
  }
}

saveBtn.addEventListener('click', async () => {
  try {
    const snap = exportSnapshot();
    const out = buildOutputPixels(); // pixels from the same synchronous moment as the snapshot
    if (!snap || !out) return;
    const suffix = snap.bgKind === 'transparent' ? 'transparent' : snap.bgKind === 'solid' ? `solid-${snap.color.slice(1)}` : 'bg-image';
    const blob = await canvasToPng(out);
    await verifyPng(blob, out);
    download(blob, `${snap.name}_r${snap.resultId}_${suffix}.png`);
    log(`PNG 저장: ${snap.name}_r${snap.resultId}, ${out.width}×${out.height}, 배경=${snap.bgKind}${snap.bgKind === 'image' ? ` (${snap.bgImageName})` : ''}`);
    afterExportNotice(snap, 'PNG');
  } catch (e) {
    showMessage(`저장 실패: ${(e as Error).message}`, 'error');
  }
});
saveMaskBtn.addEventListener('click', async () => {
  try {
    const snap = exportSnapshot();
    if (!snap) return;
    const s = snap.session;
    const img = new ImageData(maskToRgba(s.binary!), s.work.width, s.work.height);
    const blob = await canvasToPng(img);
    download(blob, `${snap.name}_r${snap.resultId}_mask.png`);
    log(`마스크 PNG 저장: ${snap.name}_r${snap.resultId}`);
    afterExportNotice(snap, '마스크');
  } catch (e) {
    showMessage(`저장 실패: ${(e as Error).message}`, 'error');
  }
});
saveJsonBtn.addEventListener('click', () => {
  const s = session;
  if (!s?.lastRun) return;
  const st = engine.state;
  const data = {
    app: { name: 'product-bg-remover', version: APP_VERSION },
    opencv: st.kind === 'ready' ? { version: st.version, initMs: Math.round(st.initMs), rngSeedSupported: st.hasSetRNGSeed } : null,
    image: { name: s.name, original: [s.origW, s.origH], work: [s.work.width, s.work.height], hadTransparency: s.hadTransparency },
    // `run.applied` = exact inputs of the result (PNG / mask). `pendingDraft` = edits made since then, NOT in the result.
    run: { ...s.lastRun, rngSeed: RNG_SEED },
    pendingDraft: hasPendingEdits(s) ? { note: '결과에 반영되지 않은 편집 중 보정 획', strokes: cloneStrokes(s.strokes) } : null,
    background: { kind: bgKind, color: bgColor.value, image: bgKind === 'image' ? bgImageName : null },
    userAgent: navigator.userAgent,
  };
  download(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }), `${baseName(s)}_r${s.lastRun.resultId}_run.json`);
  log('실행 설정 JSON 저장');
});

// ---------- Mode switch: 누끾기 (normal) <-> 누끼피디아 (game) ----------
const modeToggle = $<HTMLButtonElement>('modeToggle');
const modeState = $('modeState');
const normalView = $('normalView');
const gameView = $('gameView');
function setMode(game: boolean, focus = false) {
  modeToggle.setAttribute('aria-checked', String(game));
  modeState.textContent = game ? 'ON' : 'OFF';
  normalView.hidden = game;
  gameView.hidden = !game;
  document.body.classList.toggle('game', game);
  document.title = game ? '누끼피디아 — 사라진 상품을 맞히는 백과사전' : '누끾기 — 제품 사진 배경 제거기';
  const want = game ? '#game' : '';
  if (location.hash !== want && !(game && location.hash.startsWith('#wiki'))) history.replaceState(null, '', want || location.pathname);
  if (focus) (game ? $('wikiQuiz') : modeToggle).scrollIntoView({ block: 'nearest' });
  render();
}
modeToggle.addEventListener('click', () => setMode(modeToggle.getAttribute('aria-checked') !== 'true', true));
$('toNormal').addEventListener('click', () => setMode(false, true));
setMode(location.hash === '#game' || location.hash.startsWith('#wiki'));

// Extension: "배경 퀴즈" uses the applied result (lastRun) of the current photo.
const quizUi = initQuiz({
  engine,
  log,
  getSource: () => {
    const s = session;
    if (!s?.binary || !s.lastRun || phase === 'processing') return null;
    return { imageId: s.imageId, name: s.name, width: s.work.width, height: s.work.height, rgba: s.work.data, binary: s.binary, pending: hasPendingEdits(s) };
  },
});

// Expose read-only state for automated browser checks (no behaviour depends on it).
(window as unknown as { __app: unknown }).__app = {
  get phase() { return phase; },
  get runtime() { return engine.state; },
  get session() { return session; },
  get view() { return view; },
  get quiz() { return quizUi.state; },
  playPack: (id?: string) => quizUi.playPack(id),
  get roiMode() { return roiMode; },
  get mode() { return document.body.classList.contains('game') ? 'game' : 'normal'; },
};

engine.start();
render();
