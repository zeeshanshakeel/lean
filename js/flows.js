'use strict';
/* Logging flows (memory.md Section 10): food, workouts, scale, measurements, daily habits. */

const escRe = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const r1 = x => Math.round((+x || 0) * 10) / 10;
const fmtQ = q => String(Math.round(q * 100) / 100);
const nowLocal = () => { const d = new Date(); return `${keyOf(d)}T${pad(d.getHours())}:${pad(d.getMinutes())}`; };
const isoToLocal = ts => { const d = new Date(ts); return `${keyOf(d)}T${pad(d.getHours())}:${pad(d.getMinutes())}`; };
const latestWeight = () => { const w = weighIns().filter(x => x.weight_kg); return w.length ? w[w.length - 1].weight_kg : (S.user.goals.start_weight_kg || 75); };

/* ---------- food: shared ---------- */
function addFoods(items, close = true) {
  const k = UI.day, ts = tsFor(k), ids = [];
  for (const it of items) {
    const e = { id: uid(), ts, meal: UI.meal, source: it.source || 'other', name: (it.name || 'Food').trim(), kcal: Math.round(+it.kcal || 0), protein_g: r1(it.protein_g),
      carbs_g: it.carbs_g != null ? r1(it.carbs_g) : null, fat_g: it.fat_g != null ? r1(it.fat_g) : null, estimated: it.estimated ?? true, detail: it.detail || '' };
    if (it.photo) e.photo = it.photo;
    if (it.items) e.items = it.items;
    S.food_entries.push(e); ids.push(e.id);
  }
  save(); if (close) closeSheet(); render();
  const total = sumBy(items, 'kcal');
  toast(items.length === 1 ? `${items[0].name} · ${fmt(total)} kcal` : `${items.length} items · ${fmt(total)} kcal`, () => { S.food_entries = S.food_entries.filter(e => !ids.includes(e.id)); });
}
function recents(limit = 10) {
  const out = [], seen = new Set();
  for (const e of [...S.food_entries].sort((a, b) => a.ts < b.ts ? 1 : -1)) {
    const n = e.name.trim().toLowerCase(); if (seen.has(n)) continue; seen.add(n); out.push(e);
    if (out.length >= limit) break;
  }
  return out;
}

/* ---------- Add hub ---------- */
function openAdd(meal) {
  UI.meal = meal || (UI.day === todayKey() ? autoMeal() : UI.meal);
  const rec = recents(10); UI.rec = rec;
  const tile = (act, icon, label) => `<button class="tile" data-act="${act}"><span class="ic">${icon}</span>${label}</button>`;
  openSheet(`<div class="sheet-title"><h2>Log</h2><span class="pill">${UI.day === todayKey() ? 'Today' : esc(dateLabel(UI.day))}</span></div>
    ${mealChips(UI.meal)}
    <div class="add-grid" style="margin-top:14px">
      ${tile('textLog', I.type, 'Type it')}
      ${tile('snap', I.camera, 'Photo')}
      ${tile('shot', I.image, 'Screenshot')}
      ${tile('label', I.label, 'Label')}
      ${tile('barcode', I.barcode, 'Barcode')}
      ${tile('quick', I.bolt, 'Calories')}
    </div>
    <button class="ln" data-act="search" style="margin-top:6px"><span class="lk">Search foods</span><i></i><span class="lv">›</span></button>
    ${rec.length ? `<h3 class="cap" style="margin:18px 0 8px">Recent</h3><div class="recent">${rec.map((e, i) =>
      `<button class="rchip" data-act="relog" data-i="${i}"><span class="grow"><div class="nm">${esc(e.name)}</div><div class="kc num">${fmt(e.kcal)} kcal</div></span><span class="plus">${IS.plus}</span></button>`).join('')}</div>` : ''}
    <h3 class="cap" style="margin:18px 0 8px">Track</h3>
    <div class="add-grid four">
      ${tile('workout', I.run, 'Workout')}
      ${tile('weighIn', I.scale, 'Weigh-in')}
      ${tile('measure', I.ruler, 'Waist')}
      ${tile('habits', I.moon, 'Day')}
    </div>`, { onChip: (k, v) => { if (k === 'meal') UI.meal = v; } });
}

/* ---------- typed food ("3 eggs, 1 roti, glass of milk") ---------- */
const STOP = ['a', 'an', 'of', 'the', 'some', 'with', 'my', 'small', 'large', 'medium', 'big', 'little', 'bowl', 'bowls', 'plate', 'plates', 'cup', 'cups', 'glass', 'glasses', 'slice', 'slices', 'piece', 'pieces', 'scoop', 'scoops', 'tbsp', 'tsp', 'can', 'cans', 'pouch', 'gm', 'ml', 'and', 'half', 'full', 'fresh', 'homemade', 'cooked', 'boiled', 'grilled', 'whole', 'wheat', 'plain', 'hot', 'cold', 'had', 'ate'];
const NUMW = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, half: 0.5, quarter: 0.25, couple: 2, ek: 1, teen: 3 };
function parseFoodText(text) {
  const lib = S.my_foods;
  return text.toLowerCase().split(/,|;|\n|\+|&|\band\b|\bwith\b|\baur\b/).map(s => s.trim()).filter(Boolean).map(raw => {
    let s = ` ${raw} `, qty = 1, grams = null;
    const gm = s.match(/(\d+(?:\.\d+)?)\s*(g|gm|gms|gram|grams|ml)\b/); if (gm) { grams = +gm[1]; s = s.replace(gm[0], ' '); }
    const fr = s.match(/(\d+)\s*\/\s*(\d+)/), nm = s.match(/\d+(?:\.\d+)?/);
    if (fr) { qty = +fr[1] / +fr[2]; s = s.replace(fr[0], ' '); }
    else if (nm) { qty = +nm[0]; s = s.replace(nm[0], ' '); }
    else for (const [w, v] of Object.entries(NUMW)) { const re = new RegExp(`\\b${w}\\b`); if (re.test(s)) { qty = v; s = s.replace(re, ' '); break; } }
    const unit = (s.match(/\b(cups?|plates?|glass(?:es)?|slices?|scoops?|bowls?|pieces?|tbsp|tsp|cans?|pouch(?:es)?|small|large|medium)\b/) || [])[1] || null;
    const own = lib.find(m => s.includes(m.name.toLowerCase()) || (s.trim().length >= 4 && m.name.toLowerCase().includes(s.trim())));
    if (own) return { raw, matched: true, name: own.name, label: qty === 1 ? (own.serving || '1 meal') : `${fmtQ(qty)} × ${own.serving || 'meal'}`, kcal: own.kcal * qty, protein_g: (own.protein_g ?? own.protein ?? 0) * qty, carbs_g: own.carbs_g != null ? own.carbs_g * qty : null, fat_g: own.fat_g != null ? own.fat_g * qty : null, source: 'other' };
    let best = null, bl = 0, alias = '';
    for (const f of FOODS) for (const a of f.aliases) if (a.length > bl && new RegExp(`\\b${escRe(a)}\\b`).test(s)) { best = f; bl = a.length; alias = a; }
    if (!best) return { raw, matched: false, kcal: '', protein_g: 0 };
    // Leftover words we can't explain (e.g. "halal house chicken over rice") → only a rough guess.
    const known = new Set([...alias.split(' '), ...STOP]);
    const unsure = s.replace(new RegExp(`\\b${escRe(alias)}\\b`), ' ').split(/[^a-z]+/).filter(w => w.length > 1 && !known.has(w)).length >= 2;
    let p = best.portions[0];
    if (unit) { const u0 = unit.replace(/(es|s)$/, ''); const hit = best.portions.find(x => x.label.toLowerCase().includes(u0)); if (hit) p = hit; }
    if (grams && best.k100) return { raw, matched: true, unsure, name: best.name, label: `${grams} g`, kcal: best.k100 * grams / 100, protein_g: best.p100 * grams / 100 };
    return { raw, matched: true, unsure, name: best.name, label: qty === 1 ? p.label : `${fmtQ(qty)} × ${p.label.replace(/^1 /, '')}`, kcal: p.kcal * qty, protein_g: p.protein * qty };
  });
}
function openTextLog(prefill = '') {
  UI.tl = { items: [], ai: false };
  openSheet(`<div class="sheet-title"><h2>Type what you ate</h2><span class="pill">${esc(mealName(UI.meal))}</span></div>
    <textarea id="tl" data-f="text" placeholder="3 eggs, 1 roti, glass of milk" rows="3">${esc(prefill)}</textarea>
    <p class="tiny dim" style="margin-top:6px">Separate foods with commas. Amounts help: “2 rotis”, “150 g chicken”, “1 cup rice”.</p>
    <div id="tlres"></div>
    <div id="tlbtn"><button class="btn" data-act="textParse">Estimate</button></div>`, { form: { text: prefill }, focus: '#tl' });
}
function renderTextResults() {
  const st = UI.tl, items = st.items, total = sumBy(items, i => +i.kcal || 0);
  const unmatched = items.some(i => !i.matched || i.unsure);
  $('#tlres').innerHTML = `<div style="margin-top:12px">${items.map((it, n) => `<div class="ai-item"><div class="row">
      <span class="grow"><div class="nm">${esc(it.matched ? it.name : it.raw)}</div><div class="dt small muted">${it.matched ? `${it.unsure ? `<span style="color:var(--gold)">Best guess from “${esc(it.raw)}”. Check it</span> · ` : ''}${esc(it.label || it.amount || '')}${it.protein_g ? ` · ${Math.round(it.protein_g)} g protein` : ''}` : 'Not in the food list. Type the calories'}</div></span>
      <input class="kin num" data-f="tk:${n}" inputmode="numeric" value="${it.kcal === '' ? '' : Math.round(it.kcal)}" placeholder="kcal" aria-label="Calories for ${esc(it.name || it.raw)}">
      <button class="rm" data-act="tlRm" data-n="${n}" aria-label="Remove">${IS.x}</button></div></div>`).join('')}</div>
    ${st.ai ? `<p class="tiny dim" style="margin-top:8px">AI estimate. Adjust anything that looks off.</p>` : ''}
    ${!st.ai && hasAI() ? `<button class="btn sm ghost" data-act="textAI" style="margin-top:10px">${IS.spark} ${unmatched ? 'Estimate the missing ones with AI' : 'Let AI estimate instead'}</button>` : ''}`;
  $('#tlbtn').innerHTML = items.length ? `<div class="row" style="margin-top:14px">${mealChips(UI.meal)}</div><button class="btn" data-act="textSave" id="tlsave" ${items.every(i => +i.kcal > 0) ? '' : 'disabled'}>Add ${items.length} item${items.length > 1 ? 's' : ''} · ${fmt(total)} kcal</button>` : `<button class="btn" data-act="textParse">Estimate</button>`;
}

/* ---------- photo of a meal (AI) ---------- */
const FAT = [['none', 'None', 0], ['little', 'A little', 45], ['normal', 'Normal', 120], ['lot', 'A lot', 240]];
const FAT_SUB = { none: 'no extra', little: '+45 kcal', normal: '+120 kcal', lot: '+240 kcal' };
async function startMealPhoto(big, thumb) {
  const photoId = 'p_' + uid();
  await idb.put(photoId, thumb); photoCache.set(photoId, thumb);
  if (!hasAI()) return openQuick({ photo: photoId, note: 'Type the calories. <b>Tip:</b> add your free Gemini key in <b>Settings → AI</b> and photos get estimated for you.' });
  const st = { photoId, big, items: [], fat: 'none', hint: '', low: 0, high: 0, base: 0, note: '' };
  UI.photo = st; photoLoading(st); analysePhoto(st);
}
function photoLoading(st) {
  openSheet(`<div class="sheet-title"><h2>Estimating…</h2><span class="pill">${esc(mealName(UI.meal))}</span></div>
    <div class="photo"><img data-photo="${st.photoId}" alt="Your meal"><div class="scan"><div class="spinner"></div>Looking at your plate</div></div>
    <button class="btn ghost" data-act="photoManual">Enter calories myself</button>`,
  { onClose: () => { st.cancelled = true; if (!st.saved && !photoIds().has(st.photoId)) idb.del(st.photoId); } });
}
async function analysePhoto(st) {
  try {
    const r = await aiMealPhoto(st.big, st.hint);
    if (st.cancelled) return;
    st.items = (r.items || []).filter(i => i && i.name).map(i => ({ name: String(i.name).slice(0, 60), g0: Math.max(1, +i.grams || 100), g: Math.max(1, +i.grams || 100), k0: Math.max(0, +i.kcal || 0), p0: Math.max(0, +i.protein_g || 0), c0: Math.max(0, +i.carbs_g || 0), f0: Math.max(0, +i.fat_g || 0) }));
    if (!st.items.length) throw new Error('No food spotted. Try another angle, or describe it below.');
    st.base = sumBy(st.items, 'k0'); st.low = +r.kcal_low || st.base * 0.8; st.high = +r.kcal_high || st.base * 1.25; st.note = r.note || '';
    if (st.fat === 'none' && r.likely_cooked_in_fat) st.fat = 'little';
    photoReview(st);
  } catch (e) {
    if (st.cancelled) return;
    setSheet(`<div class="sheet-title"><h2>Couldn’t estimate</h2></div>
      <div class="photo" style="aspect-ratio:16/9"><img data-photo="${st.photoId}" alt="Your meal"></div>
      <div class="note warn" style="margin-top:12px">${esc(e.message)}</div>
      <div class="field" style="margin-top:14px"><label for="hint">Describe it (helps a lot)</label><textarea id="hint" data-f="hint" placeholder="e.g. 2 rotis, chicken karahi, small salad">${esc(st.hint)}</textarea></div>
      <div class="btnrow"><button class="btn ghost" data-act="photoManual">Enter myself</button><button class="btn" data-act="photoRetry">Try again</button></div>`);
    UI.sOn = (f, v) => { if (f === 'hint') st.hint = v; };
  }
}
function photoTotals(st) {
  const sc = i => i.g / i.g0;
  const items = sumBy(st.items, i => i.k0 * sc(i)), fat = FAT.find(f => f[0] === st.fat)[2], ratio = st.base ? items / st.base : 1;
  return { kcal: items + fat, protein: sumBy(st.items, i => i.p0 * sc(i)), carbs: sumBy(st.items, i => i.c0 * sc(i)), fatG: sumBy(st.items, i => i.f0 * sc(i)) + fat / 9, low: st.low * ratio + fat, high: st.high * ratio + fat };
}
function photoReview(st) {
  const t = photoTotals(st);
  setSheet(`<div class="sheet-title"><h2>Check the portions</h2><span class="pill">${esc(mealName(UI.meal))}</span></div>
    <div class="photo" style="aspect-ratio:16/9"><img data-photo="${st.photoId}" alt="Your meal"></div>
    <div class="live" id="ptot"></div>
    <div>${st.items.map((i, n) => `<div class="ai-item">
      <div class="row"><span class="grow nm">${esc(i.name)}</span><span class="num muted small" id="ig${n}">${Math.round(i.g)} g</span><span class="num" style="min-width:56px;text-align:right;font-weight:650" id="ik${n}">${fmt(i.k0 * i.g / i.g0)}</span>
        <button class="rm" data-act="photoRm" data-n="${n}" aria-label="Remove ${esc(i.name)}">${IS.x}</button></div>
      <input type="range" min="0" max="${Math.round(i.g0 * 2.5 / 5) * 5 || 50}" step="5" value="${Math.round(i.g)}" data-f="g:${n}" aria-label="${esc(i.name)} grams"></div>`).join('')}</div>
    <div class="field" style="margin-top:14px"><label>Extra oil, butter or ghee in cooking?</label>${chips('fat', FAT.map(f => [f[0], f[1], FAT_SUB[f[0]]]), st.fat, 'grid4')}</div>
    ${st.note ? `<div class="range-note">${IS.spark}<span>${esc(st.note)}</span></div>` : ''}
    <details style="margin-top:12px"><summary class="small muted">Not right? Describe it and re-estimate</summary>
      <textarea data-f="hint" style="margin-top:8px" placeholder="e.g. 2 rotis, chicken karahi, small salad">${esc(st.hint)}</textarea>
      <button class="btn ghost sm" data-act="photoRetry" style="margin-top:8px">Re-estimate</button></details>
    <div style="margin-top:14px">${mealChips(UI.meal)}</div>
    <button class="btn" data-act="photoSave" id="psave"></button>`);
  const refresh = () => {
    const t2 = photoTotals(st);
    $('#ptot').innerHTML = `<div class="num">${fmt(t2.kcal)}<span class="muted" style="font-size:16px"> kcal</span></div><div class="sub">Likely ${fmt(t2.low)}–${fmt(t2.high)} · ${Math.round(t2.protein)} g protein</div>`;
    $('#psave').textContent = `Add ${fmt(t2.kcal)} kcal`;
  };
  refresh();
  UI.sOn = (f, v) => {
    if (f === 'hint') { st.hint = v; return; }
    if (f.startsWith('g:')) { const n = +f.slice(2), i = st.items[n]; i.g = +v; $('#ig' + n).textContent = `${Math.round(i.g)} g`; $('#ik' + n).textContent = fmt(i.k0 * i.g / i.g0); refresh(); }
  };
  UI.sChip = (k, v) => { if (k === 'fat') { st.fat = v; refresh(); } if (k === 'meal') UI.meal = v; };
}

/* ---------- label (AI) and barcode ---------- */
async function labelFlow(big) {
  if (!hasAI()) { openQuick({ note: 'Reading labels needs your free Gemini key (Settings → AI). For now, type the calories from the label.' }); return; }
  let cancelled = false;
  openSheet(`<div class="sheet-title"><h2>Reading label…</h2></div><div class="photo"><img src="${big}" alt="Label"><div class="scan"><div class="spinner"></div>Reading nutrition facts</div></div>`, { onClose: () => { cancelled = true; } });
  try {
    const r = await aiLabel(big);
    if (cancelled) return;
    const kcal = +r.kcal; if (!(kcal >= 0)) throw new Error('Couldn’t find calories on that label.');
    const serving = r.serving_label || '1 serving';
    openPortion({ name: r.name || 'Scanned product', askName: true, src: 'label', k100: +r.kcal_per_100g || null, p100: +r.protein_per_100g || null,
      portions: [{ label: serving, g: +r.serving_grams || null, kcal, protein: +r.protein_g || 0, carbs: r.carbs_g, fat: r.fat_g }],
      saveMy: { src: 'label', serving, servingG: +r.serving_grams || null, kcal, protein_g: +r.protein_g || 0, carbs_g: r.carbs_g ?? null, fat_g: r.fat_g ?? null, k100: +r.kcal_per_100g || null, p100: +r.protein_per_100g || null } });
  } catch (e) {
    if (cancelled) return;
    setSheet(`<div class="sheet-title"><h2>Couldn’t read it</h2></div>${statusNote('warn', esc(e.message))}
      <div class="btnrow" style="margin-top:6px"><button class="btn ghost" data-act="quick">Type it in</button><button class="btn" data-act="label">Try again</button></div>`);
  }
}
const ZXING = 'https://unpkg.com/@zxing/library@0.21.3/umd/index.min.js';
let scanner = null;
const loadScript = src => new Promise((res, rej) => { if (window.ZXing) return res(); const s = document.createElement('script'); s.src = src; s.onload = res; s.onerror = () => rej(new Error('load')); document.head.appendChild(s); });
function openBarcode() {
  openSheet(`<div class="sheet-title"><h2>Scan barcode</h2><span class="pill">${esc(mealName(UI.meal))}</span></div>
    <div class="scanner"><video id="scanVideo" playsinline muted autoplay></video><div class="frame"></div><div class="msg" id="scanMsg">Starting camera…</div></div>
    <div class="row" style="margin-top:14px"><input id="bc" data-f="code" inputmode="numeric" placeholder="Or type the number" aria-label="Barcode number"><button class="btn sm" data-act="barcodeGo">Look up</button></div>`, { onClose: stopScanner });
  startScanner();
}
async function startScanner() {
  const msg = () => $('#scanMsg');
  try {
    await loadScript(ZXING);
    const Z = window.ZXing, hints = new Map();
    hints.set(Z.DecodeHintType.POSSIBLE_FORMATS, [Z.BarcodeFormat.EAN_13, Z.BarcodeFormat.EAN_8, Z.BarcodeFormat.UPC_A, Z.BarcodeFormat.UPC_E, Z.BarcodeFormat.CODE_128]);
    const video = $('#scanVideo'); if (!video) return;
    scanner = new Z.BrowserMultiFormatReader(hints);
    await scanner.decodeFromConstraints({ video: { facingMode: 'environment' } }, video, res => { if (res && scanner) { const code = res.getText(); stopScanner(); lookupBarcode(code); } });
    if (msg()) msg().textContent = 'Point at the barcode';
  } catch (e) { if (msg()) msg().textContent = e && e.name === 'NotAllowedError' ? 'Camera blocked. Allow it in iPhone Settings, or type the number.' : 'Camera unavailable. Type the number below.'; }
}
function stopScanner() { try { scanner?.reset(); } catch (e) { /* ignore */ } scanner = null; }
async function lookupBarcode(code) {
  code = String(code).replace(/\D/g, '');
  if (code.length < 6) { toast('That barcode looks too short.'); return; }
  const mine = S.my_foods.find(f => f.barcode === code);
  if (mine) return openPortion(myFoodItem(mine));
  setSheet(`<div class="sheet-title"><h2>Looking up…</h2></div><div class="empty"><div class="spinner"></div>${esc(code)}</div>`);
  try {
    const j = await (await fetch(`https://world.openfoodfacts.org/api/v2/product/${code}.json?fields=product_name,brands,nutriments,serving_size,serving_quantity`)).json();
    const p = j.product, n = p?.nutriments || {};
    const k100 = n['energy-kcal_100g'] ?? (n['energy_100g'] != null ? n['energy_100g'] / 4.184 : null);
    if (j.status !== 1 || k100 == null) throw new Error('nf');
    const p100 = n.proteins_100g || 0, c100 = n.carbohydrates_100g ?? null, f100 = n.fat_100g ?? null, sg = +p.serving_quantity || null;
    const mk = (label, g) => ({ label, g, kcal: k100 * g / 100, protein: p100 * g / 100, carbs: c100 != null ? c100 * g / 100 : null, fat: f100 != null ? f100 * g / 100 : null });
    const portions = []; if (sg) portions.push(mk(p.serving_size || `${sg} g`, sg)); portions.push(mk('100 g', 100));
    const brand = (p.brands || '').split(',')[0].trim(), name = (p.product_name || 'Product').trim();
    openPortion({ name, sub: brand, src: 'barcode', k100, p100, c100, f100, portions, preferGrams: !sg,
      saveMy: { barcode: code, brand, src: 'barcode', serving: portions[0].label, servingG: portions[0].g, kcal: portions[0].kcal, protein_g: portions[0].protein, carbs_g: portions[0].carbs, fat_g: portions[0].fat, k100, p100, noServing: !sg } });
  } catch (e) {
    setSheet(`<div class="sheet-title"><h2>Not in the database</h2></div>
      <p class="muted">Barcode ${esc(code)} wasn’t found${e.message === 'nf' ? '' : ' (or you’re offline)'}. Snap the nutrition label instead, or type the calories.</p>
      <div class="btnrow" style="margin-top:6px"><button class="btn ghost" data-act="quick">Type it in</button><button class="btn" data-act="label">Snap label</button></div>`);
  }
}

/* ---------- search + portions ---------- */
function myFoodItem(f) {
  return { name: f.name, sub: f.brand, src: f.src || 'food', k100: f.k100 || null, p100: f.p100 || null, myId: f.id, preferGrams: !!f.noServing,
    portions: [{ label: f.serving || '1 serving', g: f.servingG || null, kcal: f.kcal, protein: f.protein_g ?? f.protein ?? 0, carbs: f.carbs_g ?? null, fat: f.fat_g ?? null }] };
}
function foodList(q) {
  const ql = q.trim().toLowerCase();
  const m = s => !ql || s.toLowerCase().includes(ql);
  const mine = S.my_foods.filter(x => m(x.name));
  const built = FOODS.map((f, i) => [f, i]).filter(([f]) => m(f.name) || f.aliases.some(a => ql && a.includes(ql)));
  const row = (act, id, name, dt, kcal, icon) => `<button class="list-row" data-act="${act}" data-id="${id}">${icon ? `<span class="thumb sm">${icon}</span>` : ''}<span class="grow"><div class="nm">${esc(name)}</div><div class="dt">${esc(dt)}</div></span><span class="kc">${fmt(kcal)}</span></button>`;
  return `${mine.length ? `<div class="row between list-h"><h3>My foods</h3><span class="tiny dim">kcal</span></div>${mine.map(x => row('pickMy', x.id, x.name, x.serving || '1 serving', x.kcal, IS.bolt)).join('')}` : ''}
    ${built.length ? `<div class="row between list-h"><h3>Common foods</h3><span class="tiny dim">kcal per portion</span></div>${built.slice(0, ql ? 40 : 200).map(([f, i]) => row('pickBuilt', i, f.name, f.portions[0].label, f.portions[0].kcal)).join('')}` : ''}
    ${ql ? `<button class="list-row" data-act="quickNamed"><span class="thumb sm">${IS.bolt}</span><span class="grow"><div class="nm">Quick add “${esc(q.trim())}”</div><div class="dt">Type the calories yourself</div></span></button>` : ''}`;
}
function openSearch() {
  const draw = q => {
    const rec = q.trim() ? [] : recents(8); UI.rec = rec;
    return `${rec.length ? `<div class="list-h"><h3>Recent</h3></div>${rec.map((e, i) => `<div class="list-row"><span class="grow"><div class="nm">${esc(e.name)}</div><div class="dt">${esc(e.detail || '')}</div></span><span class="kc">${fmt(e.kcal)}</span><button class="add-mini" data-act="relog" data-i="${i}" aria-label="Add ${esc(e.name)} again">${I.plus}</button></div>`).join('')}` : ''}${foodList(q)}`;
  };
  openSheet(`<div class="search-wrap"><div class="sheet-title" style="margin-bottom:10px"><h2>Search</h2><span class="pill">${esc(mealName(UI.meal))}</span></div>
    <input type="search" id="sq" data-f="q" placeholder="Eggs, roti, chicken…" autocomplete="off" aria-label="Search foods"></div><div id="sres">${draw('')}</div>`,
  { tall: true, focus: '#sq', onInput: (f, v) => { if (f === 'q') $('#sres').innerHTML = draw(v); } });
}
function openPortion(food) {
  const p0 = food.portions[0], grams0 = food.preferGrams && food.k100;
  const st = { pi: 0, qty: 1, mode: p0 && !grams0 ? 'portion' : 'grams', grams: grams0 ? 30 : (p0?.g || 100), name: food.name };
  const calcP = () => {
    if (st.mode === 'grams') { const f = st.grams / 100; return { kcal: food.k100 * f, protein: (food.p100 || 0) * f, carbs: food.c100 != null ? food.c100 * f : null, fat: food.f100 != null ? food.f100 * f : null, detail: `${st.grams} g` }; }
    const p = food.portions[st.pi], q = st.qty;
    return { kcal: p.kcal * q, protein: p.protein * q, carbs: p.carbs != null ? p.carbs * q : null, fat: p.fat != null ? p.fat * q : null, detail: q === 1 ? p.label : /^1 /.test(p.label) ? `${fmtQ(q)} × ${p.label.slice(2)}` : `${fmtQ(q)} × ${p.label}` };
  };
  const opts = food.portions.map((p, i) => [i, p.label]); if (food.k100) opts.push(['g', 'Grams']);
  const live = () => { const r = calcP(); return `<div class="num">${fmt(r.kcal)}<span class="muted" style="font-size:16px"> kcal</span></div><div class="sub">${esc(r.detail)}${r.protein ? ` · ${Math.round(r.protein)} g protein` : ''}</div>`; };
  const amount = () => st.mode === 'grams'
    ? `<div class="field" style="margin-top:14px"><label for="pg">Grams</label><input id="pg" data-f="grams" inputmode="decimal" value="${st.grams}"></div>`
    : `<div class="row between" style="margin-top:14px"><span class="lab">Amount</span><div class="stepper"><button data-act="qty" data-d="-0.5" aria-label="Less">−</button><span class="val" id="qv">${st.qty}</span><button data-act="qty" data-d="0.5" aria-label="More">+</button></div></div>`;
  openSheet(`<div class="sheet-title"><div class="grow">${food.askName ? `<input data-f="name" value="${esc(food.name)}" aria-label="Food name" style="font-weight:700;font-size:18px">` : `<h2>${esc(food.name)}</h2>`}${food.sub ? `<div class="small muted" style="margin-top:4px">${esc(food.sub)}</div>` : ''}</div></div>
    ${chips('portion', opts, st.mode === 'grams' ? 'g' : 0)}
    <div id="amt">${amount()}</div>
    ${grams0 ? '<p class="tiny dim" style="margin-top:6px">No serving size on this product. Type how many grams you had (check the pack).</p>' : ''}
    <div class="live" id="plive">${live()}</div>
    <div style="margin-top:14px">${mealChips(UI.meal)}</div>
    <button class="btn" data-act="portionAdd" data-primary>Add to ${esc(mealName(UI.meal))}</button>
    ${food.myId ? `<button class="btn ghost" data-act="deleteMy" data-id="${food.myId}" style="margin-top:10px">Remove from My foods</button>` : ''}`,
  {
    onChip: (k, v) => {
      if (k === 'meal') { $('[data-act=portionAdd]').textContent = `Add to ${mealName(v)}`; return; }
      if (k === 'portion') { if (v === 'g') st.mode = 'grams'; else { st.mode = 'portion'; st.pi = +v; st.qty = 1; } $('#amt').innerHTML = amount(); $('#plive').innerHTML = live(); }
    },
    onInput: (f, v) => { if (f === 'grams') { st.grams = Math.max(0, num(v) || 0); $('#plive').innerHTML = live(); } if (f === 'name') st.name = v; },
    focus: grams0 ? '#pg' : null,
  });
  UI.portion = { st, food, calcP, live };
}
function saveMyFood(f) {
  const ex = S.my_foods.find(m => (f.barcode && m.barcode === f.barcode) || m.name.toLowerCase() === f.name.toLowerCase());
  if (ex) Object.assign(ex, f); else S.my_foods.unshift({ id: uid(), ...f });
}

/* ---------- quick calories ---------- */
function openQuick(pre = {}) {
  openSheet(`<div class="sheet-title"><h2>Quick add</h2></div>
    ${pre.photo ? `<div class="photo" style="aspect-ratio:16/9;margin-bottom:8px"><img data-photo="${pre.photo}" alt="Your meal"></div>` : ''}
    ${pre.note ? `<div class="note" style="margin-bottom:6px">${pre.note}</div>` : ''}
    <div class="bignum"><input id="qk" data-f="kcal" inputmode="numeric" placeholder="0" aria-label="Calories" enterkeyhint="done"><span class="u">kcal</span></div>
    <div class="grid2" style="margin-top:8px">${field('qn', 'What was it?', pre.name || '', 'data-f="name" placeholder="Optional"')}${field('qp', 'Protein (g)', '', 'data-f="protein_g" inputmode="decimal" placeholder="Optional"')}</div>
    <div style="margin-top:14px">${mealChips(UI.meal)}</div>
    <label class="row small muted" style="margin-top:14px;gap:8px"><input type="checkbox" id="qsave" class="cb"> Save to My foods for next time</label>
    <button class="btn" data-act="quickSave" data-primary>Add</button>`,
  { form: { name: pre.name || '', photo: pre.photo || null }, focus: '#qk' });
}

/* ---------- edit a food entry ---------- */
function openEditFood(id) {
  const e = S.food_entries.find(f => f.id === id); if (!e) return;
  UI.meal = e.meal;
  openSheet(`<div class="sheet-title"><h2>Edit</h2><span class="pill">${esc(dateLabel(dayOf(e.ts)))} · ${esc(timeLabel(e.ts))}</span></div>
    ${e.photo ? `<div class="photo" style="aspect-ratio:16/9;margin-bottom:12px"><img data-photo="${e.photo}" alt=""></div>` : ''}
    ${e.items?.length ? `<p class="small muted" style="margin-bottom:12px">${e.items.map(i => `${esc(i.name)} ${Math.round(i.g)} g`).join(' · ')}</p>` : ''}
    ${field('en', 'Name', e.name, 'data-f="name"')}
    <div class="grid2">${field('ek', 'Calories', Math.round(e.kcal), 'data-f="kcal" inputmode="numeric"')}${field('ep', 'Protein (g)', e.protein_g || '', 'data-f="protein_g" inputmode="decimal"')}</div>
    <div class="grid2">${field('ec', 'Carbs (g)', e.carbs_g ?? '', 'data-f="carbs_g" inputmode="decimal"')}${field('ef', 'Fat (g)', e.fat_g ?? '', 'data-f="fat_g" inputmode="decimal"')}</div>
    <div style="margin-top:14px">${mealChips(e.meal)}</div>
    <button class="btn" data-act="editSave" data-primary>Save</button>
    <div class="btnrow" style="margin-top:10px"><button class="btn ghost" data-act="relogEntry" style="margin-top:0">${dayOf(e.ts) === todayKey() ? 'Log again' : 'Log again today'}</button><button class="btn danger" data-act="editDelete" style="margin-top:0">Delete</button></div>`,
  { form: { id, name: e.name, kcal: String(e.kcal), protein_g: String(e.protein_g || ''), carbs_g: e.carbs_g ?? '', fat_g: e.fat_g ?? '', meal: e.meal } });
}

/* ---------- workouts (MET estimate, machine number x 0.8, lifting sets) ---------- */
function lastLift(ex, exceptId) {
  const w = [...S.workouts].filter(x => x.type === 'lifting' && x.id !== exceptId && (x.sets || []).some(s => s.exercise === ex)).sort((a, b) => a.ts < b.ts ? 1 : -1)[0];
  if (!w) return null;
  const sets = w.sets.filter(s => s.exercise === ex), top = Math.max(...sets.map(s => +s.weight_kg || 0)), reps = sets.map(s => +s.reps || 0);
  const tip = reps.every(r => r >= 12) ? `try ${fmtW(top + 2.5, 1)} ${wu()}` : `try +1 rep per set`;
  return { text: `Last: ${sets.length} × ${reps[0] || '?'}${top ? ` @ ${fmtW(top, 1)} ${wu()}` : ''}, ${tip}`, sets };
}
function workoutKcal(st) {
  const wkg = latestWeight(), act = ACTIVITIES.find(a => a.id === st.activity) || ACTIVITIES[1];
  const met = st.type === 'lifting' ? (st.intensity === 'vigorous' ? 6.0 : 3.5) : act.met;
  const est = met * wkg * (+st.duration_min || 0) / 60;
  const entered = num(st.kcal_entered);
  return { met, wkg, est, entered: entered > 0 ? entered : null, used: entered > 0 ? entered : est }; // what you enter is what counts
}
function openWorkout(edit) {
  const st = edit ? { ...edit, sets: (edit.sets || []).map(s => ({ ...s })), kcal_entered: edit.kcal_entered ?? '' } : { type: 'cardio', activity: 'walk_brisk', duration_min: 60, intensity: 'moderate', kcal_entered: '', notes: '', sets: [] };
  UI.wo = st;
  const draw = () => {
    const k = workoutKcal(st), cardio = st.type === 'cardio';
    const groups = [...new Set(st.sets.map(s => s.exercise))];
    return `<div class="sheet-title"><h2>${edit ? 'Edit workout' : 'Workout'}</h2><span class="pill">${esc(dateLabel(edit ? dayOf(edit.ts) : UI.day))}</span></div>
      ${chips('wtype', [['cardio', 'Cardio'], ['lifting', 'Lifting']], st.type)}
      ${cardio ? `<div style="margin-top:12px">${chips('activity', ACTIVITIES.filter(a => a.kind === 'cardio' && (!a.extra || a.id === st.activity)).map(a => [a.id, a.short]), st.activity)}</div>` : ''}
      <div class="row" style="justify-content:center;gap:10px;margin-top:6px"><div class="bignum"><input id="wd" data-f="duration_min" inputmode="numeric" value="${st.duration_min || ''}" placeholder="0" aria-label="Minutes"><span class="u">min</span></div></div>
      <div style="display:flex;justify-content:center">${chips('dur', [[20, '20'], [30, '30'], [45, '45'], [60, '60']], st.duration_min, 'center')}</div>
      <div class="field" style="margin-top:12px"><label>Intensity</label>${cardio ? chips('intensity', [['easy', 'Easy'], ['moderate', 'Moderate'], ['hard', 'Hard']], st.intensity) : chips('intensity', [['moderate', 'Moderate'], ['vigorous', 'Vigorous']], st.intensity === 'vigorous' ? 'vigorous' : 'moderate')}</div>
      ${cardio ? field('wk', 'Calories burned <span class="dim">(from your watch or machine, optional)</span>', st.kcal_entered, 'data-f="kcal_entered" inputmode="numeric" placeholder="Leave empty to estimate"') : ''}
      <div class="note" id="west" style="margin-top:12px"></div>
      ${!cardio ? `<div id="sets" style="margin-top:14px">${groups.map(ex => { const last = lastLift(ex, edit?.id); return `<div class="set-block"><div class="row between"><b>${esc(ex)}</b><button class="btn sm ghost" data-act="setAdd" data-ex="${esc(ex)}">${IS.plus} Set</button></div>
          ${last ? `<div class="tiny dim" style="margin:2px 0 6px">${esc(last.text)}</div>` : ''}
          ${st.sets.map((s, i) => s.exercise !== ex ? '' : `<div class="set-row"><span class="tiny dim">Set</span><input data-f="sr:${i}" inputmode="numeric" value="${s.reps ?? ''}" placeholder="reps" aria-label="Reps"><span class="tiny dim">×</span><input data-f="sw:${i}" inputmode="decimal" value="${s.weight_kg != null && s.weight_kg !== '' ? fmtW(s.weight_kg, 1).replace(/\.0$/, '') : ''}" placeholder="${wu()}" aria-label="Weight"><button class="rm" data-act="setRm" data-i="${i}" aria-label="Remove set">${IS.x}</button></div>`).join('')}</div>`; }).join('')}
        <div class="field" style="margin-top:10px"><label>Add exercise</label>${chips('addEx', LIFTS.filter(l => !groups.includes(l)).map(l => [l, l]), '', 'wrap-sm')}</div></div>` : ''}
      ${field('wn', 'Notes <span class="dim">(optional)</span>', st.notes || '', 'data-f="notes"')}
      <button class="btn" data-act="woSave" data-primary>${edit ? 'Save' : 'Add workout'}</button>
      ${edit ? `<button class="btn danger" data-act="woDelete" style="margin-top:10px">Delete</button>` : ''}`;
  };
  const est = () => {
    const k = workoutKcal(st), el = $('#west'); if (!el) return;
    el.innerHTML = k.entered
      ? `Counting <b>${fmt(k.entered)}</b> kcal, exactly as you entered it.`
      : `≈ <b>${fmt(k.est)} kcal</b> (MET ${k.met} × ${fmtW(k.wkg, 1)} ${wu()} × ${fmt1((+st.duration_min || 0) / 60)} h). ${st.type === 'cardio' ? `Counts toward your ${T().cardio_min_per_day} min.` : ''}`;
  };
  const redraw = () => { openSheet(draw(), opts); est(); };
  const opts = {
    onInput: (f, v) => {
      if (f === 'duration_min') st.duration_min = num(v) || 0;
      else if (f === 'kcal_entered') st.kcal_entered = v;
      else if (f === 'notes') st.notes = v;
      else if (f.startsWith('sr:')) st.sets[+f.slice(3)].reps = num(v) || null;
      else if (f.startsWith('sw:')) { const x = num(v); st.sets[+f.slice(3)].weight_kg = isNaN(x) ? null : fromDisp(x); }
      est();
    },
    onChip: (k, v) => {
      if (k === 'wtype') { st.type = v; if (v === 'lifting') { if (!edit) st.duration_min = 45; st.intensity = 'moderate'; st.activity = 'lift'; } else { st.activity = 'walk_brisk'; } redraw(); return; }
      if (k === 'activity') st.activity = v;
      if (k === 'intensity') st.intensity = v;
      if (k === 'dur') { st.duration_min = v; const i = $('#wd'); i.value = v; sizeBig(i); }
      if (k === 'addEx') { const last = lastLift(v, edit?.id); const base = last?.sets || [1, 2, 3].map(() => ({ reps: 10, weight_kg: null })); base.forEach(s => st.sets.push({ exercise: v, reps: s.reps, weight_kg: s.weight_kg })); redraw(); return; }
      est();
    },
  };
  openSheet(draw(), { ...opts, focus: edit ? null : null }); est();
  UI.woRedraw = redraw;
}

/* ---------- weigh-ins: manual + screenshot import ---------- */
function openWeighIn(edit, pre) {
  const v = edit ? { ...edit } : pre ? { ...pre } : { weight_kg: latestWeight() };
  const ts = v.ts ? isoToLocal(v.ts) : nowLocal();
  const comparable = v.comparable ?? isMorning(new Date(ts).toISOString());
  const more = SCALE_METRICS.filter(([k]) => k !== 'weight_kg' && k !== 'body_fat_pct');
  const shown = !!pre || (edit && more.some(([k]) => edit[k] != null));
  openSheet(`<div class="sheet-title"><h2>${edit ? 'Edit weigh-in' : pre ? 'Check the numbers' : 'Weigh in'}</h2></div>
    ${!edit && !pre ? `<button class="btn ghost" data-act="scaleShot" style="margin:0 0 12px">${IS.image} Read a scale screenshot (all 13 numbers)</button>` : ''}
    ${pre ? statusNote('', 'Read from your screenshot. Fix anything that looks off, then save.') : ''}
    <div class="row" style="justify-content:center;gap:14px;margin-top:4px">
      <div class="stepper"><button data-act="wStep" data-d="-1" aria-label="Down 0.1">−</button></div>
      <div class="bignum" style="padding:0"><input id="wv" data-f="weight" inputmode="decimal" value="${v.weight_kg ? fmtW(v.weight_kg) : ''}" aria-label="Weight"><span class="u">${wu()}</span></div>
      <div class="stepper"><button data-act="wStep" data-d="1" aria-label="Up 0.1">+</button></div>
    </div>
    <div class="grid2" style="margin-top:12px">${field('wbf', 'Body fat %', v.body_fat_pct ?? '', 'data-f="body_fat_pct" inputmode="decimal" placeholder="Optional"')}
      <div class="field"><label for="wts">When</label><input id="wts" type="datetime-local" data-f="ts" value="${ts}"></div></div>
    <details ${shown ? 'open' : ''} style="margin-top:12px"><summary class="small muted">More scale numbers</summary>
      <div class="grid2" style="margin-top:10px">${more.map(([k, l, u]) => field('m-' + k, `${l}${u ? ` (${u})` : ''}`, v[k] ?? '', `data-f="${k}" inputmode="decimal"`)).join('')}</div></details>
    <label class="row small" style="margin-top:14px;gap:8px"><input type="checkbox" id="wcomp" class="cb" ${comparable ? 'checked' : ''}> Morning reading (after the bathroom, before food or water)</label>
    <p class="tiny dim" style="margin-top:4px">Other times get flagged “not comparable” and are left out of your trend.</p>
    <button class="btn" data-act="weighSave" data-primary>Save</button>
    ${edit ? `<button class="btn danger" data-act="weighDelete" style="margin-top:10px">Delete</button>` : ''}`,
  { form: { ...v, ts, id: edit?.id, source: edit?.source || (pre ? 'screenshot' : 'manual') }, focus: edit || pre ? null : '#wv',
    onInput: (f, val) => { if (f === 'ts') { const c = $('#wcomp'); if (c) c.checked = isMorning(new Date(val).toISOString()); } } });
}
async function scaleShotFlow(big) {
  if (!hasAI()) { openWeighIn(); toast('Screenshot reading needs your free Gemini key (Settings → AI)'); return; }
  let cancelled = false;
  openSheet(`<div class="sheet-title"><h2>Reading your scale…</h2></div><div class="photo" style="aspect-ratio:3/4;max-height:52dvh"><img src="${big}" alt="Scale screenshot" style="object-fit:contain"><div class="scan"><div class="spinner"></div>Reading all 13 numbers</div></div>`, { onClose: () => { cancelled = true; } });
  try {
    const r = await aiScaleShot(big);
    if (cancelled) return;
    if (!(+r.weight_kg > 0)) throw new Error('Couldn’t find a weight on that screenshot.');
    const pre = {}; for (const [k] of SCALE_METRICS) if (r[k] != null && r[k] !== '') pre[k] = +r[k];
    if (r.datetime && !isNaN(new Date(r.datetime))) pre.ts = new Date(r.datetime).toISOString();
    openWeighIn(null, pre);
  } catch (e) {
    if (cancelled) return;
    setSheet(`<div class="sheet-title"><h2>Couldn’t read it</h2></div>${statusNote('warn', esc(e.message))}<button class="btn" data-act="weighIn">Enter manually</button>`);
  }
}

/* ---------- measurements + progress photos ---------- */
function openMeasure(edit) {
  const v = edit ? { ...edit } : { ts: new Date().toISOString(), photo_ids: [] };
  const last = latestMeasure('waist_cm');
  openSheet(`<div class="sheet-title"><h2>${edit ? 'Edit measurements' : 'Waist & body'}</h2><span class="pill">${esc(dateLabel(dayOf(v.ts)))}</span></div>
    <p class="small muted" style="text-align:center">Waist at the belly button, morning, relaxed (don’t suck in).</p>
    <div class="bignum"><input id="mw" data-f="waist_cm" inputmode="decimal" value="${v.waist_cm ?? ''}" placeholder="${last ? fmt1(last.waist_cm) : '0'}" aria-label="Waist in cm"><span class="u">cm waist</span></div>
    <p class="small muted" style="text-align:center" id="whtr"></p>
    <details ${MEASURES.slice(1).some(([k]) => v[k] != null) ? 'open' : ''} style="margin-top:10px"><summary class="small muted">Other measurements (optional)</summary>
      <div class="grid2" style="margin-top:10px">${MEASURES.slice(1).map(([k, l]) => field('ms-' + k, `${l} (cm)`, v[k] ?? '', `data-f="${k}" inputmode="decimal"`)).join('')}</div></details>
    <div class="field" style="margin-top:14px"><label>Progress photos <span class="dim">(private, stay on this phone)</span></label>
      <div class="row" id="mphotos" style="gap:8px;flex-wrap:wrap">${(v.photo_ids || []).map(p => `<span class="thumb lg"><img data-photo="${p}" alt="Progress photo"></span>`).join('')}
      <button class="btn sm ghost" data-act="progressPhoto" data-v="front">${IS.camera} Front</button><button class="btn sm ghost" data-act="progressPhoto" data-v="side">${IS.camera} Side</button></div></div>
    <button class="btn" data-act="measureSave" data-primary>Save</button>
    ${edit ? `<button class="btn danger" data-act="measureDelete" style="margin-top:10px">Delete</button>` : ''}`,
  { form: { ...v }, focus: edit ? null : '#mw', onInput: (f, val) => { if (f === 'waist_cm') updWhtr(val); } });
  updWhtr(v.waist_cm);
}
function updWhtr(val) {
  const el = $('#whtr'), w = num(val); if (!el) return;
  el.innerHTML = w > 0 ? `Waist-to-height <b>${(w / S.user.height_cm).toFixed(3)}</b> · target under 0.5 (${fmt1(S.user.height_cm * 0.5)} cm)` : '';
}

/* ---------- daily habits ---------- */
function openHabits() {
  const k = UI.day, h = habitOn(k) || {};
  openSheet(`<div class="sheet-title"><h2>How was the day?</h2><span class="pill">${esc(k === todayKey() ? 'Today' : dateLabel(k))}</span></div>
    <div class="grid2">${field('hs', 'Steps', h.steps ?? '', 'data-f="steps" inputmode="numeric" placeholder="From the Health app"')}${field('hl', 'Sleep (hours)', h.sleep_hours ?? '', 'data-f="sleep_hours" inputmode="decimal" placeholder="e.g. 7"')}</div>
    <div class="field" style="margin-top:14px"><label>Hunger</label>${chips('hunger_1to5', [[1, '1'], [2, '2'], [3, '3'], [4, '4'], [5, '5']], h.hunger_1to5 ?? '', 'grid5')}<div class="row between tiny dim"><span>Not hungry</span><span>Starving</span></div></div>
    <div class="field" style="margin-top:12px"><label>Energy</label>${chips('energy_1to5', [[1, '1'], [2, '2'], [3, '3'], [4, '4'], [5, '5']], h.energy_1to5 ?? '', 'grid5')}<div class="row between tiny dim"><span>Drained</span><span>Great</span></div></div>
    <div class="field" style="margin-top:12px"><label for="hn">Notes</label><textarea id="hn" data-f="notes" rows="2" placeholder="Optional">${esc(h.notes || '')}</textarea></div>
    <button class="btn" data-act="habitsSave" data-primary>Save</button>`,
  { form: { steps: h.steps ?? '', sleep_hours: h.sleep_hours ?? '', hunger_1to5: h.hunger_1to5 ?? null, energy_1to5: h.energy_1to5 ?? null, notes: h.notes || '' } });
}

/* ---------- medication status (info only, as the user logs it) ---------- */
function openMeds() {
  const m = S.meds || { status: '', review_date: '', show_on_today: true };
  openSheet(`<div class="sheet-title"><h2>Medication status</h2></div>
    ${statusNote('', 'Just a note for yourself, shown as you write it. The app never gives medication advice. Questions about doses go to your psychiatrist or pharmacist.')}
    <div class="field" style="margin-top:12px"><label for="mst">Current status</label><textarea id="mst" data-f="status" rows="4" placeholder="e.g. Tapering X, quarter tablet since Nov 28">${esc(m.status || '')}</textarea></div>
    <div class="field" style="margin-top:12px"><label for="mrd">Doctor review date</label><input id="mrd" type="date" data-f="review_date" value="${m.review_date || ''}"></div>
    <label class="row small" style="margin-top:14px;gap:8px"><input type="checkbox" id="mshow" class="cb" ${m.show_on_today !== false ? 'checked' : ''}> Show on the Today screen</label>
    <button class="btn" data-act="medsSave" data-primary>Save</button>`, { form: { ...m } });
}
