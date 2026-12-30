// --max-font-sizes gate: must pass a 2-size page and fail (listing sizes + selectors) a 3-size page.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import puppeteer from 'puppeteer';
import { CHROME_LAUNCH_ARGS } from '../lib/chrome.mjs';
import { evaluateDesignQuality, checkMaxFontSizes } from '../lib/design-quality.mjs';

// Pure gate, both directions.
assert.equal(checkMaxFontSizes({ 14: ['p'], 12: ['small'] }, 2).ok, true);
const pure = checkMaxFontSizes({ 14: ['p'], 12: ['small'], 19: ['h1.big'] }, 2);
assert.equal(pure.ok, false);
assert.ok(pure.lines[0].includes('12px, 14px, 19px') && pure.lines.some((l) => l.includes('19px: h1.big')));

const page2 = '<!doctype html><style>button,input{font:inherit}</style><body style="font:14px sans-serif"><p>Body</p><small style="font-size:12px">Small</small><button>Go</button><input value="x"></body>';
const page3 = page2.replace('</body>', '<h1 style="font-size:19px" class="big">Third</h1></body>');

const chromePath = process.env.CHROME_PATH || execFileSync('bash', ['-c', '. ./lib/chrome.sh && resolve_chrome && echo "$CHROME_PATH"'], { encoding: 'utf8' }).trim();
const browser = await puppeteer.launch({ headless: 'shell', executablePath: chromePath, args: CHROME_LAUNCH_ARGS });
try {
  const page = await browser.newPage();
  await page.setViewport({ width: 1440, height: 900 });
  const usage = async (html) => {
    await page.setContent(html, { waitUntil: 'load' });
    return (await page.evaluate(evaluateDesignQuality, { fullPage: true })).metrics.fontSizeUsage;
  };
  const u2 = await usage(page2);
  assert.deepEqual(Object.keys(u2).sort(), ['12', '14'], `2-size page measured ${JSON.stringify(u2)}`);
  assert.equal(checkMaxFontSizes(u2, 2).ok, true);
  const u3 = await usage(page3);
  const r3 = checkMaxFontSizes(u3, 2);
  assert.equal(r3.ok, false, 'a 3rd planted font size must be caught');
  assert.ok(r3.lines.some((l) => l.includes('19px') && l.includes('h1.big')), r3.lines.join('\n'));
} finally {
  await browser.close();
}

// CLI end to end: exit 0 on 2 sizes, exit 1 naming the third on 3 sizes.
const dir = mkdtempSync(join(tmpdir(), 'mfs-'));
const run = (html, n) => {
  const f = join(dir, `p${n}.html`);
  writeFileSync(f, html);
  return spawnSync('bin/design-quality', ['--max-font-sizes', '2', '-w', '0', `file://${f}`], { encoding: 'utf8' });
};
const ok = run(page2, 2), bad = run(page3, 3);
assert.equal(ok.status, 0, ok.stderr);
assert.equal(bad.status, 1, 'CLI must exit non-zero on 3 font sizes');
assert.ok(bad.stderr.includes('19px') && bad.stderr.includes('h1.big'), bad.stderr);
console.log('max-font-sizes: pure gate, rendered page, and CLI pass in both directions');
