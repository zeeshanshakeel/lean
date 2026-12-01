'use strict';
/* Routing, actions, events, scale-sync links, chat (incl. goal changes), CSV export, startup. */

const SUB = { goals: 1, log: 1, body: 1, settings: 1, report: 1 };
function render() {
  const app = $('#app'), nav = $('#nav');
  if (!S.user) { nav.hidden = true; app.innerHTML = viewSetup(); return; }
  nav.hidden = false;
  autoWeekly();
  const navTab = SUB[UI.tab] ? 'more' : UI.tab;
  const labels = { today: 'Today', trends: 'Trends', coach: 'Coach', more: 'More' };
  $$('.nav-btn', nav).forEach(b => { b.textContent = labels[b.dataset.tab]; b.classList.toggle('on', b.dataset.tab === navTab); b.setAttribute('aria-current', b.dataset.tab === navTab ? 'page' : 'false'); });
  $('.nav-add', nav).innerHTML = I.plus;
  const v = { today: viewToday, trends: viewTrends, coach: viewCoach, more: viewMore, goals: viewGoals, log: viewLog, body: viewBody, settings: viewSettings, report: viewReport }[UI.tab] || viewToday;
  app.innerHTML = v();
  app.classList.toggle('coach-pad', UI.tab === 'coach');
  hydratePhotos(app);
  if (UI.tab === 'coach') requestAnimationFrame(() => window.scrollTo(0, document.body.scrollHeight));
}
/* Sunday: once there's a weigh-in today and a waist this week, write the weekly review automatically (and post it in the chat). */
function autoWeekly() {
  const tk = todayKey();
  if (weekday(tk) !== 0 || S.coach_notes.some(n => n.type === 'weekly' && n.date === tk)) return;
  if (!weighIns().some(w => dayOf(w.ts) === tk) || !S.measurements.some(m => m.waist_cm != null && daysBetween(dayOf(m.ts), tk) < 7)) return;
  const text = weeklyReview(tk);
  S.coach_notes.push({ id: uid(), ts: new Date().toISOString(), type: 'weekly', date: tk, text });
  S.chat.push({ role: 'model', text, ts: new Date().toISOString() }); save();
}

/* ---------- chat ---------- */
const SET_RE = /`{0,3}\s*<<\s*SET\s*(\{[\s\S]*?\})\s*>>\s*`{0,3}/i;
function msgHtml(m) {
  if (m.kind === 'change') {
    const live = S.goal_log.some(x => x.id === m.id);
    return `<div class="msg change"><div class="cap">${live ? 'Updated' : 'Undone'}</div>${m.text.split('\n').map(l => `<div class="chg">${esc(l)}</div>`).join('')}${live ? `<button class="undo" data-act="undoChange" data-id="${esc(m.id)}">Undo</button>` : ''}</div>`;
  }
  return `<div class="msg ${m.role}">${esc(m.text)}</div>`;
}
function drawChat(typing) {
  const ch = $('#chat'); if (!ch) return;
  ch.innerHTML = (S.chat.length ? S.chat.slice(-40).map(msgHtml).join('') : chatIntro()) + (typing ? '<div class="msg model typing"><i></i><i></i><i></i></div>' : '');
  window.scrollTo(0, document.body.scrollHeight);
}
function pushChange(res) {
  if (!res) return;
  if (res.applied?.length) S.chat.push({ role: 'model', kind: 'change', id: res.id, text: describeChanges(res.applied).join('\n'), ts: new Date().toISOString() });
  if (res.errors?.length) S.chat.push({ role: 'model', text: noDash(res.errors.join(' ')), ts: new Date().toISOString() });
}
async function sendChat(text) {
  text = text.trim(); if (!text || UI.chatBusy) return;
  const low = text.toLowerCase(); let modeMsg = null;
  if (/\bbot mode\b/.test(low)) { S.settings.mode = 'bot'; modeMsg = 'Bot mode on. Blunt answers only.'; }
  else if (/\bnormal mode\b/.test(low)) { S.settings.mode = 'normal'; modeMsg = 'Normal mode, bhai. Back to the fun version.'; }
  S.chat.push({ role: 'user', text, ts: new Date().toISOString() }); save();
  const pill = $('[data-act=toggleMode]'); if (pill) pill.textContent = isBot() ? 'Bot mode' : 'Normal';
  UI.chatBusy = true; drawChat(true);
  const local = parseGoalCommand(text);
  let reply = '', res = null;
  if (hasAI()) {
    try {
      const hist = [];
      for (const m of S.chat.slice(-16)) { const role = m.role === 'user' ? 'user' : 'model', txt = m.kind === 'change' ? `(App applied: ${m.text.replace(/\n/g, '; ')})` : m.text; if (hist.length && hist[hist.length - 1].role === role) hist[hist.length - 1].parts[0].text += '\n' + txt; else hist.push({ role, parts: [{ text: txt }] }); }
      while (hist.length && hist[0].role !== 'user') hist.shift();
      reply = String(await gemini({ system: coachSystem(), history: hist, json: false, temperature: 0.6 }));
      const m = reply.match(SET_RE);
      if (m) {
        reply = reply.replace(SET_RE, '').replace(/<<\s*SET[\s\S]*$/i, '').trim();
        let obj = null; try { obj = JSON.parse(m[1]); } catch (e) { /* ignore a malformed line */ }
        if (obj) res = applyGoalChanges(obj, 'chat');
      } else if (local) { res = applyGoalChanges(local, 'chat'); res.errors = []; } // AI forgot the SET line; the AI already explained any refusal
    } catch (e) {
      reply = `Couldn’t reach the AI (${e.message}).`;
      if (local) res = applyGoalChanges(local, 'chat'); else reply += `\n\n${localReply(text)}`;
    }
  } else if (local) { res = applyGoalChanges(local, 'chat'); reply = res.applied.length ? (isBot() ? 'Done.' : pickStable(['Done, bhai.', 'Sorted.', 'Updated. Your plan, your rules.'], text)) : ''; }
  else reply = modeMsg || localReply(text);
  if (reply) S.chat.push({ role: 'model', text: noDash(plainText(reply)), ts: new Date().toISOString() });
  pushChange(res);
  if (S.chat.length > 120) S.chat = S.chat.slice(-120);
  UI.chatBusy = false; save(); drawChat(false);
  const gb = $('#goalbar'); if (gb && res?.applied?.length) gb.outerHTML = goalBar();
}
function postCoach(text) { S.chat.push({ role: 'model', text, ts: new Date().toISOString() }); save(); drawChat(false); }

/* ---------- photos ---------- */
async function handlePhoto(file) {
  const mode = UI.camMode; UI.camMode = null;
  let imgs; try { imgs = await fileToImages(file); } catch (e) { toast('Couldn’t read that photo.'); return; }
  if (mode === 'meal') return startMealPhoto(imgs.big, imgs.thumb);
  if (mode === 'label') return labelFlow(imgs.big);
  if (mode === 'scale') return scaleShotFlow(imgs.big);
  if (mode && mode.startsWith('progress')) {
    const id = 'pp_' + uid(); await idb.put(id, imgs.big); photoCache.set(id, imgs.big);
    (UI.sf.photo_ids ||= []).push(id);
    const box = $('#mphotos'); if (box) box.insertAdjacentHTML('afterbegin', `<span class="thumb lg"><img src="${imgs.big}" alt="Progress photo"></span>`);
    toast(`${mode.endsWith('side') ? 'Side' : 'Front'} photo added. Save to keep it.`);
  }
}

/* ---------- scale sync link: #import?weight=..&bodyfat=..&lbm=..&bmi=..&ts=.. ---------- */
function checkImport() {
  const h = location.hash; let q = null;
  if (h.startsWith('#import')) q = new URLSearchParams(h.slice(h.indexOf('?') + 1));
  else if (/[?&]weight=/.test(location.search)) q = new URLSearchParams(location.search);
  if (!q) return;
  history.replaceState(null, '', location.pathname);
  if (!S.user) { toast('Set up the app first, then sync again.'); return; }
  const raw = q.get('weight') || '', lb = /lb/i.test(raw) || q.get('unit') === 'lb';
  let w = num(raw); if (lb) w /= 2.20462;
  if (!(w > 20 && w < 350)) { toast('The scale link had no usable weight.'); return; }
  let bf = num(q.get('bodyfat')); if (bf > 0 && bf < 1) bf *= 100;
  let lbm = num(q.get('lbm')); if (/lb/i.test(q.get('lbm') || '')) lbm /= 2.20462;
  const tsRaw = q.get('ts'), t = tsRaw ? new Date(tsRaw.replace(' ', 'T')) : new Date();
  const ts = isNaN(t) ? new Date().toISOString() : t.toISOString();
  const rec = { ts, source: 'apple_health', weight_kg: +w.toFixed(2) };
  if (bf > 0) rec.body_fat_pct = +bf.toFixed(1); if (lbm > 0) rec.fat_free_kg = +lbm.toFixed(2); const bmi = num(q.get('bmi')); if (bmi > 0) rec.bmi = +bmi.toFixed(1);
  const { rec: r, duplicate } = addWeighIn(rec); save(); render();
  toast(duplicate ? 'Already had this weigh-in, updated it' : `Scale synced: ${fmtW(r.weight_kg)} ${wu()}${r.comparable === false ? ' (not a morning reading)' : ''}`);
}

/* ---------- CSV of every day (for analysis in Numbers / Sheets) ---------- */
async function exportCSV() {
  const keys = [...new Set([...S.food_entries.map(e => dayOf(e.ts)), ...S.workouts.map(w => dayOf(w.ts)), ...S.weigh_ins.map(w => dayOf(w.ts)), ...S.daily_habits.map(h => h.date), ...S.measurements.map(m => dayOf(m.ts))])].sort();
  if (!keys.length) { toast('Nothing logged yet'); return; }
  const trend = Object.fromEntries(calc().ts.map(e => [e.k, e.t])), wByDay = weighByDay();
  const cell = v => { const s = v == null ? '' : String(v); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  const rows = [['date', 'kcal_in', 'protein_g', 'carbs_g', 'fat_g', 'kcal_burned', 'net_kcal', 'cardio_min', 'lifted', 'steps', 'sleep_h', 'hunger_1to5', 'energy_1to5', 'weight_kg', 'trend_kg', 'body_fat_pct', 'muscle_mass_kg', 'waist_cm', 'foods']];
  for (let k = keys[0]; k <= keys[keys.length - 1]; k = addDays(k, 1)) {
    const d = dayStats(k), w = wByDay[k], m = S.measurements.find(x => dayOf(x.ts) === k && x.waist_cm != null);
    rows.push([k, d.logged ? Math.round(d.eaten) : '', d.logged ? Math.round(d.protein) : '', d.logged ? Math.round(d.carbs) : '', d.logged ? Math.round(d.fat) : '', Math.round(d.exUsed) || '', d.logged ? Math.round(d.eaten - d.exUsed) : '',
      d.cardioMin || '', d.lifting ? 'yes' : '', d.steps ?? '', d.sleep ?? '', d.hunger ?? '', d.energy ?? '', w?.weight_kg ?? '', trend[k] != null ? trend[k].toFixed(2) : '', w?.body_fat_pct ?? '', w?.muscle_mass_kg ?? '', m?.waist_cm ?? '',
      foodOn(k).map(f => `${f.name} ${f.kcal}`).join('; ')]);
  }
  const csv = rows.map(r => r.map(cell).join(',')).join('\n'), name = `lean-data-${todayKey()}.csv`;
  const blob = new Blob([csv], { type: 'text/csv' }), file = new File([blob], name, { type: 'text/csv' });
  if (navigator.canShare?.({ files: [file] })) { try { await navigator.share({ files: [file], title: 'Lean data' }); return; } catch (e) { if (e.name === 'AbortError') return; } }
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

/* ---------- actions ---------- */
const A = {
  tab: el => { UI.tab = el.dataset.tab; UI.pf = {}; if (UI.tab === 'today') UI.day = UI.day || todayKey(); closeSheet(); render(); if (UI.tab !== 'coach') window.scrollTo(0, 0); },
  openChat: () => { UI.tab = 'coach'; UI.pf = {}; closeSheet(); render(); const i = $('#chatIn'); if (i) i.focus(); },
  dayPrev: () => { UI.day = addDays(UI.day, -1); render(); },
  dayNext: () => { if (UI.day < todayKey()) { UI.day = addDays(UI.day, 1); render(); } },
  gotoDay: el => { UI.day = el.dataset.k; UI.tab = 'today'; render(); window.scrollTo(0, 0); },
  openAdd: el => openAdd(el.dataset.meal),
  closeSheet,
  undo: () => { const u = UI.undo; UI.undo = null; $('#toast').classList.remove('show'); if (u) { u(); save(); render(); } },
  chip: el => {
    const g = el.closest('.chips'), inSheet = !!el.closest('#sheet'), raw = el.dataset.v, k = el.dataset.k;
    const v = raw !== '' && !isNaN(+raw) ? +raw : raw;
    if (k === 'addEx' || k === 'dur') { /* action chips, no toggled state */ } else $$('.chip', g).forEach(c => { c.classList.toggle('on', c === el); c.setAttribute('aria-pressed', c === el); });
    if (k === 'meal') UI.meal = v;
    if (!inSheet && k === 'mode') { S.settings.mode = v; save(); toast(v === 'bot' ? 'Bot mode on' : 'Normal mode'); return; }
    (inSheet ? UI.sf : UI.pf)[k] = v;
    (inSheet ? UI.sChip : UI.pChip)?.(k, v, el);
  },
  chartMode: el => { UI.chart = el.dataset.m; $$('[data-act=chartMode]').forEach(b => b.classList.toggle('on', b === el)); $('#wchart').innerHTML = weightChart({ future: UI.chart === 'future' }); },
  range: el => { UI.range = +el.dataset.n; render(); },
  logMore: () => { UI.logN = (UI.logN || 14) + 14; render(); },
  exportCSV: () => exportCSV(),

  /* food */
  textLog: () => openTextLog(),
  textParse: () => {
    const text = (UI.sf.text || $('#tl')?.value || '').trim(); if (!text) { $('#tl')?.focus(); return; }
    UI.tl = { items: parseFoodText(text), ai: false, text };
    if (UI.tl.items.some(i => !i.matched || i.unsure) && hasAI()) return A.textAI();
    renderTextResults();
  },
  textAI: async () => {
    const text = (UI.sf.text || UI.tl?.text || '').trim(); if (!text) return;
    $('#tlres').innerHTML = '<div class="empty"><div class="spinner"></div>Estimating…</div>';
    try {
      const items = await aiFoodText(text);
      UI.tl = { text, ai: true, items: items.map(i => ({ matched: true, name: i.name, label: i.amount, kcal: +i.kcal || 0, protein_g: +i.protein_g || 0, carbs_g: i.carbs_g ?? null, fat_g: i.fat_g ?? null })) };
    } catch (e) { toast(e.message); if (!UI.tl.items.length) UI.tl.items = parseFoodText(text); }
    renderTextResults();
  },
  tlRm: el => { UI.tl.items.splice(+el.dataset.n, 1); renderTextResults(); },
  textSave: () => {
    const items = UI.tl.items.filter(i => +i.kcal > 0); if (!items.length) return;
    addFoods(items.map(i => ({ name: i.matched ? i.name : i.raw.replace(/^\w/, c => c.toUpperCase()), kcal: +i.kcal, protein_g: i.protein_g || 0, carbs_g: i.carbs_g ?? null, fat_g: i.fat_g ?? null, detail: i.label || '', source: 'other', estimated: true })));
  },
  snap: () => pickPhoto('meal'),
  label: () => pickPhoto('label'),
  shot: () => pickPhoto('label', true),
  search: () => openSearch(),
  barcode: () => openBarcode(),
  barcodeGo: () => { stopScanner(); lookupBarcode(UI.sf.code || $('#bc')?.value || ''); },
  quick: () => openQuick(),
  quickNamed: () => openQuick({ name: (UI.sf.q || UI.pf.fq || '').trim() }),
  quickSave: () => {
    const f = UI.sf, kcal = num($('#qk').value);
    if (!(kcal > 0)) { $('#qk').focus(); toast('Type the calories first'); return; }
    const name = (f.name || '').trim() || `${mealName(UI.meal)}${f.photo ? ' (photo)' : ''}`;
    if ($('#qsave')?.checked && (f.name || '').trim()) saveMyFood({ name, kcal, protein_g: num(f.protein_g) || 0, serving: '1 serving', src: 'quick' });
    addFoods([{ name, kcal, protein_g: num(f.protein_g) || 0, source: 'other', photo: f.photo || undefined }]);
  },
  relog: el => { const e = UI.rec?.[+el.dataset.i]; if (e) addFoods([{ name: e.name, kcal: e.kcal, protein_g: e.protein_g, carbs_g: e.carbs_g, fat_g: e.fat_g, source: e.source, photo: e.photo, detail: e.detail, items: e.items, estimated: e.estimated }]); },
  pickBuilt: el => openPortion({ ...FOODS[+el.dataset.id], src: 'food' }),
  pickMy: el => { const f = S.my_foods.find(m => m.id === el.dataset.id); if (f) openPortion(myFoodItem(f)); },
  deleteMy: el => { S.my_foods = S.my_foods.filter(m => m.id !== el.dataset.id); save(); closeSheet(); render(); toast('Removed from My foods'); },
  qty: el => { const P = UI.portion; P.st.qty = clamp(Math.round((P.st.qty + +el.dataset.d) * 2) / 2, 0.5, 20); $('#qv').textContent = P.st.qty; $('#plive').innerHTML = P.live(); },
  portionAdd: () => {
    const { st, food, calcP } = UI.portion, r = calcP(), name = (st.name || food.name).trim() || 'Food';
    if (food.saveMy) saveMyFood({ ...food.saveMy, name });
    addFoods([{ name, kcal: r.kcal, protein_g: r.protein, carbs_g: r.carbs, fat_g: r.fat, detail: r.detail, source: 'other', estimated: food.src === 'food' }]);
  },
  photoManual: () => { const st = UI.photo; st.cancelled = true; st.saved = true; openQuick({ photo: st.photoId }); },
  photoRetry: () => { const st = UI.photo; st.cancelled = false; photoLoading(st); analysePhoto(st); },
  photoRm: el => { const st = UI.photo; st.items.splice(+el.dataset.n, 1); st.base = sumBy(st.items, 'k0') || 1; photoReview(st); },
  photoSave: () => {
    const st = UI.photo, t = photoTotals(st); if (t.kcal <= 0) return;
    const names = st.items.map(i => i.name), name = names.length > 3 ? `${names.slice(0, 3).join(', ')} +${names.length - 3}` : names.join(', ') || 'Meal';
    st.saved = true;
    addFoods([{ name, kcal: t.kcal, protein_g: t.protein, carbs_g: t.carbs, fat_g: t.fatG, source: 'other', photo: st.photoId, detail: `AI ${fmt(t.low)}–${fmt(t.high)}`, items: st.items.map(i => ({ name: i.name, g: i.g, kcal: Math.round(i.k0 * i.g / i.g0) })) }]);
  },
  copyYesterday: el => {
    const m = el.dataset.meal, src = foodOn(addDays(UI.day, -1)).filter(f => f.meal === m), ts = tsFor(UI.day), ids = [];
    src.forEach(f => { const n = { ...f, id: uid(), ts }; ids.push(n.id); S.food_entries.push(n); });
    save(); render();
    toast(`Copied ${src.length} item${src.length > 1 ? 's' : ''} · ${fmt(sumBy(src, 'kcal'))} kcal`, () => { S.food_entries = S.food_entries.filter(f => !ids.includes(f.id)); });
  },
  editFood: el => openEditFood(el.dataset.id),
  editSave: () => {
    const f = UI.sf, e = S.food_entries.find(x => x.id === f.id); if (!e) return;
    const kcal = num(f.kcal); if (!(kcal >= 0)) { toast('Calories must be a number'); return; }
    Object.assign(e, { name: (f.name || '').trim() || e.name, kcal: Math.round(kcal), protein_g: r1(num(f.protein_g) || 0), carbs_g: isNaN(num(f.carbs_g)) ? null : r1(num(f.carbs_g)), fat_g: isNaN(num(f.fat_g)) ? null : r1(num(f.fat_g)), meal: f.meal || e.meal });
    save(); closeSheet(); render(); toast('Updated');
  },
  editDelete: () => {
    const i = S.food_entries.findIndex(x => x.id === UI.sf.id), e = S.food_entries[i]; if (i < 0) return;
    S.food_entries.splice(i, 1); save(); closeSheet(); render();
    toast(`Deleted ${e.name}`, () => { S.food_entries.splice(i, 0, e); });
    setTimeout(() => { if (e.photo && !photoIds().has(e.photo)) idb.del(e.photo); }, 6000);
  },
  relogEntry: () => { const e = S.food_entries.find(x => x.id === UI.sf.id); if (!e) return; UI.day = todayKey(); UI.meal = autoMeal(); addFoods([{ ...e }]); },

  /* workouts */
  workout: () => openWorkout(),
  editWo: el => { const w = S.workouts.find(x => x.id === el.dataset.id); if (w) openWorkout(w); },
  setAdd: el => { const st = UI.wo, ex = el.dataset.ex, mine = st.sets.filter(s => s.exercise === ex), last = mine[mine.length - 1] || { reps: 10, weight_kg: null }; st.sets.push({ exercise: ex, reps: last.reps, weight_kg: last.weight_kg }); UI.woRedraw(); },
  setRm: el => { UI.wo.sets.splice(+el.dataset.i, 1); UI.woRedraw(); },
  woSave: () => {
    const st = UI.wo, k = workoutKcal(st), dur = +st.duration_min || 0;
    if (!(dur > 0)) { $('#wd')?.focus(); toast('How many minutes?'); return; }
    const rec = { id: st.id || uid(), ts: st.ts || tsFor(UI.day), type: st.type, activity: st.type === 'lifting' ? 'lift' : st.activity, duration_min: dur, met: k.met, intensity: st.intensity,
      kcal_entered: k.entered, kcal_used: Math.round(k.used), notes: (st.notes || '').trim(), sets: st.type === 'lifting' ? st.sets.filter(s => s.reps > 0).map(s => ({ exercise: s.exercise, reps: s.reps, weight_kg: s.weight_kg != null ? Math.round(s.weight_kg * 100) / 100 : null })) : [] };
    const i = S.workouts.findIndex(x => x.id === rec.id); if (i >= 0) S.workouts[i] = rec; else S.workouts.push(rec);
    save(); closeSheet(); render();
    const d = dayStats(dayOf(rec.ts)), t = T();
    toast(i >= 0 ? 'Workout updated' : `${dur} min · ${fmt(rec.kcal_used)} kcal${rec.type === 'cardio' && t.cardio_min_per_day && d.cardioMin >= t.cardio_min_per_day ? ` · ${t.cardio_min_per_day} min done!` : ''}`, i >= 0 ? null : () => { S.workouts = S.workouts.filter(x => x.id !== rec.id); });
  },
  woDelete: () => { const w = S.workouts.find(x => x.id === UI.wo.id); S.workouts = S.workouts.filter(x => x.id !== UI.wo.id); save(); closeSheet(); render(); toast('Workout deleted', () => { S.workouts.push(w); }); },

  /* scale */
  weighIn: () => openWeighIn(),
  scaleShot: () => pickPhoto('scale', true),
  editWeigh: el => { const w = S.weigh_ins.find(x => x.id === el.dataset.id); if (w) openWeighIn(w); },
  wStep: el => { const i = $('#wv'); const v = (num(i.value) || toDisp(latestWeight())) + 0.1 * +el.dataset.d; i.value = v.toFixed(1); UI.sf.weight = i.value; sizeBig(i); },
  weighSave: () => {
    const f = UI.sf, kg = fromDisp(num($('#wv').value));
    if (!(kg >= 25 && kg <= 350)) { toast('That weight doesn’t look right'); return; }
    const ts = new Date(f.ts || nowLocal()); if (isNaN(ts)) { toast('Check the date and time'); return; }
    const rec = { ts: ts.toISOString(), source: f.source || 'manual', weight_kg: Math.round(kg * 100) / 100, comparable: !!$('#wcomp')?.checked };
    for (const [k] of SCALE_METRICS) if (k !== 'weight_kg') { const v = num(f[k]); if (!isNaN(v)) rec[k] = v; else if (f.id) rec[k] = null; }
    if (f.id) { const w = S.weigh_ins.find(x => x.id === f.id); Object.assign(w, rec); save(); closeSheet(); render(); toast('Weigh-in updated'); return; }
    const { rec: r, duplicate } = addWeighIn(rec); save(); closeSheet(); render();
    toast(duplicate ? 'Same time as an existing reading, so it was updated' : `Saved · trend ${fmtW(calc().trend)} ${wu()}${r.comparable ? '' : ' · flagged not comparable'}`, duplicate ? null : () => { S.weigh_ins = S.weigh_ins.filter(x => x.id !== r.id); });
  },
  weighDelete: () => { const w = S.weigh_ins.find(x => x.id === UI.sf.id); S.weigh_ins = S.weigh_ins.filter(x => x.id !== UI.sf.id); save(); closeSheet(); render(); toast('Weigh-in deleted', () => { S.weigh_ins.push(w); }); },

  /* measurements */
  measure: () => openMeasure(),
  editMeasure: el => { const m = S.measurements.find(x => x.id === el.dataset.id); if (m) openMeasure(m); },
  progressPhoto: el => pickPhoto('progress-' + el.dataset.v),
  measureSave: () => {
    const f = UI.sf, rec = { photo_ids: f.photo_ids || [] };
    for (const [k] of MEASURES) { const v = num(f[k]); rec[k] = v > 0 ? r1(v) : null; }
    if (!MEASURES.some(([k]) => rec[k] != null) && !rec.photo_ids.length) { $('#mw')?.focus(); toast('Add your waist (or a photo)'); return; }
    if (f.id) { Object.assign(S.measurements.find(x => x.id === f.id), rec); }
    else S.measurements.push({ id: uid(), ts: tsFor(UI.day), ...rec });
    save(); closeSheet(); render();
    toast(rec.waist_cm ? `Waist ${fmt1(rec.waist_cm)} cm · WHtR ${(rec.waist_cm / S.user.height_cm).toFixed(3)}` : 'Saved');
  },
  measureDelete: () => { const m = S.measurements.find(x => x.id === UI.sf.id); S.measurements = S.measurements.filter(x => x.id !== UI.sf.id); save(); closeSheet(); render(); toast('Deleted', () => { S.measurements.push(m); }); },

  /* daily habits */
  habits: () => openHabits(),
  habitsSave: () => {
    const f = UI.sf, h = habitRec(UI.day), n = v => { const x = num(v); return isNaN(x) ? null : x; };
    Object.assign(h, { steps: n(f.steps), sleep_hours: n(f.sleep_hours), hunger_1to5: f.hunger_1to5 ?? null, energy_1to5: f.energy_1to5 ?? null, notes: (f.notes || '').trim() });
    save(); closeSheet(); render(); toast('Saved');
  },

  /* meds (info only) */
  meds: () => openMeds(),
  medsSave: () => { const f = UI.sf; S.meds = { status: (f.status || '').trim(), review_date: f.review_date || '', show_on_today: !!$('#mshow')?.checked, updated: todayKey() }; save(); closeSheet(); render(); toast('Saved'); },
  toggleMedsAI: el => { S.settings.share_meds_with_ai = !!el.checked; save(); toast(el.checked ? 'The AI coach can see your medication note' : 'Medication note stays private'); },

  /* coach */
  toggleMode: () => { S.settings.mode = isBot() ? 'normal' : 'bot'; save(); const p = $('[data-act=toggleMode]'); if (p) p.textContent = isBot() ? 'Bot mode' : 'Normal'; toast(isBot() ? 'Bot mode on' : 'Normal mode'); },
  ask: el => sendChat(el.dataset.q),
  prefill: el => { const i = $('#chatIn'); if (!i) return; i.value = el.dataset.q; i.focus(); i.setSelectionRange(i.value.length, i.value.length); },
  coachNote: el => {
    const tk = todayKey();
    if (el.dataset.v === 'checkin') {
      const k = new Date().getHours() < 12 ? addDays(tk, -1) : tk, text = checkinText(k);
      S.coach_notes = S.coach_notes.filter(n => !(n.type === 'daily' && n.date === k));
      S.coach_notes.push({ id: uid(), ts: new Date().toISOString(), type: 'daily', date: k, text }); postCoach(text);
    } else {
      const text = weeklyReview(tk);
      S.coach_notes = S.coach_notes.filter(n => !(n.type === 'weekly' && n.date === tk));
      S.coach_notes.push({ id: uid(), ts: new Date().toISOString(), type: 'weekly', date: tk, text }); postCoach(text);
    }
  },
  undoChange: el => {
    if (!undoGoalChange(el.dataset.id)) return;
    drawChat(false); const gb = $('#goalbar'); if (gb) gb.outerHTML = goalBar(); toast('Change undone');
  },
  send: () => { const i = $('#chatIn'); const v = i.value; i.value = ''; i.style.height = ''; sendChat(v); },

  /* goals page */
  toggleArea: el => {
    const v = el.dataset.v, cur = UI.pf.areas || [];
    let next = cur.includes(v) ? cur.filter(x => x !== v) : [...cur, v];
    if (v === 'Full body' && next.includes(v)) next = ['Full body']; else if (v !== 'Full body') next = next.filter(x => x !== 'Full body');
    UI.pf.areas = next.length ? next : ['Full body'];
    $$('[data-act=toggleArea]').forEach(b => { const on = UI.pf.areas.includes(b.dataset.v); b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); });
  },
  useSuggested: () => { const s = suggestTargets(UI.pf.focus || focusKey()); for (const [k, v] of Object.entries(s)) UI.pf['t_' + k] = v; render(); toast('Filled in. Save to keep it.'); },
  goalsSave: () => {
    const f = UI.pf, raw = { focus: f.focus, areas: f.areas, objective: f.objective ?? '', target_date: f.g_target_date || null };
    for (const [k, fd] of Object.entries(GOAL_FIELDS)) {
      if (fd.kind) continue;
      const v = f[(fd.at === 't' ? 't_' : 'g_') + k];
      if (v === undefined) continue;
      raw[k] = fd.w && v !== '' && v != null ? fromDisp(num(v)) : v;
    }
    const res = applyGoalChanges(raw, 'page', true);
    if (res.errors.length) { toast(res.errors[0]); return; }
    UI.pf = {}; render(); window.scrollTo(0, 0);
    const lines = describeChanges(res.applied);
    toast(lines.length ? `Saved · ${lines[0]}${lines.length > 1 ? ` +${lines.length - 1} more` : ''}` : 'No changes');
  },
  undoGoal: el => { if (undoGoalChange(el.dataset.id)) { UI.pf = {}; render(); toast('Change undone'); } },

  /* settings */
  saveProfile: () => {
    const f = UI.pf, u = S.user, n = k => num(f[k]);
    Object.assign(u, { name: (f.name || '').trim() || u.name, age: n('age') || u.age, height_cm: n('height_cm') || u.height_cm, activity: clamp(n('activity') || u.activity, 1.1, 1.9) });
    save(); UI.pf = {}; render(); toast('Saved');
  },
  saveKey: () => { S.settings.geminiKey = ($('#gk').value || '').trim(); S.settings.geminiModel = ($('#gm').value || '').trim() || DEFAULT_SETTINGS.geminiModel; save(); toast(S.settings.geminiKey ? 'Key saved' : 'Key removed'); },
  testKey: async () => {
    A.saveKey(); const m = $('#keyMsg'); m.textContent = 'Testing…'; m.style.color = '';
    try { await gemini({ prompt: 'Reply with JSON only: {"ok":true}' }); m.textContent = `✓ Works (answered by ${gemini.lastModel})`; m.style.color = 'var(--good)'; }
    catch (e) { m.textContent = e.message === 'NOKEY' ? 'Paste a key first' : e.message; m.style.color = 'var(--acc-ink)'; }
  },
  copyHook: async () => { try { await navigator.clipboard.writeText($('#hookUrl').textContent); toast('Link template copied'); } catch (e) { toast('Copy failed. Long-press the link to copy.'); } },
  exportData: () => exportBackup(),
  importData: () => { const i = $('#importInput'); i.value = ''; i.click(); },
  resetAll: async () => {
    if (!confirm('Erase everything on this phone: profile, logs, weigh-ins, photos and chat? This can’t be undone. Export a backup first if you might want it.')) return;
    localStorage.removeItem(LS2); localStorage.removeItem(LS1); try { await idb.clear(); } catch (e) { /* ignore */ }
    S = blankState(); _calc = null; _idx = null; UI.pf = {}; UI.tab = 'today'; UI.day = todayKey(); render();
  },
  finishSetup: () => {
    const d = UI.pf, age = num(d.age), h = num(d.height_cm), w = num(d.weight), g = num(d.goal), focus = d.focus || 'recomp';
    const err = !(age >= 14 && age <= 100) ? 'Enter your age.' : !(h >= 120 && h <= 230) ? 'Enter your height in cm.' : !(w >= 35 && w <= 300) ? 'Enter your weight in kg.' : !(g >= 35 && g <= 300) ? 'Enter a goal weight.' : null;
    if (err) { $('#formErr').innerHTML = statusNote('warn', esc(err)); return; }
    const male = d.sex !== 'f', bmr = 10 * w + 6.25 * h - 5 * age + (male ? 5 : -161), floor = male ? 1500 : 1200, maint = bmr * 1.2 + 300;
    const off = { lose: [-600, -400], recomp: [-350, -150], build: [200, 300], maintain: [-100, 100] }[focus];
    const kmin = Math.max(floor, r10(maint + off[0])), kmax = Math.max(kmin + 100, r10(maint + off[1]));
    S.user = normalize({ user: { name: (d.name || '').trim(), age, sex: male ? 'm' : 'f', height_cm: h, units: 'kg', activity: 1.2, halal: true, start_date: todayKey(),
      targets: { ...DEFAULT_TARGETS, kcal_min: kmin, kcal_max: kmax, kcal_floor: floor, protein_g_min: r5(1.6 * w), protein_g_max: r5(2.0 * w), cardio_min_per_day: 30, steps: 8000, lifting_per_week: focus === 'lose' || focus === 'maintain' ? 3 : 4 },
      goals: { focus, areas: ['Full body'], objective: '', start_weight_kg: w, weight_kg: g, start_body_fat_pct: null, body_fat_pct: male ? 15 : 22, waist_cm_max: Math.round(h * 0.5), pace_kg_wk: 0.5 } } }).user;
    addWeighIn({ ts: new Date().toISOString(), weight_kg: w });
    save(); UI.pf = {}; UI.tab = 'today'; render(); window.scrollTo(0, 0);
    toast(`Target: ${fmt(kmin)}–${fmt(kmax)} kcal a day`);
  },
  printReport: () => window.print(),
  copyReport: async () => { try { await navigator.clipboard.writeText(UI.reportText || ''); toast('Report copied'); } catch (e) { toast('Copy failed'); } },
};

/* ---------- events ---------- */
document.addEventListener('click', e => {
  const el = e.target.closest('[data-act]'); if (!el) return;
  const fn = A[el.dataset.act]; if (!fn) return;
  if (el.type !== 'checkbox') e.preventDefault();
  fn(el, e);
});
document.addEventListener('input', e => {
  const el = e.target.closest('[data-f]'); if (!el) return;
  if (el.closest('.bignum')) sizeBig(el);
  if (el.id === 'chatIn') { el.style.height = ''; el.style.height = Math.min(120, el.scrollHeight) + 'px'; return; }
  const inSheet = !!el.closest('#sheet');
  (inSheet ? UI.sf : UI.pf)[el.dataset.f] = el.value;
  if (inSheet && el.dataset.f.startsWith('tk:') && UI.tl) {
    UI.tl.items[+el.dataset.f.slice(3)].kcal = el.value === '' ? '' : num(el.value);
    const b = $('#tlsave'), items = UI.tl.items; if (b) { b.disabled = !items.every(i => +i.kcal > 0); b.textContent = `Add ${items.length} item${items.length > 1 ? 's' : ''} · ${fmt(sumBy(items, i => +i.kcal || 0))} kcal`; }
    return;
  }
  (inSheet ? UI.sOn : UI.pOn)?.(el.dataset.f, el.value, el);
});
document.addEventListener('keydown', e => {
  if (e.key === 'Escape' && $('#sheet').classList.contains('open')) closeSheet();
  if (e.key === 'Enter' && e.target.id === 'chatIn' && !e.shiftKey) { e.preventDefault(); A.send(); return; }
  if (e.key === 'Enter' && e.target.matches('#sheet input')) {
    if (e.target.id === 'bc') { A.barcodeGo(); e.preventDefault(); return; }
    const b = $('#sheet [data-primary]'); if (b) { e.preventDefault(); b.click(); }
  }
});
$('#camInput').addEventListener('change', e => { const f = e.target.files?.[0]; if (f) handlePhoto(f); else UI.camMode = null; });
$('#libInput').addEventListener('change', e => { const f = e.target.files?.[0]; if (f) handlePhoto(f); else UI.camMode = null; });
$('#importInput').addEventListener('change', async e => {
  const f = e.target.files?.[0]; if (!f) return;
  if (await importFile(f)) { UI.pf = {}; UI.tab = 'today'; UI.day = todayKey(); render(); window.scrollTo(0, 0); toast(S.user?.name ? `Loaded. Salam, ${S.user.name}!` : 'Loaded'); }
});
window.addEventListener('hashchange', checkImport);
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'visible') { UI.wasToday = UI.day === todayKey(); return; }
  if (UI.wasToday && UI.day !== todayKey()) { UI.day = todayKey(); _calc = null; _idx = null; render(); }
  checkImport();
});

render();
checkImport();
if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) navigator.serviceWorker.register('sw.js').catch(() => {});
navigator.storage?.persist?.().catch(() => {});
