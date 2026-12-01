'use strict';
/* All the maths (memory.md Section 11). */

const KCAL_PER_KG = 7700;
const T = () => S.user.targets;
const G = () => S.user.goals;

function dayStats(k) {
  const f = foodOn(k), w = workoutsOn(k), h = habitOn(k);
  const cardio = w.filter(x => x.type === 'cardio');
  return {
    k, eaten: sumBy(f, 'kcal'), protein: sumBy(f, 'protein_g'), carbs: sumBy(f, 'carbs_g'), fat: sumBy(f, 'fat_g'),
    logged: f.length > 0,
    cardioMin: sumBy(cardio, 'duration_min'), exUsed: sumBy(w, 'kcal_used'), lifting: w.some(x => x.type === 'lifting'),
    steps: h?.steps ?? null, sleep: h?.sleep_hours ?? null, hunger: h?.hunger_1to5 ?? null, energy: h?.energy_1to5 ?? null,
  };
}
function kcalStatus(d) {
  if (!d.logged) return 'none';
  if (d.eaten < T().kcal_floor) return 'low';
  if (d.eaten < T().kcal_min) return 'under';
  return d.eaten <= T().kcal_max ? 'in' : 'over';
}

/* Trend weight: exponentially weighted (alpha ≈ 0.15 a day), gap-aware.
   Uses only comparable (morning) readings when there are any. One reading per day. */
function trendSeries() {
  const all = weighIns(); if (!all.length) return [];
  const comp = all.filter(w => w.comparable !== false);
  const use = comp.length ? comp : all;
  const byDay = new Map();
  for (const w of use) { const k = dayOf(w.ts); if (!byDay.has(k)) byDay.set(k, w.weight_kg); }
  const days = [...byDay.entries()];
  let [prev, t] = days[0];
  const out = [{ k: prev, w: t, t }];
  for (let i = 1; i < days.length; i++) {
    const [k, w] = days[i];
    t += (1 - Math.pow(0.85, Math.max(1, daysBetween(prev, k)))) * (w - t);
    out.push({ k, w, t }); prev = k;
  }
  return out;
}
/* Latest value of a scale metric (average of the last 3 readings smooths hydration noise for body fat). */
function scaleLatest(field, avgN = 1) {
  const ws = weighIns().filter(w => w[field] != null && w[field] !== '');
  const comp = ws.filter(w => w.comparable !== false), use = comp.length ? comp : ws;
  if (!use.length) return null;
  const last = use.slice(-avgN);
  return { value: sumBy(last, field) / last.length, ts: use[use.length - 1].ts, rec: use[use.length - 1] };
}

/* BMR: latest scale value, adjusted ~10 kcal per kg as weight changes (Mifflin slope); formula as a fallback. */
function bmrAt(w) {
  const ref = scaleLatest('bmr_kcal');
  if (ref) return ref.value + 10 * (w - (ref.rec.weight_kg || w));
  const u = S.user; return 10 * w + 6.25 * u.height_cm - 5 * u.age + (u.sex === 'f' ? -161 : 5);
}
/* Starting TDEE = BMR x 1.2 + logged exercise (exercise is added per day). */
const baseAt = (w, off = 0) => bmrAt(w) * (S.user.activity || 1.2) + off;

/* Adaptive TDEE after 14+ days: avg intake − (trend change x 7700 / days). Blended in by confidence. */
function adaptive(ts) {
  const none = { offset: 0, conf: 0 };
  const win = ts.filter(e => e.k >= addDays(todayKey(), -35));
  if (win.length < 2) return none;
  const a = win[0], b = win[win.length - 1], span = daysBetween(a.k, b.k);
  if (span < 14) return none;
  let n = 0, intake = 0, ex = 0;
  for (let k = a.k; k < b.k; k = addDays(k, 1)) { const d = dayStats(k); if (d.logged) { n++; intake += d.eaten; ex += d.exUsed; } }
  if (n < 10) return none;
  intake /= n; ex /= n;
  const tdee = intake - (b.t - a.t) * KCAL_PER_KG / span;
  const formula = baseAt((a.t + b.t) / 2);
  const conf = clamp((n - 9) / 18, 0, 1);
  const off = clamp(tdee - ex - formula, -0.35 * formula, 0.35 * formula);
  return { offset: off * conf, conf, tdee, formula, days: n };
}

/* Actual trend slope over the last 3 weeks (kg/day, negative = losing). */
function trendSlope(ts) {
  const pts = ts.filter(e => e.k >= addDays(todayKey(), -21));
  if (pts.length < 5 || daysBetween(pts[0].k, pts[pts.length - 1].k) < 10) return null;
  const xs = pts.map(p => daysBetween(pts[0].k, p.k)), ys = pts.map(p => p.t);
  const mx = sumBy(xs, x => x) / xs.length, my = sumBy(ys, y => y) / ys.length;
  let nu = 0, de = 0; xs.forEach((x, i) => { nu += (x - mx) * (ys[i] - my); de += (x - mx) ** 2; });
  return de ? nu / de : null;
}

function lastDays(n, includeToday = false) { const tk = todayKey(); return [...Array(n)].map((_, i) => addDays(tk, (includeToday ? 0 : -1) - i)).reverse(); }

function calc() {
  if (_calc) return _calc;
  const u = S.user, g = G(), t = T(), tk = todayKey();
  const ts = trendSeries();
  const trend = ts.length ? ts[ts.length - 1].t : g.start_weight_kg;
  const ad = adaptive(ts);
  const base = baseAt(trend, ad.offset);

  // Last 7 finished days
  const week = lastDays(7).map(dayStats);
  const wl = week.filter(d => d.logged);
  const weekDeficit = sumBy(wl, d => base + d.exUsed - d.eaten);
  const avg = f => wl.length ? sumBy(wl, f) / wl.length : null;

  // Current rate: actual trend → logged deficit → plan
  const slope = trendSlope(ts);
  let rate;
  if (slope != null) rate = { kgWeek: -slope * 7, source: 'trend' };
  else if (wl.length >= 3) rate = { kgWeek: (weekDeficit / wl.length) * 7 / KCAL_PER_KG, source: 'logs' };
  else {
    const pace = g.pace_kg_wk || 0.5, f = g.focus || 'recomp';
    rate = { kgWeek: f === 'build' ? -Math.min(pace, 0.3) : f === 'maintain' ? 0 : f === 'recomp' ? Math.min(pace, 0.35) : pace, source: 'plan' };
  }
  const losing = rate.kgWeek > 0.02, gaining = rate.kgWeek < -0.02;
  // Days until trend weight reaches the goal, in whichever direction the goal is.
  const gap = g.weight_kg ? trend - g.weight_kg : 0;
  const goalDays = !g.weight_kg ? null : Math.abs(gap) < 0.1 ? 0 : gap > 0 ? (losing ? Math.ceil(gap / (rate.kgWeek / 7)) : null) : (gaining ? Math.ceil(-gap / (-rate.kgWeek / 7)) : null);

  const bf = scaleLatest('body_fat_pct', 3), ffm = scaleLatest('fat_free_kg'), muscle = scaleLatest('muscle_mass_kg');
  const waistNow = latestMeasure('waist_cm'), waist0 = firstMeasure('waist_cm');
  const goalFromBF = ffm ? ffm.value / (1 - g.body_fat_pct / 100) : null;
  const bar = (start, goal, cur) => start == null || cur == null || start === goal ? null : clamp((start - cur) / (start - goal), 0, 1);
  const bars = {
    weight: { start: g.start_weight_kg, goal: g.weight_kg, cur: trend, pct: bar(g.start_weight_kg, g.weight_kg, trend) },
    bf: { start: g.start_body_fat_pct, goal: g.body_fat_pct, cur: bf?.value ?? null, pct: bar(g.start_body_fat_pct, g.body_fat_pct, bf?.value) },
    waist: { start: waist0?.waist_cm ?? null, goal: g.waist_cm_max, cur: waistNow?.waist_cm ?? null, pct: waist0 ? (waistNow.waist_cm <= g.waist_cm_max ? 1 : bar(waist0.waist_cm, g.waist_cm_max, waistNow.waist_cm)) : null },
  };
  const whtr = waistNow ? waistNow.waist_cm / u.height_cm : null;

  // Streaks
  const streak = test => { let k = tk; if (!test(dayStats(k))) k = addDays(k, -1); let n = 0; while (test(dayStats(k)) && n < 999) { n++; k = addDays(k, -1); } return n; };
  const cardioStreak = streak(d => d.cardioMin >= t.cardio_min_per_day);
  const logStreak = streak(d => d.logged);

  // Safety checks and nudges
  const alerts = [];
  const y = dayStats(addDays(tk, -1));
  if (y.logged && y.eaten < t.kcal_floor) alerts.push({ id: 'low', tone: 'warn', short: 'Yesterday was under your floor. Eat a bit more today.', text: `Yesterday was ${fmt(y.eaten)} kcal, under ${fmt(t.kcal_floor)}. Too low makes you hungrier and can cost muscle. Eat a bit more today.` });
  const t14 = ts.filter(e => e.k <= addDays(tk, -14)).pop(), t7 = ts.filter(e => e.k <= addDays(tk, -7)).pop();
  if (t14 && t7 && t14.t - t7.t > 1 && t7.t - trend > 1) alerts.push({ id: 'fast', tone: 'warn', short: 'Losing over 1 kg a week. Eat a little more.', text: 'Losing faster than 1 kg a week for 2 weeks. Eat a little more (about 150 to 200 kcal) to protect your muscle.' });
  const ms = weighIns().filter(w => w.muscle_mass_kg != null);
  if (ms.length >= 3) {
    const last = ms[ms.length - 1], old = ms.filter(w => daysBetween(dayOf(w.ts), dayOf(last.ts)) >= 14).pop();
    if (old && old.muscle_mass_kg - last.muscle_mass_kg >= 0.5) alerts.push({ id: 'muscle', tone: 'warn', short: 'Muscle reading dipped. More protein, keep lifting.', text: `Scale muscle mass has dipped over 2+ weeks. Push protein toward ${t.protein_g_max} g and keep lifting heavy-ish. (Scale readings wobble, so no stress.)` });
  }
  if (t14 && Math.abs(t14.t - trend) < 0.2 && daysBetween(ts[0].k, tk) >= 14) {
    const d14 = lastDays(14).map(dayStats);
    const good = d14.filter(d => d.logged && d.eaten <= t.kcal_max + 100).length;
    if (good >= 11 && (g.focus || 'recomp') === 'lose') alerts.push({ id: 'plateau', tone: 'info', short: 'Flat for 2 weeks. Small tweak time.', text: 'Trend hasn’t moved in 2 weeks even with good logging. Small tweak: about 100 to 150 kcal less a day, or 2,000 more steps. Nothing drastic.' });
  }
  const rp = roughPatch(tk);
  if (rp.any) alerts.push({ id: 'ease', tone: 'info', short: `Rough few days (${rp.label}). Ease up a little.`, text: `Rough few days (${rp.label}). ${easeText(rp)}` });
  if (gaining && t7 && t14 && t7.t - t14.t > 0.5 && trend - t7.t > 0.5) alerts.push({ id: 'gainfast', tone: 'info', short: 'Gaining over 0.5 kg a week. Trim about 150 kcal.', text: 'Gaining faster than 0.5 kg a week for 2 weeks. Some of that is fat. Trim about 150 kcal a day.' });
  // Fat-loss goals reached: suggest picking the next focus (the user decides, nothing switches by itself).
  const f0 = g.focus || 'recomp';
  const goalsHit = (f0 === 'lose' || f0 === 'recomp') && bf && g.body_fat_pct && bf.value <= g.body_fat_pct + 0.3 && (!g.waist_cm_max || (waistNow && waistNow.waist_cm < g.waist_cm_max));

  return (_calc = {
    ts, trend, ad, base, bmr: bmrAt(trend), rate, losing, gaining, goalDays, goalDate: goalDays != null ? addDays(tk, goalDays) : null,
    week, weekLogged: wl.length, weekDeficit, weekFat: weekDeficit / KCAL_PER_KG,
    avgKcal: avg('eaten'), avgProtein: avg('protein'), cardioDays: week.filter(d => d.cardioMin >= t.cardio_min_per_day).length,
    liftDays: week.filter(d => d.lifting).length,
    bf, ffm, muscle, waistNow, waist0, goalFromBF, bars, whtr, cardioStreak, logStreak, alerts, goalsHit,
  });
}

/* "What if" simulator: daily intake and exercise → weekly pace and goal date (burn falls as weight falls). */
function simulate(w0, intake, exUsed, off, days = 730) {
  const out = [w0]; let w = w0;
  for (let d = 1; d <= days; d++) { w += (intake - exUsed - baseAt(w, off)) / KCAL_PER_KG; out.push(w); }
  return out;
}

/* Milestones based on memory.md Section 16 timeline + actual trend. */
function milestones() {
  const c = calc(), g = G(), sd = S.user.start_date || todayKey(), tk = todayKey(), since = daysBetween(sd, tk);
  const start = g.start_weight_kg || c.trend, focus = g.focus || 'recomp';
  if (focus === 'maintain' || !g.weight_kg) return [];
  const up = focus === 'build' || g.weight_kg > start;
  const hit = w => c.ts.find(e => up ? e.t >= w : e.t <= w);
  const eta = w => up ? (c.gaining && c.trend < w ? Math.ceil((w - c.trend) / (-c.rate.kgWeek / 7)) : null) : (c.losing && c.trend > w ? Math.ceil((c.trend - w) / (c.rate.kgWeek / 7)) : null);
  const waistDown = c.waist0 && c.waistNow && c.waist0.waist_cm - c.waistNow.waist_cm >= 2;
  const list = up ? [
    { t: 'First kilo up', s: 'Mostly muscle if protein and lifting are on point.', w: start + 1 },
    { t: 'Clothes fit tighter in the arms', s: 'Usually weeks 6 to 8 of steady lifting.', w: start + 2 },
    { t: `Goal: ${fmtW(g.weight_kg, 0)} ${wu()}`, s: '', w: g.weight_kg, goal: true },
  ] : [
    { t: 'Less bloat', s: 'Weeks 1 to 2. Mostly water and less food volume, but you’ll feel lighter.', done: since >= 10 && c.trend < start - 0.3, exp: addDays(sd, 14) },
    { t: 'First real kilo of fat', s: 'Past the day-to-day water swings.', w: start - 1 },
    { t: 'Waist shrinking', s: 'Weeks 4 to 6. The tape moves before the mirror does.', w: start - 2, done: waistDown, exp: addDays(sd, 42) },
    ...(focus === 'recomp' ? [{ t: 'Stronger lifts', s: 'Recomp shows in the mirror and the gym before the scale.', done: false, exp: addDays(sd, 56) }] : []),
    { t: `Goal: ${fmtW(g.weight_kg, 0)} ${wu()}, flatter tond`, s: g.waist_cm_max ? `Waist under ${g.waist_cm_max} cm.` : '', w: g.weight_kg, goal: true },
  ];
  const out = list.map(m => {
    let done = m.done, doneK = null;
    if (m.w != null) { const h = hit(m.w); if (h) { done = true; doneK = h.k; } }
    if (done) return { ...m, done: true, sortK: doneK || '0000', when: doneK ? `Done ${dateLabel(doneK)}` : 'Done' };
    const d = m.w != null ? eta(m.w) : null;
    const k = d != null ? addDays(tk, d) : m.exp;
    return { ...m, done: false, sortK: k || '9999', when: k ? dateLabel(k) : 'Keep going', sub: d != null ? relDays(d) : m.exp ? 'expected' : '' };
  });
  out.sort((a, b) => (a.done === b.done ? 0 : a.done ? -1 : 1) || (a.goal ? 1 : b.goal ? -1 : 0) || (a.sortK < b.sortK ? -1 : a.sortK > b.sortK ? 1 : 0));
  const nx = out.find(m => !m.done); if (nx) nx.next = true;
  return out;
}
