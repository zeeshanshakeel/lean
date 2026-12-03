'use strict';
/* Goals the user can change any time: on the Goals page, or just by telling the coach.
   Replaces the old fixed "Phase 1 cut, then Phase 2 bulk". Every change is checked, logged and can be undone. */

const FOCUS = {
  lose: { name: 'Lose fat', blurb: 'Steady deficit, keep the muscle' },
  recomp: { name: 'Lose fat + build muscle', blurb: 'Small deficit, high protein, lift 4× a week' },
  build: { name: 'Build muscle', blurb: 'Small surplus, progressive overload' },
  maintain: { name: 'Maintain', blurb: 'Hold weight, keep the habits' },
};
const AREAS = ['Full body', 'Arms', 'Chest', 'Back', 'Shoulders', 'Legs', 'Glutes', 'Core'];
const focusKey = () => FOCUS[S.user?.goals?.focus] ? S.user.goals.focus : 'recomp';
const focusName = (f = focusKey()) => FOCUS[f]?.name || f;

/* Maintenance = learned burn (BMR × activity, adapted to real data) + average workout burn. */
function maintenance(exPerDay) { const c = calc(); return c.base + (exPerDay != null ? exPerDay : c.weekLogged ? sumBy(c.week, 'exUsed') / 7 : 300); }

/* Suggested daily targets for a focus, from today's maintenance and trend weight. Never below the floor. */
function suggestTargets(focus = focusKey(), exPerDay) {
  const m = maintenance(exPerDay), w = calc().trend || 75, fl = T().kcal_floor;
  const kc = { lose: [-600, -400], recomp: [-350, -150], build: [200, 300], maintain: [-100, 100] }[focus] || [-350, -150];
  const pr = { lose: [1.6, 1.8], recomp: [1.8, 2.2], build: [1.7, 2.0], maintain: [1.6, 1.8] }[focus] || [1.8, 2.2];
  const kmin = Math.max(fl, r10(m + kc[0])), kmax = Math.max(kmin + 100, r10(m + kc[1]));
  return { kcal_min: kmin, kcal_max: kmax, protein_g_min: r5(pr[0] * w), protein_g_max: r5(pr[1] * w), lifting_per_week: { lose: 3, recomp: 4, build: 4, maintain: 3 }[focus] || 4 };
}

/* Everything that can be changed, with safe ranges. at: t = daily targets, g = goals. w = shown in the weight unit. */
const GOAL_FIELDS = {
  focus: { at: 'g', label: 'Focus', kind: 'focus' },
  areas: { at: 'g', label: 'Focus areas', kind: 'areas' },
  objective: { at: 'g', label: 'Objective', kind: 'text' },
  training_plan: { at: 'g', label: 'Training plan', kind: 'text', max: 800 },
  kcal_min: { at: 't', label: 'Calories min', min: 800, max: 6000, unit: 'kcal' },
  kcal_max: { at: 't', label: 'Calories max', min: 800, max: 6000, unit: 'kcal' },
  kcal_floor: { at: 't', label: 'Calorie floor', min: 1200, max: 3000, unit: 'kcal', pageOnly: true },
  protein_g_min: { at: 't', label: 'Protein min', min: 30, max: 350, unit: 'g' },
  protein_g_max: { at: 't', label: 'Protein max', min: 30, max: 400, unit: 'g' },
  cardio_min_per_day: { at: 't', label: 'Cardio', min: 0, max: 300, unit: 'min a day' },
  lifting_per_week: { at: 't', label: 'Lifting', min: 0, max: 7, unit: 'days a week' },
  steps: { at: 't', label: 'Steps', min: 0, max: 50000, unit: '' },
  sleep_h: { at: 't', label: 'Sleep', min: 4, max: 12, unit: 'h', dec: true },
  weight_kg: { at: 'g', label: 'Goal weight', min: 35, max: 250, w: true },
  body_fat_pct: { at: 'g', label: 'Goal body fat', min: 3, max: 50, unit: '%', dec: true },
  waist_cm_max: { at: 'g', label: 'Waist goal', min: 50, max: 160, unit: 'cm', dec: true },
  muscle_mass_kg: { at: 'g', label: 'Muscle goal', min: 20, max: 120, w: true },
  pace_kg_wk: { at: 'g', label: 'Pace', min: 0, max: 1.5, unit: 'kg a week', dec: true },
  start_weight_kg: { at: 'g', label: 'Start weight', min: 35, max: 300, w: true },
  start_body_fat_pct: { at: 'g', label: 'Start body fat', min: 3, max: 60, unit: '%', dec: true },
  target_date: { at: 'g', label: 'Target date', kind: 'date' },
};

function normFocus(v) {
  const s = String(v ?? '').toLowerCase().trim();
  if (FOCUS[s]) return s;
  if (/recomp|both|same time|(lose|losing|cut|burn).*(build|gain|muscle)|(build|gain|muscle).*(lose|losing|fat)/.test(s)) return 'recomp';
  if (/bulk|build|gain|muscle|mass|size/.test(s)) return 'build';
  if (/cut|lose|loss|fat|shred|slim|lean/.test(s)) return 'lose';
  if (/maint|hold|keep/.test(s)) return 'maintain';
  return null;
}
const AREA_WORDS = [[/full|whole|total|everything|all over/, 'Full body'], [/arm|bicep|tricep|forearm/, 'Arms'], [/chest|pec/, 'Chest'], [/back|lat\b|lats/, 'Back'],
  [/shoulder|delt/, 'Shoulders'], [/leg|quad|hamstring|calf|calves/, 'Legs'], [/glute|butt|booty/, 'Glutes'], [/core|abs?\b|stomach|oblique/, 'Core']];
function normAreas(v) {
  const parts = (Array.isArray(v) ? v : String(v ?? '').split(/,|\/|&|\band\b|\bplus\b/)).map(x => String(x).trim()).filter(Boolean);
  const out = [];
  for (const p of parts) {
    const low = p.toLowerCase(), hit = AREA_WORDS.find(([re]) => re.test(low));
    const name = hit ? hit[1] : p.length <= 24 ? p.replace(/^\w/, c => c.toUpperCase()) : null;
    if (name && !out.includes(name)) out.push(name);
  }
  return out.slice(0, 8);
}

/* Apply a set of changes. source: 'chat' | 'page'. strict = all-or-nothing (forms).
   Returns { applied: [{k, from, to}], errors: [...], id } and logs it so it can be undone. */
function applyGoalChanges(raw, source = 'chat', strict = false) {
  const u = S.user; if (!u || !raw || typeof raw !== 'object') return { applied: [], errors: [] };
  const t0 = { ...u.targets }, g0 = { ...u.goals, areas: [...(u.goals.areas || [])] };
  const t = { ...t0 }, g = { ...g0, areas: [...g0.areas] }, errors = [];
  for (const [k, rv] of Object.entries(raw)) {
    const f = GOAL_FIELDS[k]; if (!f) continue;
    const box = f.at === 't' ? t : g;
    if (f.pageOnly && source !== 'page') { if (num(rv) !== t0[k]) errors.push('The calorie floor is a safety line. You can change it yourself on the Goals page.'); continue; }
    if (f.kind === 'focus') { const v = normFocus(rv); if (v) box[k] = v; else errors.push(`I didn’t recognise the focus “${rv}”.`); continue; }
    if (f.kind === 'areas') { const v = normAreas(rv); if (v.length) box[k] = v; continue; }
    if (f.kind === 'text') { box[k] = String(rv ?? '').trim().slice(0, f.max || 300); continue; }
    if (f.kind === 'date') {
      if (rv == null || rv === '') { box[k] = null; continue; }
      const s = String(rv).slice(0, 10);
      if (/^\d{4}-\d{2}-\d{2}$/.test(s) && !isNaN(parseKey(s))) box[k] = s; else errors.push('Target date should look like 2027-03-01.');
      continue;
    }
    if ((rv == null || rv === '') && f.at === 'g') { box[k] = null; continue; }
    if (rv == null || rv === '') continue;
    const v = num(rv);
    if (isNaN(v) || v < f.min || v > f.max) { errors.push(`${f.label} should be between ${fmt(f.min)} and ${fmt(f.max)}${f.unit ? ' ' + f.unit : f.w ? ' kg' : ''}.`); continue; }
    box[k] = f.dec || f.w ? Math.round(v * 100) / 100 : Math.round(v);
  }
  // Switching focus from the chat without numbers: the app fills in the suggested targets itself (so they're always exact).
  const NUM_T = ['kcal_min', 'kcal_max', 'protein_g_min', 'protein_g_max', 'lifting_per_week'];
  if (source !== 'page' && g.focus !== g0.focus && !NUM_T.some(k => k in raw)) Object.assign(t, suggestTargets(g.focus));
  // A new focus with an old goal weight pointing the wrong way (e.g. "build" but goal below today's weight): point it the right way.
  if (source !== 'page' && g.focus !== g0.focus && !('weight_kg' in raw)) {
    const now = calc().trend, f = { build: 1.04, lose: 0.94, recomp: 0.97, maintain: 1 }[g.focus];
    if ((g.focus === 'build' && !(g.weight_kg > now)) || ((g.focus === 'lose' || g.focus === 'recomp') && !(g.weight_kg < now)) || g.focus === 'maintain') g.weight_kg = Math.round(now * f * 10) / 10;
  }
  // Keep calorie and protein ranges sensible. One number = the top of the range, same width as before.
  const kw = Math.max(100, (t0.kcal_max - t0.kcal_min) || 200), pw = Math.max(10, (t0.protein_g_max - t0.protein_g_min) || 20);
  if ('kcal_max' in raw && !('kcal_min' in raw) && t.kcal_max !== t0.kcal_max) t.kcal_min = t.kcal_max - kw;
  if ('kcal_min' in raw && !('kcal_max' in raw) && t.kcal_min !== t0.kcal_min) t.kcal_max = t.kcal_min + kw;
  if (t.kcal_min > t.kcal_max) [t.kcal_min, t.kcal_max] = [t.kcal_max, t.kcal_min];
  if (t.kcal_max < t.kcal_floor) { errors.push(`That’s under your floor of ${fmt(t.kcal_floor)} kcal. Going that low costs muscle and makes hunger worse, so I kept your calories as they were.`); t.kcal_min = t0.kcal_min; t.kcal_max = t0.kcal_max; }
  else if (t.kcal_min < t.kcal_floor) t.kcal_min = t.kcal_floor;
  if ('protein_g_max' in raw && !('protein_g_min' in raw) && t.protein_g_max !== t0.protein_g_max) t.protein_g_min = t.protein_g_max - pw;
  if ('protein_g_min' in raw && !('protein_g_max' in raw) && t.protein_g_min !== t0.protein_g_min) t.protein_g_max = t.protein_g_min + pw;
  if (t.protein_g_min > t.protein_g_max) [t.protein_g_min, t.protein_g_max] = [t.protein_g_max, t.protein_g_min];
  if (strict && errors.length) return { applied: [], errors };

  const applied = [];
  for (const [k, f] of Object.entries(GOAL_FIELDS)) {
    const a = (f.at === 't' ? t0 : g0)[k], b = (f.at === 't' ? t : g)[k];
    if (JSON.stringify(a ?? null) !== JSON.stringify(b ?? null)) applied.push({ k, from: a ?? null, to: b ?? null });
  }
  if (!applied.length) return { applied, errors };
  u.targets = t; u.goals = g;
  const id = uid();
  S.goal_log.push({ id, ts: new Date().toISOString(), source, changes: applied });
  if (S.goal_log.length > 60) S.goal_log = S.goal_log.slice(-60);
  save();
  return { applied, errors, id };
}
function undoGoalChange(id) {
  const i = S.goal_log.findIndex(x => x.id === id); if (i < 0) return false;
  for (const c of S.goal_log[i].changes) { const f = GOAL_FIELDS[c.k]; if (f) (f.at === 't' ? S.user.targets : S.user.goals)[c.k] = c.from; }
  S.goal_log.splice(i, 1); save();
  return true;
}

/* Human-readable lines: "Calories 1,800–2,000 → 2,000–2,200 kcal". */
function goalVal(k, v) {
  const f = GOAL_FIELDS[k];
  if (v == null || v === '' || (Array.isArray(v) && !v.length)) return 'none';
  if (f.kind === 'focus') return focusName(v);
  if (f.kind === 'areas') return v.join(', ');
  if (f.kind === 'text') { const one = String(v).replace(/\s*\n\s*/g, ' · '); return `“${one.length > 70 ? one.slice(0, 70) + '…' : one}”`; }
  if (f.kind === 'date') return dateLabel(v, { month: 'short', day: 'numeric', year: 'numeric' });
  if (f.w) return `${fmtW(v)} ${wu()}`;
  return `${f.dec ? (+v).toFixed(1).replace(/\.0$/, '') : fmt(v)}${f.unit ? ' ' + f.unit : ''}`;
}
function describeChanges(applied) {
  const m = Object.fromEntries(applied.map(a => [a.k, a])), out = [], done = new Set();
  const range = (lo, hi, label, unit) => {
    if (!m[lo] && !m[hi]) return;
    const cur = S.user.targets;
    const a0 = m[lo] ? m[lo].from : cur[lo], b0 = m[hi] ? m[hi].from : cur[hi], a1 = m[lo] ? m[lo].to : cur[lo], b1 = m[hi] ? m[hi].to : cur[hi];
    out.push(`${label} ${fmt(a0)}–${fmt(b0)} → ${fmt(a1)}–${fmt(b1)} ${unit}`); done.add(lo); done.add(hi);
  };
  range('kcal_min', 'kcal_max', 'Calories', 'kcal');
  range('protein_g_min', 'protein_g_max', 'Protein', 'g');
  for (const a of applied) if (!done.has(a.k)) {
    const f = GOAL_FIELDS[a.k];
    out.push(f.kind === 'text' || f.kind === 'areas' ? `${f.label}: ${goalVal(a.k, a.to)}` : `${f.label} ${goalVal(a.k, a.from)} → ${goalVal(a.k, a.to)}`);
  }
  return out;
}

/* Offline (no AI key) commands like "set calories to 2200", "protein 150", "switch to recomp", "focus on arms and chest". */
function parseGoalCommand(text) {
  const s = ' ' + String(text).toLowerCase().replace(/(\d),(\d{3})\b/g, '$1$2').replace(/[’']/g, '') + ' ';
  if (/\?\s*$/.test(s.trim()) && !/\b(can you|could you|please)\b/.test(s)) return null; // questions aren't commands
  const verb = /\b(set|change|make|update|raise|increase|lower|reduce|drop|bump|move|adjust|put|switch|target|use|go)\b/.test(s);
  const out = {};
  let m;
  if (verb) {
    if ((m = s.match(/\b(?:calorie|calories|kcal|cals?)\b(?:\s+(?:target|goal|intake|limit|range|budget))?\s*(?:to|at|=|:|of|around|is)?\s*(\d{3,4})(?:\s*(?:-|–|to)\s*(\d{3,4}))?/)) || (m = s.match(/\b(\d{3,4})(?:\s*(?:-|–|to)\s*(\d{3,4}))?\s*(?:kcal|calories|cals?)\b/))) {
      const a = +m[1], b = m[2] ? +m[2] : null;
      if (b) { out.kcal_min = Math.min(a, b); out.kcal_max = Math.max(a, b); } else out.kcal_max = a;
    }
    if ((m = s.match(/\bprotein\b(?:\s+(?:target|goal))?\s*(?:to|at|=|:|of|around|is)?\s*(\d{2,3})(?:\s*(?:-|–|to)\s*(\d{2,3}))?/)) || (m = s.match(/\b(\d{2,3})(?:\s*(?:-|–|to)\s*(\d{2,3}))?\s*g(?:rams?)?\s+(?:of\s+)?protein\b/))) {
      const a = +m[1], b = m[2] ? +m[2] : null;
      if (b) { out.protein_g_min = Math.min(a, b); out.protein_g_max = Math.max(a, b); } else out.protein_g_min = a;
    }
    if ((m = s.match(/\bcardio\b[^\d]{0,20}(\d{1,3})\b/))) out.cardio_min_per_day = +m[1];
    if ((m = s.match(/\b(?:lift(?:ing)?|gym|weights|strength|train(?:ing)?|workouts?)\b[^\d]{0,20}(\d)\s*(?:x|times|days|sessions)/)) || (m = s.match(/\b(\d)\s*(?:x|times|days)\s*(?:a|per)\s*week\b[^.]{0,20}\b(?:lift|gym|weights|train)/))) out.lifting_per_week = +m[1];
    if ((m = s.match(/\bsteps?\b[^\d]{0,15}(\d{1,2}(?:\.\d)?)\s*k\b/))) out.steps = Math.round(+m[1] * 1000);
    else if ((m = s.match(/\bsteps?\b[^\d]{0,15}(\d{4,5})\b/)) || (m = s.match(/\b(\d{4,5})\s*steps\b/))) out.steps = +m[1];
    if ((m = s.match(/\bsleep\b[^\d]{0,15}(\d{1,2}(?:\.\d)?)\b/))) out.sleep_h = +m[1];
    if ((m = s.match(/\b(?:goal|target)\s+weight\b[^\d]{0,12}(\d{2,3}(?:\.\d)?)/)) || (m = s.match(/\bweight\s+(?:goal|target)\b[^\d]{0,12}(\d{2,3}(?:\.\d)?)/))) out.weight_kg = Math.round(fromDisp(+m[1]) * 10) / 10;
    if ((m = s.match(/\b(?:body\s*fat|bf)\b[^\d]{0,20}(\d{1,2}(?:\.\d)?)/))) out.body_fat_pct = +m[1];
    if ((m = s.match(/\bwaist\b[^\d]{0,20}(\d{2,3}(?:\.\d)?)/))) out.waist_cm_max = +m[1];
  }
  // Focus: needs a clear "switch / change / set ... to" or "<focus> mode".
  const focusIntent = /\b(switch|change|set|move|go|update|start)\b[^.]{0,40}\b(to|into|on|my goal|my focus|my plan)\b|\b(recomp|bulk|cut|maintenance)\s+mode\b|\bfocus\s*(is|=|:)|\bgoal\s*(is|=|:)\s/.test(s);
  const hits = (s.match(/\b(recomp\w*|bulk\w*|cut|cutting|lose fat|losing fat|fat loss|lose weight|losing weight|build(?:ing)? muscle|gain(?:ing)? muscle|maintain\w*|maintenance|both)\b/g) || []).join(' ');
  if (hits) {
    const f = normFocus(hits);
    // "I want to lose fat and build muscle at the same time" is clear enough on its own; other wishes need a switch word.
    if (f && (focusIntent || (f === 'recomp' && /\b(want|wanna|like to|lets|trying|plan)\b/.test(s)))) out.focus = f;
  }
  // Areas: "focus on arms and chest", "train my back more".
  if ((m = s.match(/\b(?:focus|work|train|target|prioriti[sz]e|grow|build)\w*\s+(?:on\s+)?(?:my\s+)?([a-z ,&/]+)/))) {
    const a = normAreas(m[1].replace(/\b(more|too|also|please|muscles?|the|first|and)\b/g, ' , ').split(',').map(x => x.trim()).filter(x => AREA_WORDS.some(([re]) => re.test(x))));
    if (a.length) { out.areas = a; if (out.focus && !/\b(switch|change|set)\b[^.]*\b(to|into)\b/.test(s)) delete out.focus; }
  }
  return Object.keys(out).length ? out : null;
}
