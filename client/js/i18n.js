// Texts: every visible text has a key ("shop.payHow", "ui.adm-goto", "cityNames.Poti").
// Defaults live in ka.js; the admin's own texts (Admin → თარგმანი) come from the server and are patched into KA.
import { KA } from './ka.js';

export function flatten(o, pre = '', out = {}) {
  for (const k of Object.keys(o)) {
    const v = o[k], key = pre ? pre + '.' + k : k;
    if (typeof v === 'string') out[key] = v;
    else if (v && typeof v === 'object') flatten(v, key, out);
  }
  return out;
}
export const DEF = flatten(KA); // the shipped defaults, kept for "reset"

function locate(key) {
  const parts = key.split('.'); let o = KA;
  for (let i = 0; i < parts.length - 1; i++) { o = o[parts[i]]; if (!o || typeof o !== 'object') return null; }
  return [o, parts[parts.length - 1]];
}
// t('err.noPath') or t('ev.wave', { n: 3 })
export function t(key, params) {
  const at = locate(key); let s = at && typeof at[0][at[1]] === 'string' ? at[0][at[1]] : key;
  if (params) for (const p in params) s = s.split('{' + p + '}').join(params[p]);
  return s;
}
// set one text (null = back to the default); unknown keys are ignored
export function setText(key, val) {
  if (!(key in DEF)) return false;
  const at = locate(key); if (!at) return false;
  at[0][at[1]] = typeof val === 'string' && val !== '' ? val : DEF[key];
  return true;
}
export function applyTexts(map) { for (const k in map || {}) setText(k, map[k]); }
// fill page elements marked with data-t (text), data-tp (placeholder), data-tt (tooltip), data-tc (meta content)
export function applyDom(root = document) {
  root.querySelectorAll('[data-t]').forEach(el => { el.textContent = t(el.dataset.t); });
  root.querySelectorAll('[data-tp]').forEach(el => { el.placeholder = t(el.dataset.tp); });
  root.querySelectorAll('[data-tt]').forEach(el => { el.title = t(el.dataset.tt); });
  root.querySelectorAll('[data-tc]').forEach(el => { el.setAttribute('content', t(el.dataset.tc)); });
}
