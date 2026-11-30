// End-to-end browser check of the production build (dist/) in headless Chromium.
// Usage: npm run build && npm run e2e   (optionally: BASE_URL=https://<deployed-site> npm run e2e)
// Writes evidence/e2e-result.json and downloaded PNGs to evidence/e2e-downloads/, then verifies PNG pixels with Python.
import { ROOT as ROOT_DIR, PYTHON, loadPlaywright } from './_env.mjs';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, rmSync, writeFileSync, readFileSync, openSync, writeSync, closeSync } from 'node:fs';
import { join } from 'node:path';
import { serve } from './static_server.mjs';

const playwright = loadPlaywright();
const { chromium } = playwright;

const ROOT = ROOT_DIR;
const INPUTS = join(ROOT, 'tests/browser-inputs');
const OUT = process.env.E2E_OUT_DIR || join(ROOT, 'evidence');
const DL = join(OUT, 'e2e-downloads');
rmSync(DL, { recursive: true, force: true });
mkdirSync(DL, { recursive: true });
const tooBig = join(INPUTS, 'too-big.png');
if (!existsSync(tooBig)) { // 16 MB file with a PNG signature (kept out of git)
  const fd = openSync(tooBig, 'w'); writeSync(fd, readFileSync(join(INPUTS, 'portrait.png')).subarray(0, 8)); writeSync(fd, Buffer.alloc(16 * 1024 * 1024)); closeSync(fd);
}

const results = [];
const check = (name, ok, detail = '') => { results.push({ name, ok: !!ok, detail }); console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ' — ' + detail : ''}`); };

let server = null;
let base = process.env.BASE_URL;
if (!base) { server = await serve(join(ROOT, 'dist'), 4321); base = 'http://localhost:4321'; }

const browser = await chromium.launch();
const context = await browser.newContext({ acceptDownloads: true, viewport: { width: 1366, height: 900 } });
const page = await context.newPage();
const consoleErrors = [];
page.on('pageerror', (e) => consoleErrors.push(String(e)));
page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(m.text()); });
const requests = [];
page.on('request', (r) => requests.push({ url: r.url(), method: r.method() }));

const app = (expr) => page.evaluate(expr);
const phase = () => app(() => window.__app.phase);
const message = () => page.locator('#message').textContent();
async function waitPhase(p, timeout = 90_000) { await page.waitForFunction((x) => window.__app.phase === x, p, { timeout }); }
// Files are passed as in-memory payloads, not paths: Playwright on Linux does not fire `change` for paths with
// non-ASCII characters (e.g. an unzipped submission under a Korean folder name). Real users pick files via the OS dialog.
const filePayload = (file) => ({ name: file, mimeType: file.endsWith('.jpg') ? 'image/jpeg' : 'image/png', buffer: readFileSync(join(INPUTS, file)) });
async function upload(file) { await page.setInputFiles('#file', filePayload(file)); await page.waitForTimeout(400); }

/** Image pixel coordinates -> page coordinates through the letterboxed overlay canvas. */
async function toClient(x, y) {
  return page.evaluate(([x, y]) => {
    const c = document.getElementById('overlay');
    const r = c.getBoundingClientRect();
    const s = Math.min(r.width / c.width, r.height / c.height);
    const left = r.left + (r.width - c.width * s) / 2;
    const top = r.top + (r.height - c.height * s) / 2;
    return { x: left + x * s, y: top + y * s };
  }, [x, y]);
}
async function dragImage(points) {
  // A user arms region selection with '배경 제거' first; strokes (살리기/지우기) need no arming.
  if (await page.evaluate(() => !!window.__app.session && !window.__app.roiMode && document.querySelector('.tool[aria-checked="true"]')?.dataset.tool === 'rect' && !document.body.classList.contains('game'))) await page.click('#run');
  await page.locator('#stageWrap').evaluate((el) => el.scrollIntoView({ block: 'start' }));
  const p0 = await toClient(...points[0]);
  await page.mouse.move(p0.x, p0.y);
  await page.mouse.down();
  for (const pt of points.slice(1)) { const p = await toClient(...pt); await page.mouse.move(p.x, p.y, { steps: 8 }); }
  await page.mouse.up();
}
async function save(button, name) {
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click(button)]);
  const path = join(DL, name);
  await dl.saveAs(path);
  return path;
}

try {
  // 1. Initial load: processing disabled until OpenCV is ready.
  const t0 = Date.now();
  await page.goto(base + '/');
  const disabledEarly = await page.locator('#run').isDisabled();
  await page.waitForFunction(() => window.__app.runtime.kind === 'ready', null, { timeout: 120_000 });
  const rt = await app(() => window.__app.runtime);
  check('F01 runtime: run button disabled before ready, then OpenCV ready', disabledEarly && rt.kind === 'ready',
    `version ${rt.version}, worker init ${Math.round(rt.initMs)} ms, page→ready ${Date.now() - t0} ms, setRNGSeed=${rt.hasSetRNGSeed}`);

  // 1b. The central image box is the input: click while empty opens the file dialog; samples sit beside the legend.
  let choosers = 0;
  page.on('filechooser', () => { choosers++; });
  const [fc] = await Promise.all([page.waitForEvent('filechooser', { timeout: 5000 }), page.click('#overlay')]);
  const foot = await page.evaluate(() => { const c = document.querySelector('.center').getBoundingClientRect(), l = document.querySelector('.legend').getBoundingClientRect(), sm = document.querySelector('.stage-foot .samples').getBoundingClientRect();
    return { sameRow: Math.abs(l.top - sm.top) < 6, inside: sm.right <= c.right && sm.left >= c.left, leftPanelDrop: !!document.getElementById('drop') }; });
  check('image box: click while empty opens the file dialog; sample buttons on the legend row inside the box; old input panel removed',
    !!fc && foot.sameRow && foot.inside && !foot.leftPanelDrop, JSON.stringify(foot));

  // 1c. Uploading does not arm region selection; '배경 제거' arms it and becomes '제거하기' with the same size; equal box heights.
  await page.click('button[data-sample="synthetic-cluttered"]');
  await page.waitForFunction(() => window.__app.session?.name === 'synthetic-cluttered.png');
  const pre = { label: (await page.locator('#run').textContent()).trim(), box: await page.locator('#run').boundingBox(), enabled: await page.locator('#run').isEnabled() };
  { const a = await toClient(100, 60), b = await toClient(300, 300); await page.mouse.move(a.x, a.y); await page.mouse.down(); await page.mouse.move(b.x, b.y, { steps: 6 }); await page.mouse.up(); }
  const roiUnarmed = await app(() => window.__app.session.roi);
  await page.click('#run');
  const armed = { label: (await page.locator('#run').textContent()).trim(), box: await page.locator('#run').boundingBox(), disabled: await page.locator('#run').isDisabled(), mode: await app(() => window.__app.roiMode) };
  const heights = await page.evaluate(() => ['.steps', '.center', '.side'].map((q) => Math.round(document.querySelector(q).getBoundingClientRect().height)));
  await page.keyboard.press('Escape');
  check('upload does not arm ROI; 배경 제거 → 제거하기 (same size, disabled until a ROI); the three top boxes have the centre box height',
    pre.label === '✂ 배경 제거' && pre.enabled && roiUnarmed === null && armed.label === '✂ 제거하기' && armed.disabled && armed.mode === true &&
    Math.abs(pre.box.width - armed.box.width) < 1 && Math.abs(pre.box.height - armed.box.height) < 1 && heights[0] === heights[1] && heights[1] === heights[2],
    JSON.stringify({ pre: pre.label, armed: armed.label, heights }));

  // 2. Sample → ROI → GrabCut → transparent PNG.
  await page.click('button[data-sample="synthetic-simple"]');
  await page.waitForFunction(() => window.__app.session?.work.width === 480);
  await dragImage([[330, 320], [150, 40]]); // drag from bottom-right to top-left: direction must not matter
  const roi = await app(() => window.__app.session.roi);
  const choosersAfterRoi = choosers;
  check('F03 ROI from reverse drag maps to image pixels', roi && Math.abs(roi.x - 150) <= 1 && Math.abs(roi.y - 40) <= 1 &&
    Math.abs(roi.width - 180) <= 2 && Math.abs(roi.height - 280) <= 2, JSON.stringify(roi));
  await page.mouse.click((await toClient(240, 200)).x, (await toClient(240, 200)).y); // a plain click on the loaded image
  check('image box: with a photo loaded, ROI drags and clicks never open the file dialog', choosersAfterRoi === 1 && choosers === 1 &&
    (await app(() => window.__app.session.name)) === 'synthetic-simple.png', `file dialogs opened: ${choosers}`);
  await dragImage([[330, 320], [150, 40]]);
  await page.click('#run');
  await waitPhase('result-ready');
  const run1 = await app(() => window.__app.session.lastRun);
  check('F04 real GrabCut result (GC_INIT_WITH_RECT, labels 0..3, non-empty foreground)',
    run1.initMode === 'GC_INIT_WITH_RECT' && run1.foregroundPixels > 0 && run1.labelCounts.length === 4,
    `iterations ${run1.iterations}, grabCut ${run1.timings.grabCutMs.toFixed(0)} ms, labels [${run1.labelCounts}], fg ${run1.foregroundPixels}px`);
  const pngTransparent = await save('#save', 'simple_transparent.png');
  const pngMask = await save('#saveMask', 'simple_mask.png');
  const jsonPath = await save('#saveJson', 'simple_run.json');
  const runJson = JSON.parse(readFileSync(jsonPath, 'utf8'));
  check('F11 run settings JSON has ROI, iterations, timings, OpenCV version',
    runJson.run.applied.roi && runJson.run.applied.iterations === 3 && runJson.run.timings.grabCutMs > 0 && runJson.opencv.version === '4.13.0' && runJson.pendingDraft === null);
  const appBinaryCount = await app(() => window.__app.session.binary.reduce((n, v) => n + (v ? 1 : 0), 0));

  // 3. Corrections: fg + bg strokes, recompute with GC_INIT_WITH_MASK, undo.
  const before = await app(() => Array.from(window.__app.session.binary));
  await page.click('.tool[data-tool="bg"]');
  await dragImage([[180, 60], [300, 60]]);
  await page.click('.tool[data-tool="fg"]');
  await dragImage([[240, 150], [240, 250]]);
  const nStrokes = await app(() => window.__app.session.strokes.length);
  await page.click('#recompute');
  await waitPhase('result-ready');
  const run2 = await app(() => window.__app.session.lastRun);
  const after = await app(() => Array.from(window.__app.session.binary));
  const changed = before.reduce((n, v, i) => n + (v !== after[i] ? 1 : 0), 0);
  const seedRespected = await app(() => {
    const s = window.__app.session; const w = s.work.width;
    return s.labels[60 * w + 240] === 0 && s.labels[200 * w + 240] === 1; // strokes are hard constraints GC_BGD / GC_FGD
  });
  check('F05 strokes → GC_INIT_WITH_MASK recompute, strokes kept as GC_BGD/GC_FGD', nStrokes === 2 && run2.initMode === 'GC_INIT_WITH_MASK' && run2.strokes === 2 && seedRespected,
    `${changed} pixels changed vs ROI-only result`);
  await page.click('#undo');
  const afterUndo = await app(() => ({ n: window.__app.session.strokes.length, kinds: window.__app.session.strokes.map((s) => s.kind) }));
  check('F05 undo removes the last stroke and keeps earlier seeds', afterUndo.n === 1 && afterUndo.kinds[0] === 'bg', JSON.stringify(afterUndo));
  await page.click('#recompute');
  await waitPhase('result-ready');
  check('F05 recompute after undo uses the remaining stroke', (await app(() => window.__app.session.lastRun.strokes)) === 1);

  // 3b. Codex R3: applied result vs editing draft must be tracked by content, not by count.
  const appliedA = await app(() => JSON.stringify(window.__app.session.lastRun.applied.strokes));
  await page.click('#undo');
  await page.click('.tool[data-tool="fg"]');
  await dragImage([[200, 300], [280, 300]]); // stroke B, same count as before
  const infoB = (await page.locator('#strokeInfo').textContent()).trim();
  const jsonB = JSON.parse(readFileSync(await save('#saveJson', 'pending_draft_run.json'), 'utf8'));
  check('R3 undo + new stroke (same count) is shown as not applied; JSON keeps applied A and lists B as pending draft',
    /반영되지/.test(infoB) && JSON.stringify(jsonB.run.applied.strokes) === appliedA && jsonB.pendingDraft &&
    jsonB.pendingDraft.strokes.length === 1 && jsonB.pendingDraft.strokes[0].points[0].y === 300, infoB);
  await page.click('#clearStrokes');
  check('R3 clearing all strokes after a stroke result is pending too', /반영되지/.test(await page.locator('#strokeInfo').textContent()));
  await page.click('#recompute'); // 0 strokes -> ROI-only run again
  await waitPhase('result-ready');
  check('R3 recompute with no strokes applies the empty draft', !/반영되지/.test(await page.locator('#strokeInfo').textContent()) &&
    (await app(() => window.__app.session.lastRun.applied.mode)) === 'rect');

  // 3c. Keyboard ROI (Codex note on keyboard operation).
  await page.click('#reset');
  await page.locator('.roi-keys summary').click();
  await page.fill('#roiX', '150'); await page.fill('#roiY', '40'); await page.fill('#roiW', '180'); await page.fill('#roiH', '280');
  await page.press('#roiH', 'Enter');
  const kroi = await app(() => window.__app.session.roi);
  await page.fill('#roiW', '480'); await page.fill('#roiX', '0'); await page.fill('#roiY', '0'); await page.fill('#roiH', '360');
  await page.press('#roiH', 'Enter');
  const kmsg = (await message()).trim();
  check('keyboard ROI: number inputs set the ROI; invalid full-image ROI refused', JSON.stringify(kroi) === JSON.stringify({ x: 150, y: 40, width: 180, height: 280 }) &&
    JSON.stringify(await app(() => window.__app.session.roi)) === JSON.stringify(kroi) && /사진 전체와 같습니다/.test(kmsg), JSON.stringify(kroi));
  await page.click('#run');
  await waitPhase('result-ready');

  // 4. Solid and image backgrounds.
  await page.locator('#bgColor').evaluate((el) => { el.value = '#00ff00'; el.dispatchEvent(new Event('input', { bubbles: true })); });
  const pngSolid = await save('#save', 'simple_solid.png');
  await page.setInputFiles('#bgFile', filePayload('background-gradient.png'));
  await page.waitForFunction(() => document.querySelector('input[name="bg"][value="image"]').checked);
  const pngImage = await save('#save', 'simple_bgimage.png');
  await page.click('input[name="bg"][value="transparent"]');
  const finalMask = await save('#saveMask', 'simple_mask_final.png');

  // 5. Viewport change: ROI still maps to the same pixels (mobile width).
  await page.setViewportSize({ width: 390, height: 844 });
  await page.click('#reset');
  await page.locator('#stageWrap').scrollIntoViewIfNeeded();
  await dragImage([[100, 50], [400, 300]]);
  const roiMobile = await app(() => window.__app.session.roi);
  check('F03 ROI mapping at 390 px viewport', roiMobile && Math.abs(roiMobile.x - 100) <= 2 && Math.abs(roiMobile.y - 50) <= 2 &&
    Math.abs(roiMobile.x + roiMobile.width - 400) <= 2 && Math.abs(roiMobile.y + roiMobile.height - 300) <= 2, JSON.stringify(roiMobile));
  await page.setViewportSize({ width: 1366, height: 900 });

  // 6. Portrait and small-with-alpha inputs.
  await upload('portrait.png');
  const portrait = await app(() => [window.__app.session.work.width, window.__app.session.work.height, window.__app.session.origW]);
  await dragImage([[150, 200], [450, 850]]);
  await page.click('#run');
  await waitPhase('result-ready');
  check('portrait input processed at native size', portrait[0] === 600 && portrait[1] === 1000 &&
    (await app(() => window.__app.session.lastRun.foregroundPixels)) > 0, JSON.stringify(portrait));
  await upload('small-with-alpha.png');
  const smallInfo = await app(() => ({ w: window.__app.session.work.width, alpha: window.__app.session.hadTransparency }));
  await dragImage([[25, 10], [100, 80]]);
  await page.click('#run');
  await waitPhase('result-ready');
  const pngAlpha = await save('#save', 'small_with_alpha_transparent.png');
  check('small image with existing alpha accepted and flagged', smallInfo.w === 120 && smallInfo.alpha, JSON.stringify(smallInfo));

  // 7. Invalid inputs are rejected and the app recovers with a normal input.
  const errs = {};
  for (const f of ['empty.png', 'fake-image.png', 'broken.png', 'too-big.png']) {
    await upload(f);
    errs[f] = { message: (await message()).trim(), keptImage: (await app(() => window.__app.session?.name)) === 'small-with-alpha.png' };
  }
  check('F02 rejects empty / fake / broken / oversized files and keeps the current work',
    Object.values(errs).every((e) => e.keptImage && e.message.length > 0), JSON.stringify(errs));
  await upload('portrait.png');
  const w = await app(() => window.__app.session.work.width);
  await dragImage([[0.3, 0.3], [599.7, 999.7]]); // full-image ROI must be refused
  const fullRoiMsg = (await message()).trim();
  check('F03 full-image ROI refused with guidance', (await app(() => window.__app.session.roi)) === null && /사진 전체와 같습니다/.test(fullRoiMsg), fullRoiMsg);
  await dragImage([[150, 200], [450, 850]]);
  await page.click('#run');
  await waitPhase('result-ready');
  check('F10 recovers with a normal input after errors', w === 600);

  // 7a. Paste from the clipboard and drop onto the image box load a photo; pasting into a text field does not.
  const b64 = readFileSync(join(INPUTS, 'portrait.png')).toString('base64');
  await page.evaluate((b64) => {
    const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    const dt = new DataTransfer(); dt.items.add(new File([bytes], 'image.png', { type: 'image/png' }));
    document.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true }));
  }, b64);
  await page.waitForFunction(() => window.__app.session?.name === 'clipboard.png', null, { timeout: 10_000 });
  const pastedW = await app(() => window.__app.session.work.width);
  await page.evaluate((b64) => {
    const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    const dt = new DataTransfer(); dt.items.add(new File([bytes], 'image.png', { type: 'image/png' }));
    const input = document.getElementById('roiX'); input.focus();
    input.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true }));
  }, b64);
  await page.waitForTimeout(600);
  const afterFieldPaste = await app(() => window.__app.session.name + ':' + window.__app.session.imageId);
  const smallB64 = readFileSync(join(INPUTS, 'small-with-alpha.png')).toString('base64');
  await page.evaluate((b64) => {
    const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    const dt = new DataTransfer(); dt.items.add(new File([bytes], 'dropped.png', { type: 'image/png' }));
    const el = document.getElementById('stageWrap');
    for (const t of ['dragenter', 'dragover', 'drop']) el.dispatchEvent(new DragEvent(t, { dataTransfer: dt, bubbles: true, cancelable: true }));
  }, smallB64);
  await page.waitForFunction(() => window.__app.session?.name === 'dropped.png', null, { timeout: 10_000 });
  check('image box: paste (Ctrl+V) and drag-and-drop load a photo; paste inside a text field is ignored',
    pastedW === 600 && afterFieldPaste.startsWith('clipboard.png') && (await app(() => window.__app.session.work.width)) === 120, afterFieldPaste);

  // 7b. Codex R4: a slow earlier selection must not replace a later one.
  await page.route('**/samples/photo-vase.jpg', async (route) => { await new Promise((r) => setTimeout(r, 2500)); await route.continue(); });
  await page.click('button[data-sample="photo-vase"]');
  await page.waitForTimeout(100);
  await upload('portrait.png');
  await page.waitForTimeout(3500);
  const latest = await app(() => window.__app.session.name);
  check('R4 slow sample A then local file B: B stays loaded', latest === 'portrait.png', latest);
  await page.unroute('**/samples/photo-vase.jpg');

  // 7c. Codex R5: an ROI re-run that is cancelled must keep the correction strokes.
  await upload('large-noisy.jpg');
  await dragImage([[300, 150], [900, 750]]);
  await page.click('#run');
  await waitPhase('result-ready');
  await page.click('.tool[data-tool="fg"]');
  await dragImage([[600, 400], [700, 400]]);
  await page.selectOption('#iters', '5');
  await page.click('#run'); // arm (button becomes 제거하기; the existing ROI is kept)
  await page.click('#run'); // run
  await page.waitForTimeout(150);
  await page.click('#cancel');
  await page.waitForTimeout(300);
  const keep = await app(() => ({ strokes: window.__app.session.strokes.length, hasResult: !!window.__app.session.binary, phase: window.__app.phase }));
  await page.waitForFunction(() => window.__app.runtime.kind === 'ready', null, { timeout: 120_000 });
  check('R5 cancelled ROI re-run keeps strokes and the previous result', keep.strokes === 1 && keep.hasResult && keep.phase === 'result-ready', JSON.stringify(keep));
  await page.selectOption('#iters', '3');
  await page.click('#run');
  await waitPhase('result-ready');
  check('R5 successful ROI re-run clears strokes (announced)', (await app(() => window.__app.session.strokes.length)) === 0 && /초기화/.test(await message()));

  // 8. Cancel during processing, then a different photo: no stale result.
  await upload('large-noisy.jpg');
  await page.selectOption('#iters', '5');
  await dragImage([[300, 150], [900, 750]]);
  await page.click('#run');
  await page.waitForTimeout(150);
  const wasProcessing = (await phase()) === 'processing';
  await page.click('#cancel');
  await page.waitForTimeout(300);
  const afterCancel = { phase: await phase(), msg: (await message()).trim(), runtime: (await app(() => window.__app.runtime.kind)) };
  await page.waitForFunction(() => window.__app.runtime.kind === 'ready', null, { timeout: 120_000 });
  check('F10 cancel stops processing, keeps the image, restarts the worker', wasProcessing && afterCancel.phase !== 'processing' &&
    (await app(() => window.__app.session.name)) === 'large-noisy.jpg', JSON.stringify(afterCancel));
  await page.click('#run'); // start again, then replace the photo while it runs
  await page.waitForTimeout(150);
  await upload('portrait.png');
  await page.waitForFunction(() => window.__app.runtime.kind === 'ready', null, { timeout: 120_000 });
  await page.waitForTimeout(500);
  const stale = await app(() => ({ name: window.__app.session.name, binary: window.__app.session.binary, phase: window.__app.phase }));
  check('new photo during processing discards the old job (no stale result)', stale.name === 'portrait.png' && stale.binary === null && stale.phase === 'image-ready', JSON.stringify({ ...stale, binary: stale.binary === null ? null : 'present' }));
  await page.selectOption('#iters', '3');

  // 9. Ten uploads and ten segmentations; WASM heap should stay bounded.
  const heaps = [];
  const files = ['portrait.png', 'large-noisy.jpg'];
  for (let i = 0; i < 10; i++) {
    await upload(files[i % 2]);
    const isLarge = i % 2 === 1;
    await dragImage(isLarge ? [[300, 150], [900, 750]] : [[150, 200], [450, 850]]);
    await page.click('#run');
    await waitPhase('result-ready');
    heaps.push(await app(() => window.__app.session.lastRun.heapBytes));
  }
  for (let i = 0; i < 10; i++) { await page.click('#recompute'); await waitPhase('result-ready'); heaps.push(await app(() => window.__app.session.lastRun.heapBytes)); }
  const grew = heaps[heaps.length - 1] - heaps[2];
  check('10 uploads + 20 segmentations without errors; WASM heap stable after warm-up', heaps.length === 20 && grew === 0,
    `heap bytes: first ${heaps[0]}, after 3rd ${heaps[2]}, last ${heaps[heaps.length - 1]}`);
  await page.click('#reset');
  check('reset returns to the original image state', (await phase()) === 'image-ready' && (await app(() => window.__app.session.binary)) === null);

  // 9b. Codex N2: corrections depend on the base ROI run; the JSON records it (baseRun) and replaying it reproduces the result.
  async function correctionRun(baseIters) {
    await page.click('button[data-sample="photo-suitcase"]'); // real photo: 1 vs 3 base iterations give different labels
    await page.waitForFunction(() => window.__app.session?.name === 'photo-suitcase.jpg');
    await page.locator('.roi-keys summary').evaluate((el) => { el.parentElement.open = true; });
    await page.fill('#roiX', '187'); await page.fill('#roiY', '130'); await page.fill('#roiW', '282'); await page.fill('#roiH', '208');
    await page.press('#roiH', 'Enter');
    await page.selectOption('#iters', String(baseIters));
    await page.click('#run'); await waitPhase('result-ready');
    await page.click('.tool[data-tool="fg"]'); await dragImage([[420, 310], [428, 314]]);
    await page.selectOption('#iters', '3');
    await page.click('#recompute'); await waitPhase('result-ready');
    return JSON.parse(readFileSync(await save('#saveJson', `baserun_${baseIters}.json`), 'utf8'));
  }
  const j1 = await correctionRun(1);
  const replay = await page.evaluate(async (applied) => {
    const url = performance.getEntriesByType('resource').map((e) => e.name).find((n) => n.includes('segmentation.worker'));
    const w = new Worker(url);
    const call = (m, t = []) => new Promise((res) => { w.onmessage = (e) => res(e.data); w.postMessage(m, t); });
    await call({ type: 'init', vendorUrl: '/vendor/opencv/opencv.js' });
    const s = window.__app.session, b = applied.baseRun;
    const base = await call({ type: 'segment', jobId: 1, imageId: 1, width: s.work.width, height: s.work.height, rgba: s.work.data.slice().buffer,
      roi: b.roi, iterations: b.iterations, mode: 'rect', strokes: [], postprocess: b.postprocess, rngSeed: b.rngSeed });
    const fin = await call({ type: 'segment', jobId: 2, imageId: 1, width: s.work.width, height: s.work.height, rgba: s.work.data.slice().buffer,
      roi: applied.roi, iterations: applied.iterations, mode: 'mask', baseLabels: base.labels.slice(0), strokes: applied.strokes,
      postprocess: applied.postprocess, rngSeed: b.rngSeed });
    w.terminate();
    const a = new Uint8Array(fin.binary), app = s.binary;
    let diff = 0; for (let i = 0; i < a.length; i++) if (a[i] !== app[i]) diff++;
    return { diff, n: a.length };
  }, j1.run.applied);
  const j3 = await correctionRun(3);
  check('N2 JSON records the base ROI run (iterations, hash) and replaying it reproduces the correction result exactly',
    j1.run.applied.baseRun?.iterations === 1 && j3.run.applied.baseRun?.iterations === 3 &&
    j1.run.applied.baseRun.labelsFnv1a !== j3.run.applied.baseRun.labelsFnv1a && replay.diff === 0,
    `base 1 iter ${j1.run.applied.baseRun?.labelsFnv1a}, base 3 iter ${j3.run.applied.baseRun?.labelsFnv1a}, replay diff ${replay.diff}/${replay.n} px`);

  // 9c. Codex N1: changing the photo or background while a PNG is being encoded must not mislabel the file.
  await page.evaluate(() => {
    const orig = HTMLCanvasElement.prototype.toBlob;
    window.__restoreToBlob = () => { HTMLCanvasElement.prototype.toBlob = orig; };
    HTMLCanvasElement.prototype.toBlob = function (cb, ...rest) { setTimeout(() => orig.call(this, cb, ...rest), 1500); };
  });
  await page.click('input[name="bg"][value="transparent"]');
  const nameA = await app(() => window.__app.session.name.replace(/\.[^.]+$/, ''));
  const ridA = await app(() => window.__app.session.lastRun.resultId);
  const sizeA = await app(() => [window.__app.session.work.width, window.__app.session.work.height]);
  const [dl1] = await Promise.all([page.waitForEvent('download'), (async () => { await page.click('#save'); await page.waitForTimeout(200);
    await page.locator('#bgColor').evaluate((el) => { el.value = '#00ff00'; el.dispatchEvent(new Event('input', { bubbles: true })); }); })()]);
  const f1 = join(DL, 'n1_bg_change.png'); await dl1.saveAs(f1);
  const [dl2] = await Promise.all([page.waitForEvent('download'), (async () => { await page.click('#saveMask'); await page.waitForTimeout(200); await upload('portrait.png'); })()]);
  const f2 = join(DL, 'n1_new_image_mask.png'); await dl2.saveAs(f2);
  const n1msg = (await message()).trim();
  await page.evaluate(() => window.__restoreToBlob());
  const n1 = JSON.parse(execFileSync(PYTHON, ['-c', 'import sys,json; from PIL import Image; a=Image.open(sys.argv[1]); b=Image.open(sys.argv[2]); print(json.dumps({"a_size": a.size, "a_alpha_min": a.convert("RGBA").getchannel("A").getextrema()[0], "b_size": b.size}))', f1, f2], { encoding: 'utf8' }));
  check('N1 file name, content and notice stay consistent when background/photo change during encoding',
    dl1.suggestedFilename() === `${nameA}_r${ridA}_transparent.png` && n1.a_alpha_min === 0 &&
    dl2.suggestedFilename() === `${nameA}_r${ridA}_mask.png` && n1.b_size[0] === sizeA[0] && n1.b_size[1] === sizeA[1] && /이전 사진/.test(n1msg),
    `${dl1.suggestedFilename()} (alpha min ${n1.a_alpha_min}), ${dl2.suggestedFilename()} ${n1.b_size.join('x')}`);

  // 9d. Product dossier quiz: independent hints and additive effort score.
  await page.click('button[data-sample="photo-suitcase"]');
  await page.waitForFunction(() => window.__app.session?.name === 'photo-suitcase.jpg');
  await page.locator('.roi-keys summary').evaluate((el) => { el.parentElement.open = true; });
  await page.fill('#roiX', '187'); await page.fill('#roiY', '130'); await page.fill('#roiW', '282'); await page.fill('#roiH', '208');
  await page.press('#roiH', 'Enter');
  await page.click('#run'); await waitPhase('result-ready');
  const binBefore = await app(() => window.__app.session.binary.reduce((n, v) => n + (v ? 1 : 0), 0));
  // Mode switch (top-left): 누끾기 <-> 누끼피디아
  const normalHead = await page.evaluate(() => ({ base: document.querySelector('.brand ruby').firstChild.textContent, rt: document.querySelector('.brand rt').textContent,
    clip: getComputedStyle(document.querySelector('.brand')).backgroundClip, img: getComputedStyle(document.querySelector('.brand rt')).backgroundImage, quizVisible: !document.getElementById('gameView').hidden }));
  await page.click('#modeToggle');
  const gameHead = await page.evaluate(() => ({ mode: window.__app.mode, checked: document.getElementById('modeToggle').getAttribute('aria-checked'), state: document.getElementById('modeState').textContent,
    normalHidden: document.getElementById('normalView').hidden, title: document.title, hash: location.hash }));
  check('mode switch: ON shows the quiz, updates the title and preserves the remover session',
    normalHead.base === '누끾기' && normalHead.rt === 'nukkikki' && normalHead.clip === 'text' && /rgb\(255, 0, 0\)/.test(normalHead.img) && !normalHead.quizVisible &&
    gameHead.mode === 'game' && gameHead.checked === 'true' && gameHead.state === 'ON' && gameHead.normalHidden && /누끼피디아/.test(gameHead.title) && gameHead.hash === '#game',
    JSON.stringify({ normalHead: { ...normalHead, img: normalHead.img.slice(0, 40) }, gameHead }));
  await page.click('#quizMake');
  const noAnswerMsg = (await page.locator('#quizSetupMsg').textContent()).trim();
  await page.fill('#quizAnswer', '여행가방, 캐리어, suitcase');
  const hiddenType = await page.locator('#quizAnswer').getAttribute('type');
  await page.click('#quizAnswerToggle');
  const shown = { type: await page.locator('#quizAnswer').getAttribute('type'), preview: (await page.locator('#quizAnswerPreview').textContent()).trim(),
    previewVisible: await page.locator('#quizAnswerPreview').isVisible(), pressed: await page.locator('#quizAnswerToggle').getAttribute('aria-pressed') };
  await page.click('#quizMake');
  await page.waitForFunction(() => window.__app.quiz, null, { timeout: 60_000 });
  const qa = await page.evaluate(() => {
    const q = window.__app.quiz, s = window.__app.session, bg = new Uint8ClampedArray(q.prep.background), o = q.original.data, w = q.width, h = q.height;
    // inside the product: how much the "background only" image differs from the photo; far outside: should be unchanged
    let inD = 0, inN = 0, outD = 0, outN = 0;
    const near = (x, y) => { for (let dy = -8; dy <= 8; dy += 4) for (let dx = -8; dx <= 8; dx += 4) { const xx = x + dx, yy = y + dy; if (xx >= 0 && yy >= 0 && xx < w && yy < h && q.binary[yy * w + xx]) return true; } return false; };
    for (let y = 0; y < h; y += 2) for (let x = 0; x < w; x += 2) {
      const i = y * w + x, d = (Math.abs(bg[i * 4] - o[i * 4]) + Math.abs(bg[i * 4 + 1] - o[i * 4 + 1]) + Math.abs(bg[i * 4 + 2] - o[i * 4 + 2])) / 3;
      if (q.binary[i]) { inD += d; inN++; } else if (!near(x, y)) { outD += d; outN++; }
    }
    return { inside: inD / inN, outside: outD / outN, colors: q.prep.colors.length, outlines: q.prep.outlines.length, answerField: document.getElementById('quizAnswer').value,
      answerType: document.getElementById('quizAnswer').type, previewHidden: document.getElementById('quizAnswerPreview').hidden,
      inpaintMs: q.prep.timings.inpaintMs, sameMask: s.binary.reduce((n, v) => n + (v ? 1 : 0), 0) };
  });
  check('quiz: product area replaced by cv.inpaint (large change inside, none outside), hint data ready, answer field cleared, main result untouched',
    /정답을 먼저/.test(noAnswerMsg) && qa.inside > 30 && qa.outside < 0.5 && qa.colors === 3 && qa.outlines >= 1 && qa.answerField === '' && qa.sameMask === binBefore,
    `mean |diff| inside ${qa.inside.toFixed(1)}, outside ${qa.outside.toFixed(2)}, inpaint ${Math.round(qa.inpaintMs)} ms`);
  await page.setViewportSize({ width: 390, height: 844 });
  const quizMobile = await page.evaluate(() => {
    const rect = document.getElementById('quizCanvas').getBoundingClientRect();
    return { width: window.innerWidth, scroll: document.documentElement.scrollWidth,
      canvasLeft: rect.left, canvasRight: rect.right, canvasWidth: rect.width };
  });
  check('quiz: the card and canvas fit a 390px mobile viewport without horizontal scrolling',
    quizMobile.scroll <= quizMobile.width + 1 && quizMobile.canvasWidth > 0 &&
    quizMobile.canvasLeft >= -1 && quizMobile.canvasRight <= quizMobile.width + 1, JSON.stringify(quizMobile));
  await page.screenshot({ path: join(OUT, 'quiz-mobile.png'), fullPage: true });
  await page.setViewportSize({ width: 1366, height: 900 });
  await page.screenshot({ path: join(OUT, 'quiz-desktop.png'), fullPage: true });
  const readScore = async () => Number((await page.locator('#quizScore').textContent()).match(/\d+/)?.[0]);
  const scores = [await readScore()];
  const hintCount = await page.locator('#quizHints button').count();
  const freelyAvailable = await page.locator('#quizHints button').evaluateAll((buttons) => buttons.every((b) => !b.disabled));
  // Open in reverse order: a sequential unlock implementation must fail this check.
  for (let i = hintCount - 1; i >= 0; i--) { await page.locator('#quizHints button').nth(i).click(); scores.push(await readScore()); }
  const afterHints = await readScore();
  await page.locator('#quizHints button').first().evaluate((el) => el.click());
  check('quiz: every hint is independently available and reopening a hint is free',
    hintCount >= 4 && freelyAvailable && scores.every((n, i) => n === i) && await readScore() === afterHints, JSON.stringify(scores));
  await page.fill('#quizGuess', '   '); await page.press('#quizGuess', 'Enter');
  check('quiz: empty guesses do not consume points', await readScore() === afterHints);
  await page.fill('#quizGuess', '가방'); await page.press('#quizGuess', 'Enter');
  scores.push(await readScore());
  await page.fill('#quizGuess', '  SUITCASE '); await page.press('#quizGuess', 'Enter');
  const solved = await app(() => window.__app.quiz.finished);
  const status = (await page.locator('#quizStatus').textContent()).trim();
  check('answer field: setter can show/hide it with a preview of accepted answers; hidden again once the quiz is made',
    hiddenType === 'password' && shown.type === 'text' && shown.pressed === 'true' && shown.previewVisible && /인정되는 정답 3개/.test(shown.preview) && /캐리어/.test(shown.preview) &&
    qa.answerType === 'password' && qa.previewHidden, JSON.stringify(shown));
  check('quiz: wrong and successful guesses each cost one point; normalised aliases solve',
    scores.at(-1) === hintCount + 1 && await readScore() === hintCount + 2 && solved === 'solved' && /정답/.test(status), `${scores.join(' → ')}; ${status}`);
  check('quiz: finished games lock hints and answer entry', await page.locator('#quizGuess').isDisabled() &&
    await page.locator('#quizHints button').evaluateAll((buttons) => buttons.every((b) => b.disabled)));
  await page.fill('#quizAnswer', 'x'); await page.click('#quizMake'); await page.waitForFunction(() => !window.__app.quiz.finished);
  await page.locator('#quizHints button').last().click();
  page.once('dialog', (dialog) => dialog.dismiss());
  await page.click('#quizGiveUp');
  check('quiz: cancelling answer reveal preserves the game and score', (await app(() => window.__app.quiz.finished)) === null && await readScore() === 1);
  page.once('dialog', (dialog) => dialog.accept());
  await page.click('#quizGiveUp');
  check('quiz: confirmed answer reveal ends the game without resetting the effort score', (await app(() => window.__app.quiz.finished)) === 'gave-up' && await readScore() === 1);
  // 9e. 누끼피디아 random problems: 5 prepared photos, generated live (GrabCut -> inpaint) on click.
  const packRes = [];
  const window_safe_title_word = (id) => ({ gpu: 'geforce', headset: 'headset', phonewallet: 'case', cap: 'cap.jpg', earbuds: 'headphones' })[id];
  for (const id of ['gpu', 'headset', 'phonewallet', 'cap', 'earbuds']) {
    await page.evaluate((id) => window.__app.playPack(id), id);
    await page.waitForFunction((id) => window.__app.quiz?.packId === id, id, { timeout: 60_000 });
    const r = await page.evaluate(() => {
      const q = window.__app.quiz, bg = new Uint8ClampedArray(q.prep.background), o = q.original.data;
      let d = 0, n = 0; for (let i = 0; i < q.binary.length; i += 3) if (q.binary[i]) { d += Math.abs(bg[i * 4] - o[i * 4]) + Math.abs(bg[i * 4 + 1] - o[i * 4 + 1]) + Math.abs(bg[i * 4 + 2] - o[i * 4 + 2]); n++; }
      const fg = q.binary.reduce((m, v) => m + (v ? 1 : 0), 0) / q.binary.length;
      return { id: q.packId, label: q.label, genMs: Math.round(q.genMs), fg: Math.round(fg * 1000) / 10, diff: Math.round(d / n / 3), credit: document.getElementById('quizCredit').textContent,
        initialScore: Number(document.getElementById('quizScore').textContent.match(/\d+/)?.[0]) };
    });
    r.leak = r.credit.toLowerCase().includes(window_safe_title_word(id));
    await page.fill('#quizGuess', r.label); await page.press('#quizGuess', 'Enter');
    r.solved = await app(() => window.__app.quiz.finished === 'solved');
    r.finalScore = await readScore();
    r.creditAfter = await page.locator('#quizCredit').textContent();
    packRes.push(r);
  }
  check('누끼피디아: 5 pack problems generated live (GrabCut+inpaint), each solvable by its label and credited (CC BY-SA)',
    packRes.length === 5 && packRes.every((r) => r.solved && r.initialScore === 0 && r.finalScore === 1 && !r.leak && /\.jpg/.test(r.creditAfter) && r.fg > 3 && r.fg < 80 && r.diff > 10 && /CC BY-SA 4\.0/.test(r.credit) && /변경/.test(r.credit) && r.genMs < 30_000),
    packRes.map((r) => `${r.id} ${r.genMs}ms fg${r.fg}% Δ${r.diff}`).join(', '));
  await page.click('#quizRandom');
  await page.waitForFunction(() => /준비 완료/.test(document.getElementById('quizPackMsg').textContent), null, { timeout: 60_000 });
  check('누끼피디아: random button creates a new problem', !!(await app(() => window.__app.quiz?.packId)) && (await app(() => window.__app.quiz.finished)) === null);
  await page.click('#toNormal');
  check('mode switch back: OFF restores the remover with its result', (await app(() => window.__app.mode)) === 'normal' &&
    (await page.locator('#modeState').textContent()) === 'OFF' && !(await page.locator('#normalView').isHidden()) && (await app(() => !!window.__app.session.binary)));

  // 10. Privacy: the app sends no image data anywhere.
  const external = requests.filter((r) => !r.url.startsWith(base) && !r.url.startsWith('data:') && !r.url.startsWith('blob:'));
  const posts = requests.filter((r) => r.method !== 'GET');
  check('no external requests and no uploads (all processing in the browser)', external.length === 0 && posts.length === 0,
    `${requests.length} requests, external ${external.length}, non-GET ${posts.length}`);
  check('no uncaught page errors', consoleErrors.length === 0, consoleErrors.slice(0, 3).join(' | '));

  // 11. Pixel-level verification of the downloaded PNGs (Python + Pillow).
  const py = execFileSync(PYTHON, ['-I', join(ROOT, 'scripts/check_png.py'), pngTransparent, pngMask, pngSolid, pngImage, pngAlpha, finalMask], { encoding: 'utf8' });
  const pix = JSON.parse(py);
  check('F07 transparent PNG: real alpha 0 outside, 255 on product, RGB from original', pix.transparent.ok, JSON.stringify(pix.transparent));
  check('F08 solid PNG: opaque, background pixels #00ff00', pix.solid.ok, JSON.stringify(pix.solid));
  check('F09 image-background PNG: opaque, gradient background composited', pix.image.ok, JSON.stringify(pix.image));
  check('original alpha preserved: transparent input columns stay alpha 0', pix.alpha.ok, JSON.stringify(pix.alpha));

  // 12. Codex R1: files saved by the UI go straight into the evaluation tool and give the app's foreground count.
  const readFg = (f) => Number(execFileSync(PYTHON, ['-c', 'import sys; sys.path.insert(0, sys.argv[1]); from pathlib import Path; from evaluate_masks import foreground; print(sum(foreground(Path(sys.argv[2]), 128)[1]))', join(ROOT, 'scripts'), f], { encoding: 'utf8' }).trim());
  const fgMask = readFg(pngMask), fgCut = readFg(pngTransparent);
  check('R1 UI mask PNG and transparent PNG read by evaluate_masks.py = app foreground count', fgMask === appBinaryCount && fgCut === appBinaryCount,
    `app ${appBinaryCount}, mask PNG ${fgMask}, transparent PNG ${fgCut}`);
} catch (e) {
  check('script error', false, String(e && e.stack || e));
} finally {
  await page.screenshot({ path: join(OUT, 'e2e-last-screen.png') }).catch(() => {});
  await browser.close();
  if (server) server.close();
}

const summary = {
  when: new Date().toISOString(), base, browser: `Chromium ${browser.version()} (headless, Playwright)`,
  passed: results.filter((r) => r.ok).length, failed: results.filter((r) => !r.ok).length, results,
};
writeFileSync(join(OUT, 'e2e-result.json'), JSON.stringify(summary, null, 2));
console.log(`\n${summary.passed} passed, ${summary.failed} failed → ${join(OUT, 'e2e-result.json')}`);
process.exit(summary.failed ? 1 : 0);
