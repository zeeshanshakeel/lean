'use strict';
/* Everything the coach chat can do in the app. The AI (or the offline parser) returns actions; this file checks them,
   applies them, writes the lines for the "Logged" card, and can undo them. Also: finishing the AI onboarding. */

const SCREENS = { today: 'today', trends: 'trends', coach: 'coach', goals: 'goals', body: 'body', history: 'log', log: 'log', settings: 'settings', more: 'more', report: 'report' };
const ACTIVITY_LEVELS = { desk: 1.2, mixed: 1.3, on_feet: 1.45, physical: 1.6 };
const PREF_KEYS = ['tone', 'roman_urdu', 'faith_phrases', 'halal', 'vegetarian', 'lactose_intolerant', 'allergies', 'cooking', 'health_notes'];

/* A date the user means: YYYY-MM-DD, "today" or "yesterday", within the last 60 days and never in the future. */
function actDate(v) {
  const tk = todayKey(), s = String(v ?? '').toLowerCase().trim();
  if (!s || s === 'today') return tk;
  if (s === 'yesterday') return addDays(tk, -1);
  return /^\d{4}-\d{2}-\d{2}$/.test(s) && s <= tk && s >= addDays(tk, -60) ? s : tk;
}
const posNum = (v, max) => { const n = num(v); return n > 0 && n <= max ? n : null; };
const onDay = k => k === todayKey() ? '' : ` (${dateLabel(k)})`;
const cap1 = s => String(s || '').replace(/^\w/, c => c.toUpperCase());
function tsAt(k, hhmm) {
  const m = String(hhmm || '').match(/^(\d{1,2}):(\d{2})/);
  if (!m) return tsFor(k);
  const d = parseKey(k); d.setHours(clamp(+m[1], 0, 23), clamp(+m[2], 0, 59)); return d.toISOString();
}
function matchActivity(text, kind) {
  const s = String(text || '').toLowerCase();
  if (kind === 'lifting' || /lift|weights|strength|gym session|bench|squat|deadlift|resistance/.test(s)) return 'lift';
  const table = [[/incline/, 'incline'], [/brisk|power walk|fast walk/, 'walk_brisk'], [/walk|stroll/, 'walk_mod'], [/run|jog|sprint/, 'run'], [/cycl|bike|spin/, 'cycle'],
    [/ellip|cross ?trainer/, 'elliptical'], [/swim/, 'swim'], [/hiit|circuit|crossfit|boot ?camp/, 'hiit'], [/hike|hiking/, 'hike'], [/stair|step ?mill/, 'stairs'],
    [/row/, 'row'], [/yoga|pilates|stretch/, 'yoga'], [/danc|zumba/, 'dance'], [/football|soccer|basketball|tennis|badminton|cricket|squash|padel|sport/, 'sports']];
  for (const [re, id] of table) if (re.test(s)) return id;
  return 'other';
}
const fmtDist = (km, unit) => unit === 'mi' ? `${fmt1(km / 1.609)} mi` : `${fmt1(km)} km`;
/* Find the newest entry on a day (or the last 3 days) whose name contains the words given. */
function findEntry(coll, name, date, nameOf) {
  const words = String(name || '').toLowerCase().split(/\s+/).filter(w => w.length > 2);
  const days = date ? [actDate(date)] : [0, -1, -2].map(n => addDays(todayKey(), n));
  const list = [...S[coll]].sort((a, b) => a.ts < b.ts ? 1 : -1);
  for (const k of days) {
    const hit = list.find(x => dayOf(x.ts) === k && (!words.length || words.some(w => nameOf(x).toLowerCase().includes(w))));
    if (hit) return hit;
  }
  return null;
}

const ACTIONS = {
  log_food(a, ctx) {
    const raw = Array.isArray(a.items) && a.items.length ? a.items : [a];
    const items = raw.map(i => ({ name: cap1(String(i.name || '').trim().slice(0, 80)), kcal: posNum(i.kcal, 5000), p: num(i.protein_g), c: num(i.carbs_g), f: num(i.fat_g), amount: String(i.amount || '').trim().slice(0, 40) }))
      .filter(i => i.name && i.kcal);
    if (!items.length) return { error: 'I couldn’t tell the calories for that, so nothing was logged. Tell me roughly how much it was.' };
    const k = actDate(a.date), meal = MEALS.some(m => m[0] === a.meal) ? a.meal : (k === todayKey() ? autoMeal() : 'snack'), ts = tsFor(k), ids = [];
    items.forEach((i, n) => {
      const e = { id: uid(), ts, meal, source: 'chat', name: i.name, kcal: Math.round(i.kcal), protein_g: i.p > 0 ? r1(i.p) : 0, carbs_g: i.c >= 0 ? r1(i.c) : null, fat_g: i.f >= 0 ? r1(i.f) : null, estimated: true, detail: i.amount };
      if (ctx.photoId && n === 0) e.photo = ctx.photoId;
      S.food_entries.push(e); ids.push(e.id);
    });
    return { ops: [{ t: 'add', coll: 'food_entries', ids }], lines: items.map(i => `${mealName(meal)}: ${i.name}${i.amount ? ` (${i.amount})` : ''} · ${fmt(i.kcal)} kcal${i.p > 0 ? ` · ${Math.round(i.p)} g protein` : ''}${onDay(k)}`) };
  },
  log_workout(a) {
    const id = matchActivity(`${a.activity || ''} ${a.name || ''}`, a.kind), lifting = id === 'lift';
    let dur = posNum(a.duration_min, 600);
    const kcalIn = posNum(a.kcal, 5000);
    const unit = /mi/.test(String(a.distance_unit || '')) ? 'mi' : 'km', dRaw = posNum(a.distance, 500) || posNum(a.distance_km, 500);
    const km = dRaw ? (a.distance != null && unit === 'mi' ? dRaw * 1.609 : dRaw) : null;
    if (!dur && !kcalIn) return { error: 'How long was the workout? Tell me the minutes and I’ll log it.' };
    const k = actDate(a.date), wkg = latestWeight(), mph = km && dur ? (km / 1.609) / (dur / 60) : null;
    const met = metFor(id, mph, a.intensity);
    if (!dur) dur = Math.max(5, Math.round(kcalIn / (met * wkg / 60)));
    const est = met * wkg * dur / 60, act = ACTIVITIES.find(x => x.id === id);
    const label = id === 'other' || id === 'sports' ? cap1(String(a.activity || act.short).slice(0, 30)) : null;
    const sets = lifting && Array.isArray(a.sets) ? a.sets.filter(s => s && s.exercise).slice(0, 40).map(s => ({ exercise: String(s.exercise).slice(0, 40), reps: posNum(s.reps, 200), weight_kg: posNum(s.weight_kg, 500) })) : [];
    const w = { id: uid(), ts: tsAt(k, a.time), type: lifting ? 'lifting' : 'cardio', activity: id, label, duration_min: Math.round(dur), distance_km: km ? Math.round(km * 100) / 100 : null, distance_unit: km ? unit : null,
      met, intensity: ['easy', 'moderate', 'hard', 'vigorous'].includes(a.intensity) ? a.intensity : 'moderate', kcal_entered: kcalIn, kcal_used: Math.round(kcalIn || est), notes: 'Logged by the coach', sets };
    S.workouts.push(w);
    return { ops: [{ t: 'add', coll: 'workouts', ids: [w.id] }], lines: [`${label || act.short} · ${w.duration_min} min${km ? ` · ${fmtDist(km, unit)}` : ''} · ${fmt(w.kcal_used)} kcal${kcalIn ? '' : ' (estimated)'}${onDay(k)}`] };
  },
  log_weight(a, ctx) {
    const kg = posNum(a.weight_kg, 350);
    if (!kg || kg < 25) return { error: 'I couldn’t read a weight there. Tell me the number and I’ll log it.' };
    const k = actDate(a.date), ts = tsAt(k, a.time || (k !== todayKey() ? '07:30' : null));
    const rec = { ts, source: ctx.photoId ? 'screenshot' : 'chat', weight_kg: Math.round(kg * 100) / 100 };
    for (const [key] of SCALE_METRICS) if (key !== 'weight_kg') { const v = num(a[key]); if (v > 0 && v < 5000) rec[key] = v; }
    const t = new Date(ts).getTime(), dupI = S.weigh_ins.findIndex(w => Math.abs(new Date(w.ts).getTime() - t) < 60000), prev = dupI >= 0 ? { ...S.weigh_ins[dupI] } : null;
    const { rec: r } = addWeighIn(rec);
    const extra = Object.keys(rec).filter(x => !['ts', 'source', 'weight_kg', 'body_fat_pct'].includes(x)).length;
    return { ops: [{ t: 'weigh', id: r.id, prev }], lines: [`Weight ${fmtW(kg)} ${wu()}${rec.body_fat_pct ? ` · body fat ${fmt1(rec.body_fat_pct)}%` : ''}${extra ? ` · +${extra} scale numbers` : ''}${r.comparable === false ? ' · not a morning reading' : ''}${onDay(k)}`] };
  },
  log_measurement(a, ctx) {
    const rec = { photo_ids: ctx.photoId && a.with_photo ? [ctx.photoId] : [] };
    for (const [key] of MEASURES) { const v = posNum(a[key], 300); rec[key] = v ? r1(v) : null; }
    if (!MEASURES.some(([key]) => rec[key] != null)) return null;
    const k = actDate(a.date), m = { id: uid(), ts: tsFor(k), ...rec };
    S.measurements.push(m);
    return { ops: [{ t: 'add', coll: 'measurements', ids: [m.id] }], lines: [MEASURES.filter(([key]) => rec[key] != null).map(([key, l]) => `${l.split(' ')[0]} ${fmt1(rec[key])} cm`).join(' · ') + onDay(k)] };
  },
  log_day(a) {
    const k = actDate(a.date), h = S.daily_habits.find(x => x.date === k), prev = h ? { ...h } : null, rec = habitRec(k), lines = [];
    const steps = posNum(a.steps, 100000), sleep = posNum(a.sleep_h ?? a.sleep_hours, 24), hun = posNum(a.hunger_1to5, 5), en = posNum(a.energy_1to5, 5);
    if (steps) { rec.steps = Math.round(steps); lines.push(`Steps ${fmt(steps)}`); }
    if (sleep) { rec.sleep_hours = r1(sleep); lines.push(`Sleep ${r1(sleep)} h`); }
    if (hun) { rec.hunger_1to5 = Math.round(hun); lines.push(`Hunger ${Math.round(hun)}/5`); }
    if (en) { rec.energy_1to5 = Math.round(en); lines.push(`Energy ${Math.round(en)}/5`); }
    if (a.notes) { rec.notes = String(a.notes).slice(0, 300); lines.push('Note saved'); }
    if (!lines.length) { if (!prev) S.daily_habits = S.daily_habits.filter(x => x !== rec); return null; }
    return { ops: [{ t: 'habit', date: k, prev }], lines: [lines.join(' · ') + onDay(k)] };
  },
  delete_entry(a) {
    const kind = a.kind === 'workout' ? 'workouts' : a.kind === 'weight' ? 'weigh_ins' : a.kind === 'measurement' ? 'measurements' : 'food_entries';
    const nameOf = x => kind === 'food_entries' ? x.name : kind === 'workouts' ? (x.label || ACTIVITIES.find(y => y.id === x.activity)?.short || x.activity || '') : 'weight';
    const hit = findEntry(kind, kind === 'weigh_ins' || kind === 'measurements' ? '' : a.name, a.date, nameOf);
    if (!hit) return { error: `I couldn’t find ${a.name ? `“${a.name}”` : 'that entry'} to remove.` };
    const index = S[kind].indexOf(hit); S[kind].splice(index, 1);
    const what = kind === 'food_entries' ? `${hit.name} (${fmt(hit.kcal)} kcal)` : kind === 'workouts' ? `${nameOf(hit)} (${hit.duration_min} min)` : kind === 'weigh_ins' ? `weigh-in ${fmtW(hit.weight_kg)} ${wu()}` : 'measurement';
    return { ops: [{ t: 'del', coll: kind, item: hit, index }], lines: [`Removed ${what}${onDay(dayOf(hit.ts))}`] };
  },
  edit_food(a) {
    const hit = findEntry('food_entries', a.name, a.date, x => x.name);
    if (!hit) return { error: `I couldn’t find “${a.name || 'that food'}” to change.` };
    const prev = { name: hit.name, kcal: hit.kcal, protein_g: hit.protein_g, carbs_g: hit.carbs_g, fat_g: hit.fat_g, meal: hit.meal };
    const kc = posNum(a.kcal, 5000), p = num(a.protein_g);
    if (kc) hit.kcal = Math.round(kc);
    if (p >= 0) hit.protein_g = r1(p);
    if (num(a.carbs_g) >= 0) hit.carbs_g = r1(num(a.carbs_g));
    if (num(a.fat_g) >= 0) hit.fat_g = r1(num(a.fat_g));
    if (MEALS.some(m => m[0] === a.meal)) hit.meal = a.meal;
    if (a.new_name) hit.name = cap1(String(a.new_name).slice(0, 80));
    return { ops: [{ t: 'edit', coll: 'food_entries', id: hit.id, prev }], lines: [`Changed ${prev.name}: ${fmt(hit.kcal)} kcal${hit.protein_g ? ` · ${Math.round(hit.protein_g)} g protein` : ''}${hit.meal !== prev.meal ? ` · ${mealName(hit.meal)}` : ''}`] };
  },
  set_goals(a) {
    const raw = { ...a }; delete raw.type;
    const res = applyGoalChanges(raw, 'chat');
    return { ops: res.applied.length ? [{ t: 'goal', gid: res.id }] : [], lines: describeChanges(res.applied), error: res.errors.join(' ') || null };
  },
  set_profile(a) {
    const u = S.user, prev = { user: { name: u.name, age: u.age, sex: u.sex, height_cm: u.height_cm, activity: u.activity, units: u.units }, prefs: { ...u.prefs }, mode: S.settings.mode }, lines = [];
    if (a.name) { u.name = String(a.name).trim().slice(0, 40); lines.push(`Name: ${u.name}`); }
    const age = posNum(a.age, 100); if (age >= 14) { u.age = Math.round(age); lines.push(`Age ${u.age}`); }
    if (a.sex === 'm' || a.sex === 'f') { u.sex = a.sex; lines.push(`Sex: ${a.sex === 'f' ? 'female' : 'male'}`); }
    const h = posNum(a.height_cm, 230); if (h >= 120) { u.height_cm = Math.round(h); lines.push(`Height ${u.height_cm} cm`); }
    const act = ACTIVITY_LEVELS[a.activity] || (num(a.activity) >= 1.1 && num(a.activity) <= 1.9 ? num(a.activity) : null);
    if (act) { u.activity = act; lines.push(`Daily activity ×${act}`); }
    if (a.units === 'kg' || a.units === 'lb') { u.units = a.units; lines.push(`Units: ${a.units}`); }
    for (const key of PREF_KEYS) if (a[key] !== undefined && a[key] !== null) {
      const v = typeof DEFAULT_PREFS[key] === 'boolean' ? !!a[key] : key === 'tone' ? (['fun', 'calm', 'blunt'].includes(a[key]) ? a[key] : null) : String(a[key]).slice(0, 400);
      if (v === null) continue;
      u.prefs[key] = v; lines.push(`${cap1(key.replace(/_/g, ' '))}: ${typeof v === 'boolean' ? (v ? 'yes' : 'no') : v || 'none'}`);
      if (key === 'tone') S.settings.mode = v === 'blunt' ? 'bot' : 'normal';
    }
    return lines.length ? { ops: [{ t: 'profile', prev }], lines } : null;
  },
  open_screen(a) { const s = SCREENS[String(a.screen || '').toLowerCase()]; return s ? { screen: s } : null; },
  save_progress_photo(a, ctx) {
    if (!ctx.photoId) return null;
    const m = { id: uid(), ts: tsFor(todayKey()), photo_ids: [ctx.photoId] };
    for (const [key] of MEASURES) m[key] = null;
    S.measurements.push(m);
    return { ops: [{ t: 'add', coll: 'measurements', ids: [m.id] }], lines: ['Saved as a progress photo (Body page)'] };
  },
};

/* Apply a list of actions from one coach reply. Returns lines for the card, any problems, a screen to open, and the undo id. */
function applyActions(list, ctx = {}) {
  const ops = [], lines = [], errors = []; let screen = null;
  for (const a of (Array.isArray(list) ? list : []).slice(0, 12)) {
    const fn = a && typeof a === 'object' && ACTIONS[a.type]; if (!fn) continue;
    try {
      const r = fn(a, ctx); if (!r) continue;
      if (r.error) errors.push(r.error);
      if (r.ops) ops.push(...r.ops);
      if (r.lines) lines.push(...r.lines);
      if (r.screen) screen = r.screen;
    } catch (e) { errors.push('Something went wrong with that one. Try saying it a different way.'); }
  }
  let id = null;
  if (ops.length) { id = uid(); S.action_log.push({ id, ts: new Date().toISOString(), ops }); if (S.action_log.length > 80) S.action_log = S.action_log.slice(-80); }
  save();
  return { id, lines, errors, screen };
}
function undoAction(id) {
  const i = S.action_log.findIndex(x => x.id === id); if (i < 0) return false;
  for (const op of [...S.action_log[i].ops].reverse()) {
    if (op.t === 'add') S[op.coll] = S[op.coll].filter(x => !op.ids.includes(x.id));
    else if (op.t === 'del') S[op.coll].splice(Math.min(op.index, S[op.coll].length), 0, op.item);
    else if (op.t === 'edit') { const x = S[op.coll].find(y => y.id === op.id); if (x) Object.assign(x, op.prev); }
    else if (op.t === 'weigh') { const j = S.weigh_ins.findIndex(w => w.id === op.id); if (op.prev) { if (j >= 0) S.weigh_ins[j] = op.prev; } else if (j >= 0) S.weigh_ins.splice(j, 1); }
    else if (op.t === 'habit') { const j = S.daily_habits.findIndex(h => h.date === op.date); if (op.prev) { if (j >= 0) S.daily_habits[j] = op.prev; else S.daily_habits.push(op.prev); } else if (j >= 0) S.daily_habits.splice(j, 1); }
    else if (op.t === 'goal') undoGoalChange(op.gid);
    else if (op.t === 'profile') { Object.assign(S.user, op.prev.user); S.user.prefs = op.prev.prefs; S.settings.mode = op.prev.mode; }
  }
  S.action_log.splice(i, 1); save();
  return true;
}

/* ---------- AI onboarding: turn what the coach learned into a profile and a plan ---------- */
function bmrOf(sex, kg, cm, age) { return 10 * kg + 6.25 * cm - 5 * age + (sex === 'f' ? -161 : 5); }
function exercisePerDay(kg, cardioMin, liftDays) { return (cardioMin || 0) * 5.5 * kg / 60 * 0.9 + (liftDays || 0) / 7 * 45 * 3.5 * kg / 60; }
function completeOnboarding(a) {
  const age = posNum(a.age, 100), h = posNum(a.height_cm, 230), w = posNum(a.weight_kg, 350), sex = a.sex === 'f' ? 'f' : a.sex === 'm' ? 'm' : null;
  const missing = [!a.name && 'first name', !(age >= 14) && 'age', !sex && 'sex', !(h >= 120) && 'height', !(w >= 30) && 'current weight'].filter(Boolean);
  if (missing.length) return { error: `I still need your ${missing.join(', ')} to build the plan.` };
  let focus = normFocus(a.focus) || 'recomp';
  const careful = age < 18 || a.pregnant === true || a.breastfeeding === true;
  if (careful) focus = 'maintain';
  const floor = sex === 'f' ? 1200 : 1500, activity = ACTIVITY_LEVELS[a.activity] || (num(a.activity) >= 1.1 && num(a.activity) <= 1.9 ? num(a.activity) : 1.2);
  const cardio = clamp(Math.round(num(a.cardio_min_per_day) >= 0 ? num(a.cardio_min_per_day) : 30), 0, 180), lift = clamp(Math.round(num(a.lifting_per_week) >= 0 ? num(a.lifting_per_week) : (focus === 'lose' || focus === 'maintain' ? 2 : 3)), 0, 7);
  const goalW = posNum(a.goal_weight_kg, 300) || Math.round(w * { lose: 0.93, recomp: 0.97, build: 1.04, maintain: 1 }[focus] * 10) / 10;
  const prefs = { ...DEFAULT_PREFS };
  for (const key of PREF_KEYS) if (a[key] !== undefined && a[key] !== null) prefs[key] = typeof DEFAULT_PREFS[key] === 'boolean' ? !!a[key] : key === 'tone' ? (['fun', 'calm', 'blunt'].includes(a[key]) ? a[key] : 'fun') : String(a[key]).slice(0, 400);
  S.user = normalize({ user: { name: String(a.name).trim().slice(0, 40), age: Math.round(age), sex, height_cm: Math.round(h), units: a.units === 'lb' ? 'lb' : 'kg', activity, halal: !!prefs.halal, start_date: todayKey(), prefs,
    targets: { ...DEFAULT_TARGETS, kcal_floor: floor, cardio_min_per_day: cardio, lifting_per_week: lift, steps: clamp(Math.round(num(a.steps) || 8000), 2000, 30000), sleep_h: clamp(num(a.sleep_h) || 7.5, 5, 10) },
    goals: { focus, areas: normAreas(a.areas).length ? normAreas(a.areas) : ['Full body'], objective: String(a.objective || '').slice(0, 300), training_plan: String(a.training_plan || '').slice(0, 800),
      start_weight_kg: w, weight_kg: goalW, start_body_fat_pct: posNum(a.body_fat_pct, 70), body_fat_pct: posNum(a.goal_body_fat_pct, 60) || (sex === 'f' ? 23 : 15), waist_cm_max: Math.round(h * 0.5),
      pace_kg_wk: clamp(num(a.pace_kg_wk) || (focus === 'lose' ? 0.5 : 0.3), 0.1, 1), target_date: /^\d{4}-\d{2}-\d{2}$/.test(a.target_date || '') ? a.target_date : null } } }).user;
  if (prefs.tone === 'blunt') S.settings.mode = 'bot';
  addWeighIn({ ts: new Date().toISOString(), weight_kg: w, ...(posNum(a.body_fat_pct, 70) ? { body_fat_pct: num(a.body_fat_pct) } : {}) });
  save();
  // The app's own maths (same formulas the coach uses), then the coach's chosen numbers on top, kept inside the safety limits.
  const ex = exercisePerDay(w, cardio, lift), bmr = bmrOf(sex, w, h, age), maint = bmr * activity + ex;
  const base = suggestTargets(focus, ex);
  let kmin = posNum(a.kcal_min, 6000) || base.kcal_min, kmax = posNum(a.kcal_max, 6000) || (posNum(a.kcal_min, 6000) ? kmin + 200 : base.kcal_max);
  if (kmin > kmax) [kmin, kmax] = [kmax, kmin];
  const notes = [];
  const lowest = careful ? maint - 100 : Math.max(floor, maint - 1000);
  if (kmin < lowest) { kmin = r10(lowest); kmax = Math.max(kmax, kmin + 150); notes.push(careful ? 'Kept at about maintenance for now (safety first).' : `Raised to stay above ${fmt(lowest)} kcal, the safe minimum for you.`); }
  if (kmax > maint + 700) { kmax = r10(maint + 500); kmin = Math.min(kmin, kmax - 150); notes.push('Trimmed so a bulk stays lean.'); }
  let pmin = posNum(a.protein_g_min, 350) || base.protein_g_min, pmax = posNum(a.protein_g_max, 400) || Math.max(pmin + 20, base.protein_g_max);
  pmin = clamp(pmin, Math.round(0.8 * w), Math.round(3 * w)); pmax = Math.max(pmin + 10, Math.min(pmax, Math.round(3.2 * w)));
  Object.assign(S.user.targets, { kcal_min: r10(kmin), kcal_max: r10(kmax), protein_g_min: r5(pmin), protein_g_max: r5(pmax) });
  if (a.medications) { S.meds = { status: String(a.medications).slice(0, 400), review_date: '', show_on_today: false, updated: todayKey() }; S.settings.share_meds_with_ai = true; }
  S.onboard = { ...(S.onboard || {}), done: true, plan: { bmr: Math.round(bmr), maint: Math.round(maint), notes } };
  const n = S.user.name;
  S.chat = [{ role: 'model', ts: new Date().toISOString(), text: noDash(`Welcome in, ${n}! Your plan is set. Here’s how we work together:\n• Send me a photo of anything you eat and I’ll log it\n• Tell me workouts like “walked 40 min” or “ran 3 miles in 35 min, watch says 320 cal”\n• Weigh in most mornings and tell me the number (or send the scale screenshot)\n• Ask me anything, or tell me to change your plan any time`) }];
  save();
  return { ok: true };
}

/* ---------- offline (no AI key) logging from plain sentences ---------- */
function parseLogCommand(text) {
  const s = ' ' + String(text).toLowerCase().replace(/(\d),(\d{3})\b/g, '$1$2') + ' ', out = [];
  if (/\?\s*$/.test(s.trim())) return null;
  const minM = s.match(/(\d+(?:\.\d+)?)\s*(?:min|mins|minutes)\b/), hrM = s.match(/(\d+(?:\.\d+)?)\s*(?:h|hr|hrs|hours?)\b/);
  const kcalM = s.match(/(\d{2,4})\s*(?:k?cal|kcals|calories)\b/), distM = s.match(/(\d+(?:\.\d+)?)\s*(mi|miles?|km|k)\b/);
  if (/\b(ran|run|running|jog|jogged|walked|walk|cycled|biked|bike|rode|swam|swim|hiked|lifted|lifting|gym|workout|hiit|yoga|elliptical|treadmill|played|danced|rowed|burn(ed|t)?)\b/.test(s) && (minM || hrM || kcalM)) {
    const act = (s.match(/\b(ran|run|jog\w*|walk\w*|cycl\w*|bik\w*|swam|swim\w*|hik\w*|lift\w*|hiit|yoga|elliptical|treadmill|danc\w*|row\w*|football|soccer|tennis|basketball|badminton)\b/) || [])[1] || 'workout';
    out.push({ type: 'log_workout', activity: act.replace(/^ran$/, 'run').replace(/^swam$/, 'swim'), duration_min: minM ? +minM[1] : hrM ? +hrM[1] * 60 : null, kcal: kcalM ? +kcalM[1] : null,
      distance: distM ? +distM[1] : null, distance_unit: distM && /^mi/.test(distM[2]) ? 'mi' : 'km', date: /\byesterday\b/.test(s) ? 'yesterday' : null });
  }
  const wM = s.match(/\b(?:weigh(?:ed)?|weight(?: is| was)?|scale (?:says|said)|i'?m now)\s*(?:in at\s*)?(\d{2,3}(?:\.\d)?)\s*(kg|kgs|lb|lbs|pounds)?/);
  if (wM) { const v = +wM[1], lb = wM[2] ? /lb|pound/.test(wM[2]) : isLb(); out.push({ type: 'log_weight', weight_kg: lb ? v / 2.20462 : v, time: /\bmorning\b/.test(s) ? '07:30' : null }); }
  const stM = s.match(/(\d{1,2}(?:\.\d)?)\s*k\s*steps|(\d{3,6})\s*steps/), slM = s.match(/\bslept\s*(?:for\s*)?(\d{1,2}(?:\.\d)?)\s*(?:h|hrs?|hours?)?/);
  if (stM || slM) out.push({ type: 'log_day', steps: stM ? (stM[1] ? +stM[1] * 1000 : +stM[2]) : null, sleep_h: slM ? +slM[1] : null });
  const fM = s.match(/\b(?:i\s+)?(?:ate|had|eaten|log(?:ged)?)\s+(.+?)\s*(?:for (breakfast|lunch|dinner|snack))?\s*$/);
  if (fM && !out.some(x => x.type === 'log_workout')) {
    const items = parseFoodText(fM[1].replace(/\bfor (breakfast|lunch|dinner|snack)\b/, '')).filter(i => i.matched && +i.kcal > 0);
    const meal = (s.match(/\b(breakfast|lunch|dinner|snack)\b/) || [])[1];
    if (items.length) out.push({ type: 'log_food', meal, items: items.map(i => ({ name: i.name, amount: i.label, kcal: Math.round(i.kcal), protein_g: Math.round(i.protein_g || 0) })) });
  }
  return out.length ? out : null;
}
