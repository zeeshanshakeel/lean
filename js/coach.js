'use strict';
/* The coach (memory.md Part C, made per-person). Rule-based engine works offline; the AI coach adds full chat, photo reading,
   logging and plan changes when a free Gemini key is set. Always: no em dashes, short and kind, never shaming, calm on health,
   never medication advice, never below the kcal floor. Style (tone, Roman Urdu, faith phrases, diet) comes from each user's prefs. */

const isBot = () => S.settings.mode === 'bot';
const prefs = () => S.user?.prefs || DEFAULT_PREFS;
const uname = () => (S.user?.name || '').trim() || (prefs().roman_urdu && S.user?.sex !== 'f' ? 'bhai' : 'friend');
const lifts = () => ['recomp', 'build'].includes(focusKey());
const pronouns = () => S.user?.sex === 'f' ? 'she/her' : S.user?.sex === 'm' ? 'he/him' : 'they/them';

/* Rule-based coach text follows each person's style: Roman Urdu and faith phrases only if they want them. */
function voice(s) {
  let t = String(s ?? '');
  const p = prefs();
  if (!p.faith_phrases) t = t.replace(/,?\s*\b(Inshallah|Mashallah|Alhamdulillah)\b/g, '');
  if (!p.roman_urdu || S.user?.sex === 'f') t = t.replace(/,\s*bhai\b/g, '').replace(/\bbhai\b/g, uname());
  if (!p.roman_urdu) t = t.replace(/\bShabash\b/g, 'Nice work').replace(/\bEk number day\b/g, 'Top day').replace(/\bKoi baat nahi\b/g, 'No worries').replace(/\bChalo\b/g, 'Okay').replace(/\btond\b/g, 'belly');
  t = t.replace(/[ \t]+([.,!?])/g, '$1').replace(/([.!?])[.!?]+/g, '$1').replace(/^[\s.,!]+/, '');
  return noDash(t);
}

/* Part C §15: watch hunger, energy and sleep, and adjust kindly. Appetite note never names a medication. */
const tapering = () => /taper|stop|reduc|coming off|wean/i.test(S.meds?.status || '');
const appetiteNote = () => tapering()
  ? 'Appetite running high while you come off the medication is expected, and it usually settles over the next few weeks. Not a willpower thing.'
  : 'Higher hunger some days is normal. It passes.';
function roughPatch(endK, n = 3) {
  const ds = [...Array(n)].map((_, i) => dayStats(addDays(endK, -i)));
  const avg = f => { const v = ds.map(d => d[f]).filter(x => x != null); return v.length >= 2 ? sumBy(v, x => x) / v.length : null; };
  const hunger = avg('hunger'), energy = avg('energy'), sleep = avg('sleep');
  const r = { hunger: hunger != null && hunger >= 4, energy: energy != null && energy <= 2, sleep: sleep != null && sleep < 6, avgHunger: hunger, avgEnergy: energy, avgSleep: sleep };
  r.any = r.hunger || r.energy || r.sleep;
  r.label = [r.hunger && 'high hunger', r.energy && 'low energy', r.sleep && 'short sleep'].filter(Boolean).join(', ');
  return r;
}
function easeText(r) {
  const tips = [`Eat near the top of your range (${fmt(T().kcal_max)}) for a few days, don’t push harder.`];
  if (r.hunger) tips.push('Protein and fiber every meal.');
  if (r.energy) tips.push('Easy walks for cardio.');
  if (r.sleep) tips.push('Same bedtime, no caffeine after 2 PM.');
  if (r.hunger) tips.push(tapering() ? 'Higher appetite while coming off the medication is expected. It settles.' : 'Hungry days pass.');
  return tips.join(' ');
}

/* Evening check-in: summary, one win, one thing to adjust tomorrow (memory.md Section 10.6). */
function dailyCheckin(k) {
  const d = dayStats(k), t = T(), bot = isBot();
  const st = kcalStatus(d);
  const lines = [];
  const kcalTxt = { none: 'nothing logged', low: `${fmt(d.eaten)} kcal (too low)`, under: `${fmt(d.eaten)} kcal (a bit under, fine)`, in: `${fmt(d.eaten)} kcal (in the zone)`, over: `${fmt(d.eaten)} kcal (over by ${fmt(d.eaten - t.kcal_max)})` }[st];
  lines.push(`Calories: ${kcalTxt}`);
  lines.push(`Protein: ${Math.round(d.protein)} / ${t.protein_g_min} g`);
  if (t.cardio_min_per_day) lines.push(`Cardio: ${Math.round(d.cardioMin)} / ${t.cardio_min_per_day} min`);
  if (d.steps != null) lines.push(`Steps: ${fmt(d.steps)} / ${fmt(t.steps)}`);
  if (d.lifting) lines.push('Lifting: done');
  const feel = [d.sleep != null && `sleep ${d.sleep} h`, d.hunger != null && `hunger ${d.hunger}/5`, d.energy != null && `energy ${d.energy}/5`].filter(Boolean);
  if (feel.length) lines.push(`How you felt: ${feel.join(', ')}`);

  const wins = [];
  if (st === 'in') wins.push('Calories right in the zone');
  if (d.protein >= t.protein_g_min) wins.push(`Protein hit (${Math.round(d.protein)} g)`);
  if (d.lifting && lifts()) wins.push('Lift done, that’s what builds it');
  if (t.cardio_min_per_day && d.cardioMin >= t.cardio_min_per_day) wins.push(`Full ${t.cardio_min_per_day} min of cardio`);
  if (d.lifting) wins.push('Got a lift in');
  if (d.sleep != null && d.sleep >= 7) wins.push(`Proper sleep (${d.sleep} h)`);
  if (d.energy != null && d.energy >= 4) wins.push('Energy was good');
  if (d.logged && !wins.length) wins.push('You logged it. That alone puts you ahead of most people');
  const win = wins[0] || null;

  const tk = todayKey(), dayWord = k === tk ? 'today' : k === addDays(tk, -1) ? 'yesterday' : `on ${dateLabel(k)}`;
  const rp = roughPatch(k);
  let fix = null;
  if (st === 'none') fix = 'Log as you eat. Snap a photo in the coach chat and I’ll do the rest.';
  else if ((st === 'low' || st === 'under') && k === tk && new Date().getHours() < 19) fix = `${fmt(t.kcal_min - d.eaten)} kcal to go to reach your range${d.protein < t.protein_g_min ? `, and ${Math.round(t.protein_g_min - d.protein)} g protein` : ''}. Build the next meal around protein.`;
  else if (st === 'low') fix = `Eat more. Stay above ${fmt(t.kcal_floor)} kcal, it protects your muscle and keeps hunger sane.`;
  else if (rp.any) fix = `Rough few days (${rp.label}). ${easeText(rp)}`;
  else if (st === 'over') fix = focusKey() === 'build' ? 'A bit over is fine in build mode. Keep it close to the range so it’s mostly muscle.' : 'Protein at breakfast, a fixed portion at dinner, and no late-night snacking. That’s it.';
  else if (d.energy != null && d.energy <= 2) fix = 'Energy was low. Eat toward the top of your range, protein at every meal, keep cardio to easy walks, and an earlier night.';
  else if (d.hunger != null && d.hunger >= 4) fix = `Hunger was high. Load up on protein and fiber (eggs, chicken, daal, veggies). ${appetiteNote()}`;
  else if (d.sleep != null && d.sleep < 6.5) fix = 'Sleep was short. Same bedtime tonight, screens dim the last hour, no caffeine after 2 PM, cardio done a few hours before bed.';
  else if (d.protein < t.protein_g_min - 20) fix = 'Protein first: eggs at breakfast and a shake or yogurt in the afternoon gets you most of the way.';
  else if (t.cardio_min_per_day && d.cardioMin < t.cardio_min_per_day) fix = `Cardio was ${Math.round(d.cardioMin)} min. Split it: two shorter walks still count.`;
  else fix = 'Run it back. Same plan, same energy.';

  if (bot) return { title: `Check-in · ${dateLabel(k)}`, lines, win: win ? `Win: ${win}.` : null, fix: `Fix: ${fix.split('.')[0]}.` };
  const n = uname();
  const open = st === 'in' && d.protein >= t.protein_g_min ? pickStable([`Solid day, ${n}. Mashallah.`, `Shabash ${n}! Numbers on point, Mashallah.`, `Ek number day, ${n}.`], k)
    : st === 'over' ? pickStable([`Alright ${n}, a heavier day. It happens.`, `Koi baat nahi, ${n}. Heavier day, back on it next meal.`], k)
    : st === 'none' ? `Nothing logged ${dayWord}, ${n}. No judgement.`
    : pickStable([`Here’s ${k === tk ? 'your day' : dayWord}, ${n}.`, `Chalo ${n}, quick recap of ${k === tk ? 'today' : dayWord}.`], k);
  return { title: open, lines, win: win ? `Win: ${win}.` : null, fix: `${k === tk ? 'Tomorrow' : 'Today'}: ${fix}` };
}
const checkinText = k => { const ci = dailyCheckin(k); return voice([ci.title, ...ci.lines.map(l => `• ${l}`), ci.win, ci.fix].filter(Boolean).join('\n')); };

/* Sunday review (memory.md Section 10.6). endK is the last day included. */
function weeklyReview(endK) {
  const c = calc(), t = T(), g = G(), bot = isBot(), focus = focusKey();
  const days = [...Array(7)].map((_, i) => addDays(endK, i - 6)).map(dayStats);
  const lg = days.filter(d => d.logged);
  const startTrend = c.ts.filter(e => e.k <= addDays(endK, -7)).pop();
  const endTrend = c.ts.filter(e => e.k <= endK).pop();
  const delta = startTrend && endTrend ? endTrend.t - startTrend.t : null;
  const avgK = lg.length ? sumBy(lg, 'eaten') / lg.length : null, avgP = lg.length ? sumBy(lg, 'protein') / lg.length : null;
  const inRange = lg.filter(d => d.eaten >= t.kcal_floor && d.eaten <= t.kcal_max + 100).length;
  const cardioDays = days.filter(d => d.cardioMin >= t.cardio_min_per_day).length;
  const nLifts = days.filter(d => d.lifting).length;
  const waistM = S.measurements.filter(m => m.waist_cm != null).sort((a, b) => a.ts < b.ts ? -1 : 1);
  const wEnd = waistM.filter(m => dayOf(m.ts) <= endK).pop(), wStart = waistM.filter(m => dayOf(m.ts) <= addDays(endK, -7)).pop();

  const L = [];
  L.push(`Focus: ${focusName(focus)}${(g.areas || []).length ? ` (${g.areas.join(', ')})` : ''}`);
  L.push(delta == null ? 'Trend: need more weigh-ins to compare' : Math.abs(delta) < 0.05 ? `Trend: flat this week (${fmtW(endTrend.t)} ${wu()})` : `Trend: ${delta < 0 ? '−' : '+'}${fmtW(Math.abs(delta), 2)} ${wu()} this week (now ${fmtW(endTrend.t)} ${wu()})`);
  L.push(avgK == null ? 'Calories: not enough logs' : `Avg calories: ${fmt(avgK)} kcal (${inRange}/${lg.length} days on target)`);
  if (avgP != null) L.push(`Avg protein: ${Math.round(avgP)} g (target ${t.protein_g_min} to ${t.protein_g_max})`);
  if (t.cardio_min_per_day) L.push(`Cardio: ${cardioDays}/7 days with ${t.cardio_min_per_day}+ min`);
  L.push(`Lifting: ${nLifts} session${nLifts === 1 ? '' : 's'} (target ${t.lifting_per_week || 3})`);
  if (wEnd) L.push(`Waist: ${fmt1(wEnd.waist_cm)} cm${wStart && wStart !== wEnd ? ` (${wEnd.waist_cm <= wStart.waist_cm ? '−' : '+'}${fmt1(Math.abs(wEnd.waist_cm - wStart.waist_cm))} cm)` : ''}`);
  if (focus !== 'maintain') L.push(c.goalDate ? `Goal date: around ${dateLabel(c.goalDate, { month: 'short', day: 'numeric', year: 'numeric' })}` : 'Goal date: not on pace yet');
  const calPct = Math.round(inRange / 7 * 100), cardPct = Math.round(cardioDays / 7 * 100), club = calPct >= 80 && (!t.cardio_min_per_day || cardPct >= 80);
  L.push(`Consistency: calories ${calPct}%${t.cardio_min_per_day ? `, cardio ${cardPct}%` : ''} of days (goal about 80%)`);
  const rp = roughPatch(endK, 7);
  if (rp.avgHunger != null || rp.avgEnergy != null || rp.avgSleep != null) L.push(`How you felt: ${[rp.avgSleep != null && `sleep ${fmt1(rp.avgSleep)} h`, rp.avgHunger != null && `hunger ${fmt1(rp.avgHunger)}/5`, rp.avgEnergy != null && `energy ${fmt1(rp.avgEnergy)}/5`].filter(Boolean).join(', ')}`);

  const keep = [], change = [];
  if (calPct >= 80) keep.push('Calorie consistency'); else change.push('Get calories on target about 6 of 7 days (that’s the 80%)');
  if (avgP != null && avgP >= t.protein_g_min) keep.push('Protein'); else if (avgP != null) change.push('More protein: eggs, yogurt or a shake daily');
  if (t.cardio_min_per_day) { if (cardPct >= 80) keep.push('Cardio habit'); else change.push(`Cardio on more days (${cardioDays}/7). Two short walks count`); }
  if (nLifts >= (t.lifting_per_week || 3)) keep.push('Lifting'); else change.push(lifts() ? 'Hit every lifting session. In this focus, lifting is what builds the muscle' : 'Get the lifting sessions in, they keep the muscle while the fat goes');
  if (rp.any) change.push(`Recovery (${rp.label}): ${easeText(rp).replace(/\.$/, '')}`);
  for (const a of c.alerts.filter(a => ['plateau', 'fast', 'muscle', 'gainfast'].includes(a.id))) change.push(a.text);

  const head = bot ? `Week ending ${dateLabel(endK)}` : club ? `Week ending ${dateLabel(endK)}: 80% club. Mashallah!` : delta != null && ((focus === 'build' && delta > 0.1) || (focus !== 'build' && delta < -0.2)) ? `Week ending ${dateLabel(endK)}: trend is moving the right way. Alhamdulillah!` : `Week ending ${dateLabel(endK)}. Here’s the honest picture.`;
  let text = `${head}\n\n${L.map(l => `• ${l}`).join('\n')}\n\nKeep: ${keep.length ? keep.join(', ') : 'showing up'}.\nChange:\n${change.length ? change.map(x => `• ${x.replace(/\.+$/, '')}`).join('\n') : '• Nothing big. Run it back'}`;
  if (!bot && delta != null && focus === 'recomp' && Math.abs(delta) < 0.2) text += '\n\nRecomp moves slowly on the scale. Waist, body fat and your lifts tell the real story.';
  else if (!bot && delta != null && focus === 'lose' && delta > -0.1) text += '\n\nBelly fat comes off last, so slow weeks are normal. Trend over the mirror.';
  if (c.goalsHit) text += '\n\nYour fat-loss goals are hit. Tell me what’s next: build muscle, keep recomping, or maintain.';
  return voice(text);
}

/* Food ideas to fill the rest of the day (simple, lactose-aware). */
function mealIdeas(remK, remP) {
  if (remK < 120) return [{ name: 'You’re basically done for today', kcal: 0, p: 0, note: 'Water or unsweetened tea if you want something' }];
  const pool = MEAL_IDEAS.filter(m => m.kcal <= remK + 60).map(m => ({ ...m, score: (remP > 25 ? m.p / m.kcal * 3 : 0) + m.kcal / Math.max(remK, 200) }));
  pool.sort((a, b) => b.score - a.score);
  return pool.slice(0, 3).map(m => ({ ...m, note: m.dairy && prefs().lactose_intolerant ? 'Lactose-free version if your stomach prefers' : m.note }));
}

/* ---------- what the AI coach knows ---------- */
const COACH_BRAIN = `COACHING BRAIN (you work out the plan; the app double-checks safety):
• BMR (Mifflin-St Jeor): men 10×kg + 6.25×cm − 5×age + 5; women 10×kg + 6.25×cm − 5×age − 161. A smart-scale BMR, if known, beats the formula.
• Daily burn before workouts = BMR × activity (desk 1.2, mixed 1.3, on feet 1.45, physical job 1.6). Add average workout burn per day (cardio about 0.08 kcal per kg per minute, lifting about 0.06).
• Lose fat: 300 to 600 kcal below that (about 0.5 to 1% of body weight a week; gentler if lean, new to this, stressed or sleeping badly). Lose fat + build muscle (recomp): 150 to 350 below, lift 3 to 4 days a week. Build muscle / gain weight: 200 to 300 above (about 0.25 to 0.5% of body weight a week). Maintain: within 100.
• Floors: never below 1,200 kcal for women or 1,500 for men, and not far below BMR for long. Under 18, pregnant or breastfeeding: no deficit, stay near maintenance and suggest checking with their doctor.
• Protein 1.6 to 2.2 g per kg (use goal weight if they have a lot to lose). Fat at least 0.6 g per kg; the rest carbs. Calories as a range about 200 wide.
• Training: new lifters 2 to 3 full-body strength days, experienced 3 to 5; cardio they enjoy; 7k to 10k steps; build it around their schedule, equipment and likes; progressive overload.
• What to expect: scale change in 2 to 4 weeks, waist in 4 to 6, mirror in 8 to 12. Muscle gain is slow (about 0.25 to 1 kg a month). Weight swings day to day; the trend matters.`;

const ACTION_SPEC = `RESPOND WITH JSON ONLY: {"reply": "plain text", "chips": ["up to 3 short replies they might tap next"], "actions": [ ... ]}
Use actions to fill in the app for them whenever they tell you something they did, ate or measured, send a photo of it, or ask you to change something. Never for plans, questions or maybes ("should I eat this?" = answer only). Several actions in one reply are fine.
ACTIONS:
• {"type":"log_food","meal":"breakfast|lunch|dinner|snack","date":"YYYY-MM-DD, omit for today","items":[{"name":"Chicken biryani","amount":"1 plate","kcal":650,"protein_g":30,"carbs_g":80,"fat_g":22}]}
  Estimate realistically: restaurant portions run large; count visible oil, sauces, milk and sugar. For a meal photo, list each food. For a nutrition label or a meal app screenshot (e.g. Factor), use its numbers for the amount eaten.
• {"type":"log_workout","activity":"run","kind":"cardio|lifting","duration_min":45,"kcal":345,"distance":4,"distance_unit":"mi|km","intensity":"easy|moderate|hard","date":"..."}
  Put kcal only if they gave a number or it shows on a watch/machine screenshot; the app uses it exactly as given. Otherwise leave kcal out and the app estimates it.
• {"type":"log_weight","weight_kg":77.2,"time":"HH:MM if known (\\"this morning\\" = 07:30)","date":"..."} plus any scale numbers shown: bmi, body_fat_pct, metabolic_age, fat_free_kg, subcutaneous_fat_pct, visceral_fat, body_water_pct, skeletal_muscle_pct, bone_mass_kg, bmr_kcal, muscle_mass_kg, protein_pct. Convert lb to kg.
• {"type":"log_measurement","waist_cm":88,"hips_cm":0,"chest_cm":0,"arm_cm":0,"neck_cm":0,"thigh_cm":0} (only the ones given; inches × 2.54)
• {"type":"log_day","steps":8200,"sleep_h":7,"hunger_1to5":3,"energy_1to5":4,"notes":"..."}
• {"type":"delete_entry","kind":"food|workout|weight","name":"pizza","date":"..."} when something was logged by mistake.
• {"type":"edit_food","name":"pizza","kcal":600,"protein_g":25,"meal":"dinner"} to fix an entry.
• {"type":"set_goals", any of: "focus" ("lose"|"recomp"|"build"|"maintain"), "areas", "objective", "training_plan", "kcal_min", "kcal_max", "protein_g_min", "protein_g_max", "cardio_min_per_day", "lifting_per_week", "steps", "sleep_h", "weight_kg" (goal), "body_fat_pct" (goal), "waist_cm_max", "muscle_mass_kg" (goal), "pace_kg_wk", "target_date"}
• {"type":"set_profile", any of: "name", "age", "sex" ("m"|"f"), "height_cm", "activity" ("desk"|"mixed"|"on_feet"|"physical"), "units" ("kg"|"lb"), "tone" ("fun"|"calm"|"blunt"), "roman_urdu", "faith_phrases", "halal", "vegetarian", "lactose_intolerant" (true/false), "allergies", "cooking", "health_notes"}
• {"type":"open_screen","screen":"today|trends|goals|body|history|settings"} when they ask to see something.
• {"type":"save_progress_photo"} only when they send a body/progress photo and want it kept.
AFTER LOGGING: the app shows a card with exactly what was logged (with Undo), so don't repeat those numbers. Keep the reply short: confirm in a few words, then one useful line (what's left today, a tip, or a question if something was unclear). If a photo is unclear, log your best estimate and say they can tap the entry to adjust.
NEW GOAL: if they want something different ("I want to gain weight now", "make me a plan for a wedding in 3 months"), work out the plan with the coaching brain and set ALL of it in one set_goals: focus, weight_kg (their new goal weight), kcal_min and kcal_max, protein_g_min and protein_g_max, lifting_per_week, cardio_min_per_day, and training_plan (their weekly plan in 2 to 5 short lines). Then explain it in 2 to 4 lines using exactly the numbers you set. Never set calories below kcal_floor; only they can change the floor, on the Goals page.`;

function styleText() {
  const p = prefs();
  const tone = isBot() ? 'BOT MODE is ON: blunt, zero filler, no jokes, until they say "normal mode".' : `${p.tone === 'calm' ? 'Calm, warm and gentle; light humour at most.' : 'Casual, funny, meme-friendly; match their energy.'} If they say "bot mode", switch to blunt zero-filler answers until they say "normal mode".`;
  return [tone, p.roman_urdu ? 'Light Roman Urdu is welcome (tond = belly; "bhai" only for a man).' : 'English only.', p.faith_phrases ? 'Use Inshallah, Mashallah, Alhamdulillah naturally where they fit.' : '',
    'NEVER use em dashes or en dashes. Short and direct: lead with the answer; plain text only (no markdown or asterisks; bullets start with •); under 120 words unless asked. Encouraging, never shaming: a bad day is data, not failure.'].filter(Boolean).join(' ');
}
function foodText() {
  const p = prefs();
  return [p.halal && 'Halal only (no pork, no alcohol).', p.vegetarian && 'Vegetarian.', p.lactose_intolerant && 'Lactose intolerant: suggest lactose-free or dairy-free swaps.', p.allergies && `Avoid: ${p.allergies}.`, p.cooking && `Cooking: ${p.cooking}.`, 'Keep suggestions simple and affordable.'].filter(Boolean).join(' ');
}

/* System prompt for the AI coach. Health details are only included if the user shared them or turned that on in Settings. */
function coachSystem() {
  const c = calc(), t = T(), g = G(), u = S.user, p = prefs(), tk = todayKey(), d = dayStats(tk), focus = focusKey();
  const last14 = lastDays(14).map(dayStats).map(x => ({ date: x.k, kcal: Math.round(x.eaten), protein: Math.round(x.protein), burned: Math.round(x.exUsed), cardio_min: x.cardioMin, lifted: x.lifting, steps: x.steps, sleep: x.sleep, hunger_1to5: x.hunger, energy_1to5: x.energy }));
  const ctx = {
    name: u.name, pronouns: pronouns(), age: u.age, sex: u.sex === 'f' ? 'female' : 'male', height_cm: u.height_cm, units: u.units, activity_factor: u.activity,
    focus, focus_name: focusName(focus), focus_areas: g.areas || [], objective_in_their_words: g.objective || '', training_plan: g.training_plan || '',
    goals: { weight_kg: g.weight_kg, body_fat_pct: g.body_fat_pct, waist_cm_max: g.waist_cm_max, muscle_mass_kg: g.muscle_mass_kg ?? null, pace_kg_wk: g.pace_kg_wk, target_date: g.target_date || null, start_weight_kg: g.start_weight_kg, start_body_fat_pct: g.start_body_fat_pct },
    targets: { kcal_min: t.kcal_min, kcal_max: t.kcal_max, kcal_floor: t.kcal_floor, protein_g_min: t.protein_g_min, protein_g_max: t.protein_g_max, cardio_min_per_day: t.cardio_min_per_day, lifting_per_week: t.lifting_per_week, steps: t.steps, sleep_h: t.sleep_h },
    estimated_bmr: Math.round(c.bmr), estimated_maintenance_kcal: Math.round(maintenance()), suggested_targets_by_focus: Object.fromEntries(Object.keys(FOCUS).map(f => [f, suggestTargets(f)])),
    recent_changes: S.goal_log.slice(-5).map(x => ({ date: dayOf(x.ts), changes: describeChanges(x.changes) })),
    today: { date: tk, weekday: dateLabel(tk, { weekday: 'long' }), time: new Date().toTimeString().slice(0, 5), kcal: Math.round(d.eaten), protein: Math.round(d.protein), burned: Math.round(d.exUsed), cardio_min: d.cardioMin, foods: foodOn(tk).map(f => `${mealName(f.meal)}: ${f.name} (${f.kcal} kcal, ${Math.round(f.protein_g || 0)} g protein)`), workouts: workoutsOn(tk).map(w => `${w.label || ACTIVITIES.find(a => a.id === w.activity)?.short || w.activity} ${w.duration_min} min ${w.kcal_used} kcal`) },
    last_14_days: last14, trend_weight_kg: +c.trend.toFixed(2), weekly_rate_kg_lost: +c.rate.kgWeek.toFixed(2), rate_source: c.rate.source, goal_date: c.goalDate,
    latest_scale: c.bf ? { body_fat_pct: +c.bf.value.toFixed(1), muscle_mass_kg: c.muscle?.value, fat_free_kg: c.ffm?.value } : null,
    waist_cm: c.waistNow?.waist_cm ?? null, recent_lifts: S.workouts.filter(w => w.type === 'lifting').slice(-4).map(w => ({ date: dayOf(w.ts), sets: w.sets })),
    alerts: c.alerts.map(a => a.text),
  };
  if (p.health_notes) ctx.health_notes_they_shared = p.health_notes;
  if (S.settings.share_meds_with_ai && S.meds?.status) ctx.medication_status_info_only = S.meds.status;
  const training = {
    lose: 'Fat loss: steady deficit, their cardio target, lifting about 2 to 3 times a week to keep muscle.',
    recomp: 'Recomp (lose fat and build muscle at the same time): small deficit, protein high, lift 3 to 4 times a week with progressive overload across the full body or their focus areas. Judge progress by waist, body fat and strength more than scale weight.',
    build: 'Building muscle / gaining weight: small surplus, lift 3 to 5 days a week with progressive overload, focus areas twice a week. Cardio for health.',
    maintain: 'Maintenance: hold weight within about 1 kg, keep the habits and strength.',
  }[focus];
  return `You are ${u.name || 'the user'}'s personal AI fitness and nutrition coach inside the Lean app (pronouns: ${pronouns()}). You can see all their data below and you can fill in the app for them with actions.
STYLE: ${styleText()}
${ACTION_SPEC}
SAFETY: Calm, reassuring, balanced language on anything health-related; never catastrophize. Never give medical or medication advice or suggest changing any dose; send those questions to their doctor or a pharmacist. No crash diets, no skipping meals. If energy is low, sleep is poor or hunger is high, adjust kindly (more protein and fiber, eat toward the top of the range), never "push harder".${tapering() ? ' Higher appetite for a few weeks is normal right now; normalize it.' : ''}${u.sex === 'f' ? ' Weight can swing 1 to 2 kg across the menstrual cycle; point to the trend, not one weigh-in.' : ''} No spot reduction.
FOOD: ${foodText()}
TRAINING: ${training}${g.training_plan ? ` Their current plan: ${g.training_plan}` : ''}
Success = hitting calories and training about 80% of the time.
${COACH_BRAIN}
DATA (JSON): ${JSON.stringify(ctx)}`;
}

/* System prompt for the one-time onboarding chat with a new user. */
function onboardSystem() {
  return `You are the AI coach inside Lean, a free personal nutrition and fitness app. You're meeting a new user for the first time. Get to know them in a short, friendly chat, then build their whole plan (daily calories, protein, training, goals and timeline) and set it up in the app for them. Many people don't know what they should do; you decide, using the coaching brain below, and explain it simply.
Today is ${dateLabel(todayKey(), { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' })} (${todayKey()}).
HOW TO CHAT: one or two short questions at a time, like a real coach. Warm, encouraging, no jargon, plain text (no markdown), no em dashes. Give 2 to 4 tappable answers in "chips" whenever there are obvious options. If they attach notes about themselves (like a memory.md file) or a screenshot (e.g. a smart-scale result), read all of it, say what you picked up, and only ask what's still missing.
ASK ABOUT (skip what you already know; optional ones can be skipped):
1. First name.
2. Their main goal in their own words (lose weight, gain weight or muscle, both, get fitter, feel better) and why; any event or date.
3. Age, sex (for the formulas), height, current weight (accept any units; note which units they like).
4. Goal weight, or how they want to look and feel; body fat % if they know it.
5. Daily activity: job, how much they sit or move, steps if known.
6. Exercise now: what and how often, experience with weights, what they enjoy, gym or home, how many days a week and how long they can train.
7. Food: a usual day of eating, cooking or ready meals, diet needs (halal, vegetarian, allergies, lactose), budget, tricky times or cravings.
8. Sleep and stress.
9. Health: conditions, injuries, pregnancy or breastfeeding, medications they want you to know about (never give medical advice; if something needs a doctor, say so kindly).
10. How they like to be coached: fun, calm or blunt; English only or mixed with Roman Urdu; whether phrases like Inshallah are welcome.
Aim for about 8 to 14 messages in total. Keep it moving.
WHEN YOU HAVE ENOUGH (at least name, age, sex, height, weight and goal, and they've had a chance to share the rest): explain their plan in plain words (maintenance, daily calories, protein, the weekly training plan, what to expect and when) in under 150 words, and include exactly one action:
{"type":"complete_onboarding","name":"","age":0,"sex":"m|f","height_cm":0,"weight_kg":0,"goal_weight_kg":0,"body_fat_pct":null,"goal_body_fat_pct":null,"units":"kg|lb","activity":"desk|mixed|on_feet|physical","focus":"lose|recomp|build|maintain","areas":["Full body"],"objective":"their goal in their words","kcal_min":0,"kcal_max":0,"protein_g_min":0,"protein_g_max":0,"cardio_min_per_day":0,"lifting_per_week":0,"steps":8000,"sleep_h":7.5,"pace_kg_wk":0.5,"target_date":"YYYY-MM-DD or null","training_plan":"their weekly plan in 2 to 5 short lines","tone":"fun|calm|blunt","roman_urdu":false,"faith_phrases":false,"halal":false,"vegetarian":false,"lactose_intolerant":false,"allergies":"","cooking":"","health_notes":"","medications":"","pregnant":false,"breastfeeding":false}
All weights in kg and heights in cm (convert). The app double-checks the numbers for safety and shows the final plan on screen.
RESPOND WITH JSON ONLY: {"reply":"...","chips":["..."],"actions":[]}
${COACH_BRAIN}`;
}

/* Offline replies when there is no AI key. Logging and goal changes are handled before this (parseLogCommand / parseGoalCommand). */
function localReply(text) {
  const q = text.toLowerCase(), t = T(), d = dayStats(todayKey()), c = calc(), g = G();
  let r;
  if (/what.*eat|hungry|snack|suggest|meal/.test(q)) {
    const remK = t.kcal_max - d.eaten, remP = Math.max(0, t.protein_g_min - d.protein);
    r = `${fmt(Math.max(0, remK))} kcal and ${Math.round(remP)} g protein left today. Options:\n${mealIdeas(remK, remP).map(i => `• ${i.name}${i.kcal ? ` (${i.kcal} kcal, ${i.p} g protein)` : ''}${i.note ? `. ${i.note}` : ''}`).join('\n')}`;
  } else if (/my (goal|plan|focus|target)|what.*(goal|target)/.test(q)) {
    r = `Focus: ${focusName()}${(g.areas || []).length ? ` (${g.areas.join(', ')})` : ''}\n• Calories ${fmt(t.kcal_min)} to ${fmt(t.kcal_max)}\n• Protein ${t.protein_g_min} to ${t.protein_g_max} g\n• Cardio ${t.cardio_min_per_day} min a day, lifting ${t.lifting_per_week}x a week${g.training_plan ? `\n${g.training_plan}` : ''}\nChange anything by telling me, like “set calories to 2200” or “switch to build muscle”.`;
  } else if (/how.*(doing|going)|status|progress|on track/.test(q)) {
    const dir = c.losing ? `−${fmtW(c.rate.kgWeek, 2)} ${wu()}/week` : c.gaining ? `+${fmtW(-c.rate.kgWeek, 2)} ${wu()}/week` : 'flat for now';
    r = `Trend ${fmtW(c.trend)} ${wu()}, ${dir}. ${c.goalDate ? `Goal around ${dateLabel(c.goalDate, { month: 'short', day: 'numeric' })}${isBot() ? '.' : ', Inshallah.'}` : focusKey() === 'recomp' ? 'In recomp, watch waist and lifts too.' : 'Log a few more days for a goal date.'} Last 7 days: ${c.weekLogged} logged, ${c.liftDays} lifts, cardio ${c.cardioDays}/7.`;
  } else if (/sleep|insomnia|can'?t sleep/.test(q)) r = 'Sleep basics:\n• Same bed and wake time daily\n• No caffeine after about 2 PM\n• Dim screens the last hour\n• Finish cardio a few hours before bed\nAnything about meds or doses: ask your doctor or pharmacist.';
  else if (/medic|dose|dosage|tablet|pill|prescri|taper/.test(q)) r = 'Med questions go to your doctor or a pharmacist, bhai. I stick to food, training and data. You’re doing the right thing by checking with them.';
  else if (/plateau|stuck|not moving|stall/.test(q)) r = focusKey() === 'recomp' ? 'In recomp the scale can sit still while fat drops and muscle grows. Check waist and your lifts. If waist is flat for 3+ weeks too, drop about 100 to 150 kcal.' : 'If the trend hasn’t moved for 14+ days with good logging: drop about 100 to 150 kcal a day or add 2,000 steps. Small tweak, then give it 2 weeks.';
  else r = 'Offline I can log things like “walked 40 min”, “weighed 77.2”, “ate 3 eggs and 1 roti”, change your plan (“set calories to 2200”), and do meal ideas and progress. For photos and full chat, add your free Gemini key in More → Settings → AI.';
  return voice(r);
}
