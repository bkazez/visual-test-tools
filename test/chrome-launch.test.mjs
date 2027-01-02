import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import puppeteer from 'puppeteer';
import os from 'node:os';
import { CHROME_LAUNCH_ARGS, launchChrome } from '../lib/chrome.mjs';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');

// 1. Every bin/ script and lib/ module that drives Puppeteer launches through launchChrome,
//    so each gets the resolved binary, headless mode, profile and CHROME_LAUNCH_ARGS.
const checked = [];
for (const dir of ['bin', 'lib']) {
  for (const entry of fs.readdirSync(path.join(ROOT, dir))) {
    const full = path.join(ROOT, dir, entry);
    if (!fs.statSync(full).isFile() || entry === 'chrome.mjs') continue;
    const src = fs.readFileSync(full, 'utf8');
    assert.ok(!src.includes('puppeteer.launch('), `${dir}/${entry} calls puppeteer.launch directly; use launchChrome`);
    if (src.includes('launchChrome(puppeteer')) checked.push(`${dir}/${entry}`);
  }
}
assert.ok(checked.length >= 10, `expected >= 10 launchChrome launchers, found ${checked.length}`);

// 2. CHROME_LAUNCH_ARGS disables WebUSB, WebHID, and UsbDeviceDetection.
const disabledFlag = CHROME_LAUNCH_ARGS.find(a => a.startsWith('--disable-features='));
assert.ok(disabledFlag, 'missing --disable-features flag');
for (const feat of ['WebUSB', 'WebHID', 'UsbDeviceDetection']) {
  assert.ok(disabledFlag.includes(feat), `missing ${feat} in ${disabledFlag}`);
}

// 3. resolve_chrome reads the puppeteer cache for this platform, skips the downloaded .zip,
//    and falls back to a system Chromium with a profile under a plain home folder.
const resolve = (home, extra = {}) => execFileSync(
  'bash',
  ['-c', '. ./lib/chrome.sh && resolve_chrome && printf "%s\\n%s\\n%s" "$CHROME_PATH" "$CHROME_HEADLESS_MODE" "$CHROME_PROFILE_BASE"'],
  { cwd: ROOT, encoding: 'utf8', env: { PATH: process.env.PATH, HOME: home, ...extra } },
).split('\n');
const fakeHome = fs.mkdtempSync(path.join(os.tmpdir(), 'vtt-home-'));
try {
  const plat = process.platform === 'darwin' ? ['mac', process.arch === 'arm64' ? 'mac-arm64' : 'mac-x64'] : ['linux', 'linux64'];
  const shellDir = path.join(fakeHome, '.cache/puppeteer/chrome-headless-shell');
  for (const v of ['1.0.0', '2.0.0']) {
    const bin = path.join(shellDir, `${plat[0]}-${v}`, `chrome-headless-shell-${plat[1]}`, 'chrome-headless-shell');
    fs.mkdirSync(path.dirname(bin), { recursive: true });
    fs.writeFileSync(bin, '#!/bin/sh\n', { mode: 0o755 });
  }
  fs.writeFileSync(path.join(shellDir, `${plat[0]}-9.0.0-chrome-headless-shell-${plat[1]}.zip`), '');
  assert.deepEqual(resolve(fakeHome), [path.join(shellDir, `${plat[0]}-2.0.0`, `chrome-headless-shell-${plat[1]}`, 'chrome-headless-shell'), 'shell', '']);

  const system = ['/usr/bin/chromium-browser', '/usr/bin/chromium', '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable'].find(p => fs.existsSync(p));
  if (system) {
    assert.deepEqual(resolve(path.join(fakeHome, 'empty')), [system, 'full', path.join(fakeHome, 'empty', 'chromium-test-profiles')]);
    assert.deepEqual(resolve(fakeHome, { CHROME_PATH: system }), [system, 'full', path.join(fakeHome, 'chromium-test-profiles')]);
  }
} finally {
  fs.rmSync(fakeHome, { recursive: true, force: true });
}

// 4. Live launch through launchChrome with what resolve_chrome resolved here.
const [chromePath, mode, profileBase] = resolve(process.env.HOME);
Object.assign(process.env, { CHROME_PATH: chromePath, CHROME_HEADLESS_MODE: mode, CHROME_PROFILE_BASE: profileBase });
const browser = await launchChrome(puppeteer);
const profileDir = browser.process().spawnargs.find(a => a.startsWith('--user-data-dir='))?.slice('--user-data-dir='.length);
try {
  const page = await browser.newPage();
  await page.setContent('<p>ok</p>');
  const text = await page.evaluate(() => document.querySelector('p').textContent);
  assert.equal(text, 'ok');
} finally {
  await browser.close();
}
if (profileBase) {
  assert.equal(path.dirname(profileDir), profileBase, 'a confined Chrome gets its profile under CHROME_PROFILE_BASE');
  for (let i = 0; i < 20 && fs.existsSync(profileDir); i++) await new Promise(r => setTimeout(r, 100));
  assert.ok(!fs.existsSync(profileDir), `throwaway profile ${profileDir} removed after close`);
}

console.log(`PASS chrome-launch (${checked.length} launchers verified, ${mode} Chrome at ${chromePath})`);
