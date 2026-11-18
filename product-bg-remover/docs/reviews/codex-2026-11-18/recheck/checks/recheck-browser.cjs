const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const ROOT = path.resolve(process.argv[2] || process.cwd());
const OUT = path.resolve(process.argv[3] || path.join(__dirname, '../evidence'));
fs.mkdirSync(OUT, { recursive: true });
const { chromium } = require(path.join(ROOT, 'node_modules/playwright'));

(async () => {
  const { serve } = await import(pathToFileURL(path.join(ROOT, 'scripts/static_server.mjs')).href);
  const server = await serve(path.join(ROOT, 'dist'), 4728);
  const browser = await chromium.launch();
  const page = await browser.newPage({ acceptDownloads: true });
  const errors = [];
  page.on('pageerror', e => errors.push(String(e)));
  const results = [];
  async function init() {
    await page.goto('http://localhost:4728');
    await page.waitForFunction(() => window.__app.runtime.kind === 'ready');
    await page.click('[data-sample="synthetic-simple"]');
    await page.waitForFunction(() => window.__app.session?.work.width === 480);
    await page.locator('details').filter({ has: page.locator('#roiForm') }).evaluate(el => el.open = true);
    for (const [id, val] of Object.entries({ roiX:150, roiY:40, roiW:180, roiH:280 })) await page.locator('#' + id).fill(String(val));
    await page.locator('#roiForm button').click();
    await page.click('#run');
    await page.waitForFunction(() => window.__app.phase === 'result-ready');
  }
  async function holdEncoding() {
    await page.evaluate(() => {
      const original = HTMLCanvasElement.prototype.toBlob;
      HTMLCanvasElement.prototype.toBlob = function(callback, ...args) {
        const canvas = this;
        window.__releaseEncoding = () => { original.call(canvas, callback, ...args); HTMLCanvasElement.prototype.toBlob = original; };
      };
    });
  }
  async function receive(name) {
    const next = page.waitForEvent('download');
    await page.evaluate(() => window.__releaseEncoding());
    const download = await next;
    await download.saveAs(path.join(OUT, name));
    return download.suggestedFilename();
  }
  try {
    await init();
    await holdEncoding();
    await page.click('#save');
    await page.waitForFunction(() => !!window.__releaseEncoding);
    await page.setInputFiles('#file', path.join(ROOT, 'tests/browser-inputs/portrait.png'));
    await page.waitForFunction(() => window.__app.session?.name === 'portrait.png');
    const filename = await receive('export-during-new-image.png');
    results.push({ case:'PNG save A, select B before encoding completes', filename, imageAtSave:'synthetic-simple 480x360', imageAtDownload:await page.evaluate(() => ({name:window.__app.session.name,width:window.__app.session.work.width,height:window.__app.session.work.height})), bug:filename.startsWith('portrait_') });

    await init();
    await holdEncoding();
    await page.click('#save');
    await page.waitForFunction(() => !!window.__releaseEncoding);
    await page.locator('#bgColor').evaluate(el => {el.value = '#00ff00';el.dispatchEvent(new Event('input',{bubbles:true}));});
    const filename2 = await receive('export-during-background-change.png');
    results.push({case:'Transparent PNG save, switch to solid before encoding completes',filename:filename2,bug:filename2.includes('solid-00ff00')});

    await init();
    await holdEncoding();
    await page.click('#saveMask');
    await page.waitForFunction(() => !!window.__releaseEncoding);
    await page.setInputFiles('#file', path.join(ROOT, 'tests/browser-inputs/portrait.png'));
    await page.waitForFunction(() => window.__app.session?.name === 'portrait.png');
    const filename3 = await receive('mask-during-new-image.png');
    results.push({case:'Mask PNG save A, select B before encoding completes',filename:filename3,bug:filename3.startsWith('portrait_')});

    fs.writeFileSync(path.join(OUT,'additional-browser-checks.json'),JSON.stringify({when:new Date().toISOString(),results,errors},null,2));
    console.log(JSON.stringify({results,errors},null,2));
  } finally { await browser.close(); server.close(); }
})().catch(e => {console.error(e); process.exitCode=1});
