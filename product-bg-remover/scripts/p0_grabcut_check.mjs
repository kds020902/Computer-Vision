// P0 functional check: load the self-hosted OpenCV.js in a dedicated Worker (headless Chromium) and call cv.grabCut
// on a 96x96 two-colour image with an inner ROI. Verifies mask shape/type/labels, model arrays, INIT_WITH_MASK, EVAL, delete().
// Usage: node scripts/p0_grabcut_check.mjs   → evidence/p0-grabcut-check.json
import { createRequire } from 'node:module';
import { writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
const require = createRequire(import.meta.url);
let pw; try { pw = require('playwright'); } catch { pw = require('/opt/node-tools/node_modules/playwright'); }
const root = new URL('..', import.meta.url).pathname;
const opencv = readFileSync(root + 'public/vendor/opencv/opencv.js');
const worker = `
importScripts('/opencv.js');
// The Emscripten module is thenable (resolves to itself): resolve with a wrapper object, never with cv directly.
const wait = (cv) => new Promise((r) => cv.Mat ? r({ cv }) : (cv.onRuntimeInitialized = () => r({ cv })));
wait(self.cv).then(({ cv }) => {
  const W = 96, H = 96, d = new Uint8Array(W * H * 3); let s = 1; const rnd = () => { s = (s * 1103515245 + 12345) & 0x7fffffff; return s / 0x7fffffff; };
  const inFg = (x, y) => x > 30 && x < 66 && y > 25 && y < 75;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const i = (y * W + x) * 3, n = () => Math.floor(rnd() * 30);
    if (inFg(x, y)) { d[i] = 200 + n() % 50; d[i + 1] = 40 + n(); d[i + 2] = 40 + n(); } else { d[i] = 30 + n(); d[i + 1] = 90 + n(); d[i + 2] = 200 + n() % 50; } }
  const img = cv.matFromArray(H, W, cv.CV_8UC3, d), mask = new cv.Mat(), bgd = new cv.Mat(), fgd = new cv.Mat();
  const t = performance.now(); cv.grabCut(img, mask, new cv.Rect(20, 15, 56, 70), bgd, fgd, 3, cv.GC_INIT_WITH_RECT); const ms = performance.now() - t;
  const labels = [0, 0, 0, 0], other = []; let tp = 0, fp = 0, fn = 0;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const v = mask.data[y * W + x]; if (v < 4) labels[v]++; else other.push(v);
    const p = v === 1 || v === 3, g = inFg(x, y); if (p && g) tp++; else if (p) fp++; else if (g) fn++; }
  const r = { opencv: (cv.getBuildInformation().match(/Version control:\\s*(\\S+)/) || [])[1], grabCutType: typeof cv.grabCut, grabCutMs: ms,
    constants: { GC_BGD: cv.GC_BGD, GC_FGD: cv.GC_FGD, GC_PR_BGD: cv.GC_PR_BGD, GC_PR_FGD: cv.GC_PR_FGD, GC_INIT_WITH_RECT: cv.GC_INIT_WITH_RECT, GC_INIT_WITH_MASK: cv.GC_INIT_WITH_MASK, GC_EVAL: cv.GC_EVAL },
    mask: { rows: mask.rows, cols: mask.cols, isCV_8UC1: mask.type() === cv.CV_8UC1, labelCounts: labels, otherValues: other.length },
    models: { bgd: [bgd.rows, bgd.cols, bgd.type() === cv.CV_64FC1], fgd: [fgd.rows, fgd.cols, fgd.type() === cv.CV_64FC1] },
    iouVsKnownForeground: tp / (tp + fp + fn), setRNGSeed: typeof cv.setRNGSeed };
  for (let y = 40; y < 50; y++) for (let x = 40; x < 50; x++) mask.data[y * W + x] = cv.GC_FGD;
  cv.grabCut(img, mask, new cv.Rect(20, 15, 56, 70), bgd, fgd, 2, cv.GC_INIT_WITH_MASK); r.initWithMask = 'ok';
  cv.grabCut(img, mask, new cv.Rect(20, 15, 56, 70), bgd, fgd, 1, cv.GC_EVAL); r.eval = 'ok';
  [img, mask, bgd, fgd].forEach((m) => m.delete()); r.deleted = true;
  postMessage(r);
}).catch((e) => postMessage({ error: String(e) }));`;
const srv = createServer((q, s) => {
  if (q.url === '/opencv.js') { s.writeHead(200, { 'content-type': 'text/javascript' }); return s.end(opencv); }
  if (q.url === '/w.js') { s.writeHead(200, { 'content-type': 'text/javascript' }); return s.end(worker); }
  s.writeHead(200, { 'content-type': 'text/html' }); s.end('<script>const w=new Worker("/w.js");w.onmessage=e=>window.__r=e.data;w.onerror=e=>window.__r={error:e.message}</script>');
}).listen(4610);
const b = await pw.chromium.launch(); const p = await b.newPage();
await p.goto('http://localhost:4610/'); await p.waitForFunction(() => window.__r, null, { timeout: 120000 });
const r = await p.evaluate(() => window.__r);
const ok = !r.error && r.grabCutType === 'function' && r.mask.rows === 96 && r.mask.cols === 96 && r.mask.isCV_8UC1 && r.mask.otherValues === 0 &&
  r.mask.labelCounts[0] > 0 && (r.mask.labelCounts[1] + r.mask.labelCounts[3]) > 0 && r.models.bgd[1] === 65 && r.initWithMask === 'ok' && r.deleted;
const out = { when: new Date().toISOString(), browser: `Chromium ${b.version()} headless`, worker: 'dedicated Worker, importScripts', pass: ok, ...r };
writeFileSync(root + 'evidence/p0-grabcut-check.json', JSON.stringify(out, null, 2));
console.log(JSON.stringify(out, null, 1)); await b.close(); srv.close(); process.exit(ok ? 0 : 1);
