import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import puppeteer from 'puppeteer';
import { CHROME_LAUNCH_ARGS } from '../lib/chrome.mjs';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');

// 1. Every bin/ script that launches Puppeteer must pass CHROME_LAUNCH_ARGS.
const binDir = path.join(ROOT, 'bin');
const checked = [];
for (const entry of fs.readdirSync(binDir)) {
  const full = path.join(binDir, entry);
  if (!fs.statSync(full).isFile()) continue;
  const src = fs.readFileSync(full, 'utf8');
  if (!src.includes('puppeteer.launch')) continue;
  checked.push(entry);
  assert.ok(
    src.includes('CHROME_LAUNCH_ARGS'),
    `bin/${entry} calls puppeteer.launch without CHROME_LAUNCH_ARGS`,
  );
}
assert.ok(checked.length >= 9, `expected >= 9 Puppeteer launchers in bin/, found ${checked.length}`);

// 2. CHROME_LAUNCH_ARGS disables WebUSB, WebHID, and UsbDeviceDetection.
const disabledFlag = CHROME_LAUNCH_ARGS.find(a => a.startsWith('--disable-features='));
assert.ok(disabledFlag, 'missing --disable-features flag');
for (const feat of ['WebUSB', 'WebHID', 'UsbDeviceDetection']) {
  assert.ok(disabledFlag.includes(feat), `missing ${feat} in ${disabledFlag}`);
}

// 3. Live launch with resolved chrome-headless-shell + CHROME_LAUNCH_ARGS works cleanly.
const chromePath = execFileSync(
  'bash',
  ['-c', '. ./lib/chrome.sh && resolve_chrome && echo "$CHROME_PATH"'],
  { cwd: ROOT, encoding: 'utf8' },
).trim();
const browser = await puppeteer.launch({
  headless: 'shell',
  executablePath: chromePath,
  args: CHROME_LAUNCH_ARGS,
});
try {
  const page = await browser.newPage();
  await page.setContent('<p>ok</p>');
  const text = await page.evaluate(() => document.querySelector('p').textContent);
  assert.equal(text, 'ok');
} finally {
  await browser.close();
}

console.log(`PASS chrome-launch (${checked.length} bin launchers verified)`);
