// Post-build check: required files exist in dist, vendor JS is real JS (not an HTML fallback), no private data leaked.
import { readFileSync, existsSync, readdirSync, statSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
const dist = new URL('../dist/', import.meta.url).pathname;
const must = ['index.html', 'vendor/opencv/opencv.js', 'vendor/opencv/LICENSE.txt'];
for (const f of must) if (!existsSync(join(dist, f))) { console.error('missing in dist:', f); process.exit(1); }
const js = readFileSync(join(dist, 'vendor/opencv/opencv.js'));
if (js.subarray(0, 200).toString().includes('<html')) { console.error('opencv.js looks like HTML'); process.exit(1); }
const sha = createHash('sha256').update(js).digest('hex');
const expected = '63366510248adf3a7eddf3e793dd825404efb7df3749f4d6f8557c7fa4ca8aa0';
if (sha !== expected) { console.error('opencv.js hash mismatch', sha); process.exit(1); }
const walk = (d) => readdirSync(d).flatMap((n) => statSync(join(d, n)).isDirectory() ? walk(join(d, n)) : [join(d, n).slice(dist.length)]);
const files = walk(dist);
const banned = files.filter((f) => /(^|\/)(evaluation|references|docs)\/|\.csv$|\.docx$|\.env|service-?account/i.test(f));
if (banned.length) { console.error('private files in dist:', banned); process.exit(1); }
console.log(`dist ok: ${files.length} files, opencv.js sha256 ${sha.slice(0, 12)}…`);
