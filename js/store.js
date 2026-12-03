'use strict';
/* App state (memory.md Section 12 data model), saved on this phone only. */

const LS2 = 'lean.v2', LS1 = 'lean.v1';
const DEFAULT_SETTINGS = { geminiKey: '', geminiModel: 'gemini-flash-lite-latest', mode: 'normal', share_meds_with_ai: false };
const DEFAULT_PREFS = { tone: 'fun', roman_urdu: false, faith_phrases: false, halal: false, vegetarian: false, lactose_intolerant: false, allergies: '', cooking: '', health_notes: '' };
const DEFAULT_TARGETS = { kcal_min: 1800, kcal_max: 2000, kcal_floor: 1500, protein_g_min: 120, protein_g_max: 140, cardio_min_per_day: 60, lifting_per_week: 3, steps: 9000, water_l: 2.75, sleep_h: 7.5 };

function blankState() {
  return { v: 2, user: null, settings: { ...DEFAULT_SETTINGS }, food_entries: [], factor_meals_library: [], factor_boxes: [], workouts: [], weigh_ins: [], measurements: [], daily_habits: [], coach_notes: [], chat: [], my_foods: [], meds: null, flags: {}, goal_log: [], action_log: [], onboard: null };
}
function normalize(s) {
  const b = blankState();
  const out = { ...b, ...s, settings: { ...DEFAULT_SETTINGS, ...(s.settings || {}) }, flags: { ...(s.flags || {}) } };
  for (const k of Object.keys(b)) if (Array.isArray(b[k]) && !Array.isArray(out[k])) out[k] = [];
  if (out.settings.geminiModel === 'gemini-flash-latest') out.settings.geminiModel = 'gemini-flash-lite-latest'; // old default was often overloaded
  if (out.user) out.user = { units: 'kg', activity: 1.2, halal: true, ...out.user, targets: { ...DEFAULT_TARGETS, ...(out.user.targets || {}) }, goals: { pace_kg_wk: 0.5, areas: ['Full body'], objective: '', ...(out.user.goals || {}) } };
  // Old fixed phases → a focus the user can change any time (Phase 2 was the bulk).
  if (out.user && !out.user.goals.focus) out.user.goals.focus = out.user.goals.phase === 2 ? 'build' : 'recomp';
  // Coach style per person. Users from before this setting keep the original voice (Roman Urdu, faith phrases, halal).
  if (out.user) out.user.prefs = { ...DEFAULT_PREFS, tone: out.settings.mode === 'bot' ? 'blunt' : 'fun', roman_urdu: true, faith_phrases: true, halal: out.user.halal !== false, lactose_intolerant: !!out.user.lactose_intolerant, ...(out.user.prefs || {}) };
  // Workout calories are counted exactly as entered (the old 0.8 "machine factor" is gone).
  if (!out.flags.exact_burn) { for (const w of out.workouts) if (w.kcal_entered > 0) w.kcal_used = Math.round(w.kcal_entered); out.flags.exact_burn = true; }
  return out;
}

/* Old single-screen version (lean.v1) → new model. */
function migrateV1(o) {
  const s = blankState();
  if (o.profile) {
    const p = o.profile;
    s.user = { name: '', age: p.age, sex: p.sex, height_cm: p.heightCm, units: p.units || 'kg', activity: p.activity || 1.2, halal: true, start_date: p.startDate,
      targets: { ...DEFAULT_TARGETS }, goals: { phase: 1, start_weight_kg: p.startWeightKg, weight_kg: p.goalWeightKg, pace_kg_wk: p.pace || 0.5 } };
  }
  const at = (k, h) => { const d = parseKey(k); d.setHours(h); return d.toISOString(); };
  for (const [k, d] of Object.entries(o.days || {})) {
    for (const f of d.food || []) s.food_entries.push({ id: f.id || uid(), ts: at(k, 12), meal: f.meal || 'snack', source: 'other', name: f.name, kcal: f.kcal, protein_g: f.protein || 0, carbs_g: null, fat_g: null, estimated: true, photo: f.photo, detail: f.detail });
    for (const e of d.ex || []) s.workouts.push({ id: e.id || uid(), ts: at(k, 18), type: 'cardio', activity: e.type, duration_min: e.min || 0, met: null, kcal_entered: e.kcal, kcal_used: Math.round(e.kcal), intensity: 'moderate', notes: '', sets: [] });
    if (d.water) s.daily_habits.push({ date: k, water_l: d.water / 1000 });
  }
  for (const [k, w] of Object.entries(o.weights || {})) s.weigh_ins.push({ id: uid(), ts: at(k, 7), source: 'manual', weight_kg: w, comparable: true });
  s.my_foods = (o.myFoods || []).map(f => ({ ...f }));
  if (o.settings?.geminiKey) s.settings.geminiKey = o.settings.geminiKey;
  return s;
}

function loadState() {
  try { const s = JSON.parse(localStorage.getItem(LS2)); if (s && typeof s === 'object') return normalize(s); } catch (e) { /* fall through */ }
  try { const o = JSON.parse(localStorage.getItem(LS1)); if (o && typeof o === 'object') return normalize(migrateV1(o)); } catch (e) { /* ignore */ }
  return blankState();
}

let S = loadState();
let _idx = null, _calc = null;
function save() {
  _idx = null; _calc = null;
  try { localStorage.setItem(LS2, JSON.stringify(S)); }
  catch (e) { toast('Phone storage is full. Export a backup in Settings.'); }
}

/* Per-day lookups, rebuilt after every save. */
function idx() {
  if (_idx) return _idx;
  const food = {}, wo = {}, hab = {};
  for (const e of S.food_entries) (food[dayOf(e.ts)] ||= []).push(e);
  for (const w of S.workouts) (wo[dayOf(w.ts)] ||= []).push(w);
  for (const h of S.daily_habits) hab[h.date] = h;
  for (const k in food) food[k].sort((a, b) => a.ts < b.ts ? -1 : a.ts > b.ts ? 1 : 0);
  return (_idx = { food, wo, hab });
}
const foodOn = k => idx().food[k] || [];
const workoutsOn = k => idx().wo[k] || [];
const habitOn = k => idx().hab[k] || null;
function habitRec(k) {
  let h = S.daily_habits.find(x => x.date === k);
  if (!h) { h = { date: k, steps: null, water_l: 0, sleep_hours: null, hunger_1to5: null, energy_1to5: null, notes: '' }; S.daily_habits.push(h); }
  return h;
}

const weighIns = () => [...S.weigh_ins].sort((a, b) => a.ts < b.ts ? -1 : 1);
/* Morning (4 to 11 AM) readings are comparable; others are flagged. */
const isMorning = ts => { const h = hourOf(ts); return h >= 4 && h < 11; };
function addWeighIn(rec) {
  const r = { id: uid(), source: 'manual', ...rec };
  if (r.comparable == null) r.comparable = isMorning(r.ts);
  const t = new Date(r.ts).getTime();
  const dup = S.weigh_ins.findIndex(w => Math.abs(new Date(w.ts).getTime() - t) < 60000);
  if (dup >= 0) { S.weigh_ins[dup] = { ...S.weigh_ins[dup], ...r, id: S.weigh_ins[dup].id }; return { rec: S.weigh_ins[dup], duplicate: true }; }
  S.weigh_ins.push(r); return { rec: r, duplicate: false };
}
const measurementsSorted = () => [...S.measurements].sort((a, b) => a.ts < b.ts ? -1 : 1);
function latestMeasure(field) { const m = measurementsSorted().filter(x => x[field] != null); return m.length ? m[m.length - 1] : null; }
function firstMeasure(field) { return measurementsSorted().find(x => x[field] != null) || null; }

const isLb = () => S.user?.units === 'lb';
const toDisp = kg => isLb() ? kg * 2.20462 : kg;
const fromDisp = v => isLb() ? v / 2.20462 : v;
const fmtW = (kg, d = 1) => kg == null || isNaN(kg) ? '–' : toDisp(kg).toFixed(d);
const wu = () => isLb() ? 'lb' : 'kg';

/* Photos live in IndexedDB (too big for localStorage). */
const idb = (() => {
  let dbp;
  const db = () => dbp ||= new Promise((res, rej) => {
    const r = indexedDB.open('lean', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('photos');
    r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
  });
  const run = async (mode, fn) => {
    const d = await db();
    return new Promise((res, rej) => { const t = d.transaction('photos', mode); const q = fn(t.objectStore('photos')); t.oncomplete = () => res(q?.result); t.onerror = () => rej(t.error); });
  };
  return { put: (k, v) => run('readwrite', s => s.put(v, k)), get: k => run('readonly', s => s.get(k)), del: k => run('readwrite', s => s.delete(k)), clear: () => run('readwrite', s => s.clear()) };
})();
const photoCache = new Map();
async function hydratePhotos(root) {
  for (const img of $$('img[data-photo]', root)) {
    const id = img.dataset.photo; let src = photoCache.get(id);
    if (!src) { try { src = await idb.get(id); } catch (e) { /* ignore */ } if (src) photoCache.set(id, src); }
    if (src) img.src = src; else img.closest('.thumb')?.replaceChildren();
  }
}
function photoIds() {
  const ids = new Set();
  S.food_entries.forEach(f => f.photo && ids.add(f.photo));
  S.measurements.forEach(m => (m.photo_ids || []).forEach(p => ids.add(p)));
  return ids;
}
async function imgToJpeg(src, max, q = 0.78) {
  const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = src; });
  const sc = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
  const c = document.createElement('canvas'); c.width = Math.round(img.naturalWidth * sc); c.height = Math.round(img.naturalHeight * sc);
  c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
  return c.toDataURL('image/jpeg', q);
}

/* Backups and plan files share one format: { app: 'lean', v: 2, state, photos }. */
async function exportBackup() {
  const photos = {};
  for (const id of photoIds()) { try { const v = await idb.get(id); if (v) photos[id] = v; } catch (e) { /* skip */ } }
  const state = { ...S, settings: { ...S.settings, geminiKey: '' } };
  const blob = new Blob([JSON.stringify({ app: 'lean', v: 2, kind: 'backup', exported: new Date().toISOString(), state, photos })], { type: 'application/json' });
  const name = `lean-backup-${todayKey()}.json`;
  const file = new File([blob], name, { type: 'application/json' });
  if (navigator.canShare?.({ files: [file] })) { try { await navigator.share({ files: [file], title: 'Lean backup' }); return; } catch (e) { if (e.name === 'AbortError') return; } }
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
async function importFile(file) {
  let j;
  try { j = JSON.parse(await file.text()); } catch (e) { toast('That file isn’t readable.'); return false; }
  let state;
  if (j.app === 'lean' && j.state) state = j.v === 2 ? j.state : migrateV1(j.state);
  else { toast('That file isn’t a Lean plan or backup.'); return false; }
  const hasData = S.user && (S.food_entries.length || S.weigh_ins.length > 1);
  if (hasData && !confirm(j.kind === 'plan' ? 'Load this plan? It replaces your profile, goals, targets and starting data. Your food and workout logs are kept.' : 'Replace everything on this phone with this backup?')) return false;
  const key = S.settings.geminiKey;
  if (j.kind === 'plan' && hasData) {
    const keep = { food_entries: S.food_entries, workouts: S.workouts, daily_habits: S.daily_habits, coach_notes: S.coach_notes, chat: S.chat, my_foods: S.my_foods, goal_log: S.goal_log, measurements: [...S.measurements, ...(state.measurements || [])] };
    const ws = [...S.weigh_ins]; S = normalize({ ...state, ...keep }); for (const w of ws) addWeighIn(w);
  } else S = normalize(state);
  S.settings.geminiKey = key || S.settings.geminiKey || '';
  for (const [id, v] of Object.entries(j.photos || {})) { await idb.put(id, v); photoCache.set(id, v); }
  save();
  return true;
}
