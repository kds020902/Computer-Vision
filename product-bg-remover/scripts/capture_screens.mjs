// Screenshots of the real app (production build) for the report/presentation: docs/images/*.png
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { serve } from './static_server.mjs';
const require = createRequire(import.meta.url);
let pw; try { pw = require('playwright'); } catch { pw = require('/opt/node-tools/node_modules/playwright'); }
const root = new URL('..', import.meta.url).pathname;
const roi = JSON.parse(readFileSync(root + 'evaluation/real/cases.json', 'utf8')).find((c) => c.sample_id === 'coco440507_suitcase').roi;
const srv = await serve(root + 'dist', 4620);
const b = await pw.chromium.launch(); const p = await b.newPage({ viewport: { width: 1366, height: 860 }, deviceScaleFactor: 2 });
await p.goto('http://localhost:4620/'); await p.waitForFunction(() => window.__app.runtime.kind === 'ready');
const P = async (x, y) => p.evaluate(([x, y]) => { const c = document.getElementById('overlay'); const r = c.getBoundingClientRect(); const s = Math.min(r.width / c.width, r.height / c.height);
  return [r.left + (r.width - c.width * s) / 2 + x * s, r.top + (r.height - c.height * s) / 2 + y * s]; }, [x, y]);
const drag = async (pts) => { await p.mouse.move(...await P(...pts[0])); await p.mouse.down(); for (const q of pts.slice(1)) await p.mouse.move(...await P(...q), { steps: 6 }); await p.mouse.up(); };
await p.click('button[data-sample="photo-suitcase"]'); await p.waitForTimeout(300);
await drag([[roi.x, roi.y], [roi.x + roi.width, roi.y + roi.height]]);
await p.screenshot({ path: root + 'docs/images/app-1-roi.png' });
await p.click('#run'); await p.waitForFunction(() => window.__app.phase === 'result-ready');
await p.screenshot({ path: root + 'docs/images/app-2-result-transparent.png' });
await p.click('.tool[data-tool="fg"]'); await drag([[425, 312], [426, 313]]);
await p.screenshot({ path: root + 'docs/images/app-3-stroke.png' });
await p.click('#recompute'); await p.waitForFunction(() => window.__app.phase === 'result-ready');
await p.setInputFiles('#bgFile', root + 'tests/browser-inputs/background-gradient.png'); await p.waitForTimeout(300);
await p.screenshot({ path: root + 'docs/images/app-4-image-background.png' });
await p.click('.tabs button[data-view="mask"]'); await p.screenshot({ path: root + 'docs/images/app-5-mask.png' });
await b.close(); srv.close(); console.log('saved docs/images/app-*.png');
