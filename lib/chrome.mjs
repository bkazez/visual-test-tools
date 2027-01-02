import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// Chromium's USB/HID backends open AppleUSBHostDeviceUserClient on macOS attach,
// racing AppleUSBAudioDevice on EP0 and wedging XMOS USB DACs (e.g. Grace m900).
export const CHROME_LAUNCH_ARGS = [
  '--disable-features=WebUSB,WebHID,UsbDeviceDetection',
  // Linux CI/containers without unprivileged user namespaces: opt in with VTT_NO_SANDBOX=1.
  ...(process.env.VTT_NO_SANDBOX === '1' ? ['--no-sandbox'] : []),
];

// For node callers not started from a bin/ script: runs lib/chrome.sh resolve_chrome and
// puts what it exports into process.env for launchChrome.
export function resolveChrome() {
  const sh = new URL('./chrome.sh', import.meta.url).pathname;
  const [CHROME_PATH, CHROME_HEADLESS_MODE, CHROME_PROFILE_BASE] = execFileSync('bash', ['-c', '. "$0" && resolve_chrome && printf "%s\\n%s\\n%s" "$CHROME_PATH" "$CHROME_HEADLESS_MODE" "$CHROME_PROFILE_BASE"', sh], { encoding: 'utf8' }).split('\n');
  return Object.assign(process.env, { CHROME_PATH, CHROME_HEADLESS_MODE, CHROME_PROFILE_BASE });
}

const STALE_PROFILE_MS = 3600e3;

// Launches the Chrome that lib/chrome.sh resolve_chrome exported. `profile` names a
// persistent profile; without one a confined Chrome gets a throwaway profile it can reach.
export async function launchChrome(puppeteer, { args = [], profile, ...options } = {}) {
  const env = process.env;
  const base = env.CHROME_PROFILE_BASE || '';
  let userDataDir, throwaway = false;
  if (profile) {
    userDataDir = base ? path.join(path.dirname(base), 'chromium-profiles', profile) : path.join(os.homedir(), '.cache', `${profile}-profile`);
    fs.mkdirSync(userDataDir, { recursive: true });
  } else if (base) {
    fs.mkdirSync(base, { recursive: true });
    for (const old of fs.readdirSync(base)) { // what an interrupted run left
      try { if (Date.now() - fs.statSync(path.join(base, old)).mtimeMs > STALE_PROFILE_MS) fs.rmSync(path.join(base, old), { recursive: true, force: true }); } catch { /* in use */ }
    }
    userDataDir = fs.mkdtempSync(path.join(base, 'p-'));
    throwaway = true;
  }
  const browser = await puppeteer.launch({
    headless: env.CHROME_HEADLESS_MODE === 'full' ? true : 'shell',
    ...(env.CHROME_PATH ? { executablePath: env.CHROME_PATH } : {}),
    ...(userDataDir ? { userDataDir } : {}),
    ...options,
    args: [...CHROME_LAUNCH_ARGS, ...args],
  });
  // Removed once Chrome's process is gone: removing it while Chrome still writes leaves files.
  if (throwaway) browser.process()?.once('exit', () => { try { fs.rmSync(userDataDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch { /* swept at a later launch */ } });
  return browser;
}
