// What an ad blocker would hide on a page we made. Blocker lists hide
// elements by name as well as ads: EasyList's `.share-btn` and AdGuard's
// `a[href^="https://wa.me/"]` hid continuo.fm's Share buttons (2026-12-03),
// and a visitor behind a blocker sees only that the button does nothing.
// Driven by bin/blocked-elements; a project's own browser tests can import it
// to run their checks with the lists applied.
//
//   const selectors = await blockerSelectors();
//   await page.evaluateOnNewDocument(applyHidingRules, selectors);
//
// Only the lists' generic hiding rules (`##selector`, no domain, plain CSS)
// are used: they are the ones that reach a page nobody wrote a rule for.

import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

export const BLOCKLISTS = [
  'https://easylist.to/easylist/easylist.txt',
  'https://easylist.to/easylist/fanboy-social.txt',
  'https://secure.fanboy.co.nz/fanboy-annoyance.txt',
  'https://ublockorigin.github.io/uAssets/filters/filters.txt',
  'https://ublockorigin.github.io/uAssets/filters/annoyances-others.txt',
  'https://filters.adtidy.org/extension/ublock/filters/4.txt',
  'https://filters.adtidy.org/extension/ublock/filters/14.txt',
];
const CACHE_DIR = path.join(os.homedir(), '.cache', 'blocklists');
const DAY_MS = 24 * 60 * 60 * 1000;
const PROCEDURAL = /:(-abp-|has-text|xpath|upward|remove|matches-|style\(|watch-attr|min-text|others)/;

// Every generic hiding rule in the lists, fetched at most once a day.
export async function blockerSelectors() {
  fs.mkdirSync(CACHE_DIR, { recursive: true });
  const selectors = new Set();
  for (const url of BLOCKLISTS) {
    const file = path.join(CACHE_DIR, url.replace(/[^a-z0-9.]+/gi, '_'));
    const fresh = fs.existsSync(file) && Date.now() - fs.statSync(file).mtimeMs < DAY_MS;
    if (!fresh) {
      const res = await fetch(url);
      if (!res.ok) throw new Error(`${url} answered ${res.status}`);
      fs.writeFileSync(file, await res.text());
    }
    for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
      const rule = line.trim();
      if (rule.startsWith('##') && !PROCEDURAL.test(rule)) selectors.add(rule.slice(2));
    }
  }
  return [...selectors];
}

// Runs in the page (pass to evaluateOnNewDocument): one stylesheet hiding
// every rule's matches, as a blocker does. Each selector is checked first,
// since one this browser cannot parse would void the whole rule it sits in.
export function applyHidingRules(selectors) {
  document.addEventListener('DOMContentLoaded', () => {
    const valid = selectors.filter((sel) => { try { document.querySelector(sel); return true; } catch { return false; } });
    const style = document.createElement('style');
    style.dataset.blockerRules = '';
    for (let i = 0; i < valid.length; i += 500) {
      style.textContent += `${valid.slice(i, i + 500).join(',')}{display:none!important}\n`;
    }
    document.head.appendChild(style);
  });
}

// Runs in the page: every element the rules hide that would otherwise show,
// with the rules that hide it. Only the outermost hidden element is listed.
export function findBlocked(selectors) {
  const rules = document.querySelector('style[data-blocker-rules]');
  if (!rules) return [{ element: '(the hiding rules were never applied)', rules: [] }];
  const hits = [];
  for (const sel of selectors) {
    let matches;
    try { matches = document.querySelectorAll(sel); } catch { continue; }
    for (const el of matches) hits.push([el, sel]);
  }
  rules.disabled = true;
  const shown = hits.filter(([el]) => el.checkVisibility());
  rules.disabled = false;
  const byElement = new Map();
  for (const [el, sel] of shown) {
    if (!byElement.has(el)) byElement.set(el, []);
    byElement.get(el).push(sel);
  }
  const describe = (el) => {
    const id = el.id ? `#${el.id}` : '';
    const cls = typeof el.className === 'string' && el.className.trim() ? `.${el.className.trim().split(/\s+/).join('.')}` : '';
    const text = (el.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 40);
    return `<${el.tagName.toLowerCase()}${id}${cls}>${text ? ` "${text}"` : ''}`;
  };
  return [...byElement]
    .filter(([el]) => ![...byElement.keys()].some(other => other !== el && other.contains(el)))
    .map(([el, sels]) => ({ element: describe(el), rules: sels }));
}
