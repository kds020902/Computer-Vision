// Run GrabCut variants on the real-photo set with the production worker (dist/assets/segmentation.worker-*.js)
// in headless Chromium, save predicted masks and append rows to evaluation/manifest.csv.
// Usage: npm run build && node scripts/run_eval.mjs --variants B0,B1 --runs 3
//   B0: ROI, 1 iteration         B1: same ROI, 3 iterations
//   B2: B1 + correction strokes (evaluation/real/strokes.json), GC_INIT_WITH_MASK, 3 iterations
//   B3: B2 + 3x3 opening/closing
// Ground-truth masks are never sent to the browser; they are only read by scripts/evaluate_masks.py.
import { ROOT as ROOT_DIR, PYTHON, loadPlaywright } from './_env.mjs';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { serve } from './static_server.mjs';

const playwright = loadPlaywright();

const args = Object.fromEntries(process.argv.slice(2).reduce((a, v, i, arr) => (v.startsWith('--') ? [...a, [v.slice(2), arr[i + 1]]] : a), []));
const variants = (args.variants || 'B0,B1').split(',');
const runs = Number(args.runs || 3);
const ROOT = ROOT_DIR;
const EVAL = join(ROOT, 'evaluation');
const cases = JSON.parse(readFileSync(join(EVAL, 'real/cases.json'), 'utf8')).filter((c) => !args.only || args.only.split(',').includes(c.sample_id));
const missing = cases.filter((c) => !existsSync(join(EVAL, c.image))).map((c) => c.sample_id);
if (missing.length) {
  console.error(`사진 파일이 없는 사례: ${missing.join(', ')}\n` +
    '제출 ZIP에는 출처를 재확인하지 못한 사진이 빠져 있습니다. --only <id,...>로 포함된 사진만 실행하거나, ' +
    'COCO instances_val2017.json을 받아 `python scripts/prepare_real_eval.py <json경로>`로 사진을 복원하세요.');
  process.exit(2);
}
const strokesPath = join(EVAL, 'real/strokes.json');
const strokes = existsSync(strokesPath) ? JSON.parse(readFileSync(strokesPath, 'utf8')) : {};
const workerFile = readdirSync(join(ROOT, 'dist/assets')).find((f) => f.startsWith('segmentation.worker-'));
if (!workerFile) throw new Error('build first: npm run build');

const SPEC = {
  B0: { iterations: 1, mode: 'rect', post: false },
  B1: { iterations: 3, mode: 'rect', post: false },
  B2: { iterations: 3, mode: 'mask', post: false },
  B3: { iterations: 3, mode: 'mask', post: true },
};

const server = await serve(join(ROOT, 'dist'), 4555);
const browser = await playwright.chromium.launch();
const page = await browser.newPage();
await page.goto('http://localhost:4555/');
const env = await page.evaluate(async (workerUrl) => {
  window.__w = new Worker(workerUrl);
  const ready = await new Promise((res) => { window.__w.onmessage = (e) => res(e.data); window.__w.postMessage({ type: 'init', vendorUrl: '/vendor/opencv/opencv.js' }); });
  window.__job = (req) => new Promise((res) => { window.__w.onmessage = (e) => res(e.data); window.__w.postMessage(req, [req.rgba, ...(req.baseLabels ? [req.baseLabels] : [])]); });
  window.__decode = async (b64) => {
    const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    const bmp = await createImageBitmap(new Blob([bytes]), { imageOrientation: 'from-image' });
    const c = new OffscreenCanvas(bmp.width, bmp.height); const ctx = c.getContext('2d'); ctx.drawImage(bmp, 0, 0);
    return ctx.getImageData(0, 0, bmp.width, bmp.height);
  };
  window.__png = async (bin, w, h) => {
    const c = new OffscreenCanvas(w, h); const ctx = c.getContext('2d'); const img = ctx.createImageData(w, h);
    for (let i = 0; i < bin.length; i++) { img.data[i * 4] = img.data[i * 4 + 1] = img.data[i * 4 + 2] = bin[i]; img.data[i * 4 + 3] = 255; }
    ctx.putImageData(img, 0, 0);
    const blob = await c.convertToBlob({ type: 'image/png' });
    const buf = new Uint8Array(await blob.arrayBuffer()); let s = ''; for (const b of buf) s += String.fromCharCode(b); return btoa(s);
  };
  return { ready, ua: navigator.userAgent, cores: navigator.hardwareConcurrency };
}, `/assets/${workerFile}`);
console.log('worker', env.ready, env.ua, 'cores', env.cores);

const manifestPath = join(EVAL, 'manifest.csv');
const header = 'sample_id,variant,run_id,split,condition,pred_mask,gt_mask,processing_ms,notes';
const existing = existsSync(manifestPath) ? readFileSync(manifestPath, 'utf8').trim().split('\n').slice(1) : [];
const keep = existing.filter((l) => !variants.includes(l.split(',')[1]) || (args.only && !args.only.split(',').includes(l.split(',')[0])));
const rows = [];
const runLog = [];

for (const c of cases) {
  const b64 = readFileSync(join(EVAL, c.image)).toString('base64');
  await page.evaluate(async (b) => { window.__img = await window.__decode(b); }, b64);
  let baseLabels = null;
  for (const v of variants) {
    const spec = SPEC[v];
    let st = spec.mode === 'mask' ? (strokes[c.sample_id]?.strokes ?? null) : [];
    if (spec.mode === 'mask' && !st) { console.log(`skip ${v} ${c.sample_id}: no strokes entry`); continue; }
    // No strokes = the user accepted the ROI-only result: same as B1 (plus post-processing for B3).
    const eff = spec.mode === 'mask' && st.length === 0 ? { ...spec, mode: 'rect' } : spec;
    if (eff.mode === 'mask' && !baseLabels) {
      // seed base = labels of the ROI-only 3-iteration run (what the app keeps as baseLabels)
      baseLabels = await page.evaluate(async ([roi]) => {
        const img = window.__img;
        const r = await window.__job({ type: 'segment', jobId: 1, imageId: 1, width: img.width, height: img.height, rgba: img.data.slice().buffer,
          roi, iterations: 3, mode: 'rect', strokes: [], postprocess: false, rngSeed: 12345 });
        return Array.from(new Uint8Array(r.labels));
      }, [c.roi]);
    }
    const dir = join(EVAL, 'results-real/pred', v);
    mkdirSync(dir, { recursive: true });
    for (let run = 1; run <= runs; run++) {
      const out = await page.evaluate(async ([roi, spec, st, base]) => {
        const img = window.__img;
        const t0 = performance.now();
        const r = await window.__job({ type: 'segment', jobId: 2, imageId: 1, width: img.width, height: img.height, rgba: img.data.slice().buffer,
          roi, iterations: spec.iterations, mode: spec.mode, baseLabels: base ? new Uint8Array(base).buffer : undefined,
          strokes: st, postprocess: spec.post, rngSeed: 12345 });
        const roundTrip = performance.now() - t0;
        if (r.type !== 'result') return { error: r.message };
        const bin = new Uint8Array(r.binary);
        return { png: await window.__png(bin, img.width, img.height), timings: r.timings, roundTrip, labelCounts: r.labelCounts, initMode: r.initMode, heap: r.heapBytes };
      }, [c.roi, eff, st, eff.mode === 'mask' ? baseLabels : null]);
      if (out.error) { console.log('ERROR', v, c.sample_id, out.error); runLog.push({ sample: c.sample_id, variant: v, run, error: out.error }); continue; }
      const rel = `results-real/pred/${v}/${c.sample_id}_r${run}.png`;
      writeFileSync(join(EVAL, rel), Buffer.from(out.png, 'base64'));
      const nStrokes = st.length, nPts = st.reduce((n, s) => n + s.points.length, 0);
      // processing_ms = GrabCut + mask/post-processing inside the worker (warm runtime), excluding image decode and transfer
      const ms = (out.timings.grabCutMs + out.timings.postMs).toFixed(1);
      const notes = `iters=${spec.iterations};init=${out.initMode};post=${spec.post};strokes=${nStrokes};stroke_points=${nPts};worker_total_ms=${out.timings.totalMs.toFixed(1)};roundtrip_ms=${out.roundTrip.toFixed(1)}`;
      rows.push([c.sample_id, v, run, c.split, c.condition, rel, c.gt, ms, notes].join(','));
      runLog.push({ sample: c.sample_id, variant: v, run, timings: out.timings, roundTrip: out.roundTrip, labelCounts: out.labelCounts, heap: out.heap });
    }
    console.log(`${c.sample_id} ${v} done`);
  }
}
const written = rows.map((r) => join(EVAL, r.split(',')[5]));
for (let i = 0; i < written.length; i += 200) console.log(execFileSync(PYTHON, ['-I', join(ROOT, 'scripts/to_gray_masks.py'), ...written.slice(i, i + 200)], { encoding: 'utf8' }).trim());
writeFileSync(manifestPath, [header, ...keep, ...rows].join('\n') + '\n');
mkdirSync(join(EVAL, 'results-real'), { recursive: true });
writeFileSync(join(EVAL, `results-real/run_log_${variants.join('-')}.json`), JSON.stringify({
  when: new Date().toISOString(), browser: `Chromium ${browser.version()} headless`, userAgent: env.ua, hardwareConcurrency: env.cores,
  opencv: env.ready, worker: workerFile, rngSeed: 12345, runs, variants, entries: runLog }, null, 1));
await browser.close();
server.close();
console.log(`${rows.length} rows written to evaluation/manifest.csv`);
