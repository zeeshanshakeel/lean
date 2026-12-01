'use strict';
/* Shared UI: sheets, chips, toasts, photo pickers. */

const MEALS = [['breakfast', 'Breakfast'], ['lunch', 'Lunch'], ['dinner', 'Dinner'], ['snack', 'Snack']];
const mealName = m => (MEALS.find(x => x[0] === m) || MEALS[3])[1];
function autoMeal() { const d = new Date(), h = d.getHours() + d.getMinutes() / 60; return h < 10.5 ? 'breakfast' : h < 15 ? 'lunch' : h < 17.5 ? 'snack' : h < 21.5 ? 'dinner' : 'snack'; }

const UI = { tab: 'today', back: null, day: todayKey(), meal: autoMeal(), pf: {}, sf: {}, pOn: null, pChip: null, sOn: null, sChip: null, sClose: null, undo: null, chart: 'past' };

const chips = (k, opts, cur, cls = '') => `<div class="chips ${cls}" role="group">${opts.map(([v, l, s]) =>
  `<button class="chip${String(v) === String(cur) ? ' on' : ''}" data-act="chip" data-k="${k}" data-v="${esc(v)}" aria-pressed="${String(v) === String(cur)}">${esc(l)}${s ? `<div class="tiny dim">${esc(s)}</div>` : ''}</button>`).join('')}</div>`;
const mealChips = cur => chips('meal', MEALS, cur);

function openSheet(html, o = {}) {
  UI.sf = o.form || {}; UI.sOn = o.onInput || null; UI.sChip = o.onChip || null; UI.sClose = o.onClose || null;
  const root = $('#sheet'), body = `<div class="sheet-body">${html}</div>`;
  if (root.classList.contains('open') && $('.sheet', root)) {
    const sh = $('.sheet', root); sh.classList.toggle('tall', !!o.tall); sh.innerHTML = `<div class="grab"></div>${body}`; sh.scrollTop = 0;
  } else {
    root.innerHTML = `<div class="scrim" data-act="closeSheet"></div><div class="sheet${o.tall ? ' tall' : ''}" role="dialog" aria-modal="true"><div class="grab"></div>${body}</div>`;
    void root.offsetHeight; root.classList.add('open');
  }
  hydratePhotos(root);
  $$('.bignum input', root).forEach(sizeBig);
  if (o.focus) { const f = $(o.focus, root); if (f) { f.focus({ preventScroll: true }); if (f.value && f.select) f.select(); } }
}
function setSheet(html) { const b = $('#sheet .sheet-body'); if (b) { b.innerHTML = html; hydratePhotos(b); $$('.bignum input', b).forEach(sizeBig); } }
function closeSheet() {
  const root = $('#sheet'); root.classList.remove('open'); stopScanner();
  const fn = UI.sClose; UI.sClose = null; fn?.();
  setTimeout(() => { if (!root.classList.contains('open')) root.innerHTML = ''; }, 300);
}
/* Big number fields grow with what you type so the unit sits right next to the number. */
function sizeBig(el) { const v = el.value || el.placeholder || '0', dots = (v.match(/[.,]/g) || []).length; el.style.width = `${Math.max(1.4, v.length - dots * 0.55 + 0.25)}ch`; }

let toastT;
function toast(msg, undo) {
  const t = $('#toast');
  t.innerHTML = `<span>${esc(msg)}</span>${undo ? '<button data-act="undo">Undo</button>' : ''}`;
  UI.undo = undo || null; t.classList.add('show'); clearTimeout(toastT);
  toastT = setTimeout(() => { t.classList.remove('show'); UI.undo = null; }, undo ? 5000 : 2800);
}

/* Camera (direct) vs library (screenshots). mode decides what happens with the picture. */
function pickPhoto(mode, library = false) { UI.camMode = mode; const i = $(library ? '#libInput' : '#camInput'); i.value = ''; i.click(); }
async function fileToImages(file) {
  const url = URL.createObjectURL(file);
  try { return { big: await imgToJpeg(url, 1280, 0.82), thumb: await imgToJpeg(url, 360, 0.72) }; }
  finally { URL.revokeObjectURL(url); }
}
const field = (id, label, value, attrs = '') => `<div class="field"><label for="${id}">${label}</label><input id="${id}" ${attrs} value="${esc(value ?? '')}"></div>`;
const statusNote = (tone, text) => `<div class="note ${tone || ''}">${text}</div>`;
