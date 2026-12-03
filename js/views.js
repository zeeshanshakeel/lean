'use strict';
/* Screens, "Mono Ledger + ring" design: white, ink, one orange accent, monospace numbers with dotted leaders.
   Today, Trends (all the data), Coach (chat), More → Goals, Body, History, Settings, Report. Plus first-run Setup. */

const back = (label = 'More', tab = 'more') => `<button class="backbtn" data-act="tab" data-tab="${tab}">${IS.left}${esc(label)}</button>`;
/* One ledger line: label …… value. k and v are HTML (callers escape). */
const ln = (k, v, o = {}) => {
  const tag = o.act ? 'button' : 'div', attrs = o.act ? ` data-act="${o.act}"${o.data ? ' ' + o.data : ''}` : '';
  return `<${tag} class="ln${o.cls ? ' ' + o.cls : ''}"${attrs}><span class="lk">${k}</span><i></i><span class="lv">${v}</span></${tag}>`;
};
const cap = (t, right = '') => `<div class="sech"><h3 class="cap">${t}</h3>${right}</div>`;
const signed = (v, f) => `${v >= 0 ? '+' : '−'}${f(Math.abs(v))}`;

/* First comparable reading of each day. */
function weighByDay() {
  const out = {};
  for (const w of weighIns()) { const k = dayOf(w.ts); if (!out[k] || (out[k].comparable === false && w.comparable !== false)) out[k] = w; }
  return out;
}

/* ---------- Setup ---------- */
function viewSetup() {
  if (!UI.pf.__setup) UI.pf = { __setup: true, name: '', units: 'kg', sex: 'm', age: '', height_cm: '', weight: '', goal: '', focus: 'recomp' };
  const d = UI.pf;
  return `<header class="top"><button class="backbtn" data-act="setupBack">${IS.left}Back</button><h1>Set up by hand</h1><span></span></header>
  <section class="sec first">
    ${field('s-n', 'First name', d.name, 'data-f="name" autocomplete="given-name"')}
    <div class="field"><label>Focus</label>${chips('focus', Object.entries(FOCUS).map(([k, f]) => [k, f.name, f.blurb]), d.focus, 'col')}</div>
    <div class="field"><label>Sex <span class="dim">(for the BMR formula)</span></label>${chips('sex', [['m', 'Male'], ['f', 'Female']], d.sex)}</div>
    <div class="grid2">${field('s-a', 'Age', d.age, 'data-f="age" inputmode="numeric"')}${field('s-h', 'Height (cm)', d.height_cm, 'data-f="height_cm" inputmode="decimal"')}</div>
    <div class="grid2">${field('s-w', 'Weight now (kg)', d.weight, 'data-f="weight" inputmode="decimal"')}${field('s-g', 'Goal weight (kg)', d.goal, 'data-f="goal" inputmode="decimal"')}</div>
    <div id="formErr"></div>
    <button class="btn" data-act="finishSetup">Start</button></section>
  <p class="tiny dim" style="margin-top:14px">Estimates, not medical advice. You can change every goal later.</p>`;
}

/* ---------- Today ---------- */
function ring(d, t) {
  const R = 66, C = 2 * Math.PI * R, max = t.kcal_max, pct = clamp(d.eaten / max, 0, 1), over = d.eaten > max;
  const a = (t.kcal_min / max) * 2 * Math.PI, pt = r => [(80 + r * Math.cos(a)).toFixed(1), (80 + r * Math.sin(a)).toFixed(1)];
  const [x1, y1] = pt(R - 7), [x2, y2] = pt(R + 7);
  return `<div class="ring${over ? ' over' : ''}" role="img" aria-label="${fmt(d.eaten)} of ${fmt(max)} kcal eaten">
    <svg viewBox="0 0 160 160" aria-hidden="true"><circle class="track" cx="80" cy="80" r="${R}"/><circle class="arc" cx="80" cy="80" r="${R}" stroke-dasharray="${C.toFixed(1)}" stroke-dashoffset="${(C * (1 - pct)).toFixed(1)}"/><line class="tick" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}"/></svg>
    <div class="center"><div class="cap">Eaten</div><div class="big">${fmt(d.eaten)}</div><div class="of">of ${fmt(max)}</div></div></div>`;
}
function viewToday() {
  const k = UI.day, tk = todayKey(), isToday = k === tk, t = T(), d = dayStats(k), c = calc();
  const over = d.eaten > t.kcal_max;
  const alerts = isToday ? c.alerts.map(a => ({ text: a.short || a.text, act: 'openChat' })) : [];
  if (isToday && c.goalsHit) alerts.unshift({ text: 'Fat-loss goals hit. Mashallah! Tell the coach what’s next.', act: 'openChat' });
  if (isToday && weekday(tk) === 0 && !S.measurements.some(m => m.waist_cm != null && dayOf(m.ts) === tk)) alerts.push({ text: 'Sunday waist check. Tap to log it.', act: 'measure' });
  const yKey = addDays(k, -1);
  const meals = MEALS.map(([m, label]) => {
    const items = foodOn(k).filter(f => f.meal === m), kc = sumBy(items, 'kcal');
    const yItems = items.length ? [] : foodOn(yKey).filter(f => f.meal === m);
    return `<div class="mgroup"><div class="mhead"><span class="mn">${label}</span><span class="mk">${kc ? fmt(kc) : ''}</span><button class="add" data-act="openAdd" data-meal="${m}" aria-label="Add to ${label}">+ add</button></div>
      ${items.map(foodRow).join('')}
      ${yItems.length ? ln('Same as yesterday', fmt(sumBy(yItems, 'kcal')), { act: 'copyYesterday', data: `data-meal="${m}"`, cls: 'ghostln' }) : ''}</div>`;
  }).join('');
  const wos = workoutsOn(k);
  const w = weighIns().filter(x => dayOf(x.ts) === k).pop();
  const feel = d.hunger != null || d.energy != null ? `${d.hunger ?? '–'}/5 · ${d.energy ?? '–'}/5` : '';
  const meds = S.meds?.status && S.meds.show_on_today !== false && isToday;
  return `
  <header class="top">
    <h1>${isToday ? 'Today' : esc(dateLabel(k, { weekday: 'long' }))}</h1>
    <div class="dnav"><button class="iconbtn" data-act="dayPrev" aria-label="Previous day">${IS.left}</button><span>${esc(dateLabel(k, { weekday: 'short', month: 'short', day: 'numeric' }))}</span><button class="iconbtn" data-act="dayNext" ${isToday ? 'disabled' : ''} aria-label="Next day">${IS.right}</button></div>
  </header>
  ${alerts.map(a => `<button class="note" data-act="${a.act}">${esc(noDash(a.text))}</button>`).join('')}
  <section class="hero">
    ${ring(d, t)}
    <div class="side">
      ${ln(over ? 'Over' : 'Left', `<b class="acc">${fmt(Math.abs(t.kcal_max - d.eaten))}</b>`)}
      ${ln('Burned', fmt(d.exUsed))}
      ${ln('Protein', `${Math.round(d.protein)}<small>/${t.protein_g_min}g</small>`)}
      ${ln('Target', `${fmt(t.kcal_min)}–${fmt(t.kcal_max)}`)}
    </div>
  </section>
  <section class="sec">${cap('Food', '<span class="cap">kcal</span>')}${meals}
    <div class="total"><span>Total</span><b>${fmt(d.eaten)}</b></div></section>
  <section class="sec">${cap('Move', '<button class="add" data-act="workout">+ add</button>')}
    ${wos.map(woRow).join('')}
    ${t.cardio_min_per_day ? ln('Cardio', `${Math.round(d.cardioMin)} / ${t.cardio_min_per_day} min`, { act: 'workout' }) : ''}
    ${ln('Steps', d.steps != null ? `${(d.steps / 1000).toFixed(1)}k / ${(t.steps / 1000).toFixed(t.steps % 1000 ? 1 : 0)}k` : '<span class="dim">add</span>', { act: 'habits' })}
  </section>
  <section class="sec">${cap('Body')}
    ${ln('Weight', w ? `${fmtW(w.weight_kg)} ${wu()}` : `<span class="dim">trend ${fmtW(c.trend)} · add</span>`, { act: 'weighIn' })}
    ${ln('Sleep', d.sleep != null ? `${d.sleep} h` : '<span class="dim">add</span>', { act: 'habits' })}
    ${ln('Hunger · energy', feel || '<span class="dim">add</span>', { act: 'habits' })}
    ${meds ? ln('Medication note', S.meds.review_date ? `review ${esc(dateLabel(S.meds.review_date))}` : 'open', { act: 'meds' }) : ''}
  </section>
  <button class="fab" data-act="openChat" aria-label="Chat with your coach">${I.chat}</button>`;
}
function foodRow(e) {
  return ln(`${esc(e.name)}${e.photo ? ' <span class="dim">◦</span>' : ''}`, fmt(e.kcal), { act: 'editFood', data: `data-id="${e.id}"`, cls: 'item' });
}
function woRow(w) {
  const act = ACTIVITIES.find(a => a.id === w.activity);
  const name = w.type === 'lifting' ? `Lifting${w.sets?.length ? ` · ${[...new Set(w.sets.map(s => s.exercise))].length} exercises` : ''}` : (w.label || act?.short || w.activity || 'Cardio');
  return ln(`${esc(name)} · ${w.duration_min || 0} min${w.distance_km ? ` · ${fmtDist(w.distance_km, w.distance_unit)}` : ''}`, `−${fmt(w.kcal_used)}`, { act: 'editWo', data: `data-id="${w.id}"`, cls: 'item' });
}

/* ---------- charts ---------- */
function weightChart(o = {}) {
  const future = !!o.future, c = calc(), ts = c.ts, g = G();
  if (!ts.length) return `<div class="empty">Weigh in a few mornings to see your trend.</div>`;
  const allW = weighIns(), W = 342, H = 180, pl = 32, pr = 8, pt = 10, pb = 20, tk = todayKey();
  const first = allW.length && dayOf(allW[0].ts) < ts[0].k ? dayOf(allW[0].ts) : ts[0].k;
  let startK = o.from ? (o.from > first ? o.from : first) : daysBetween(first, tk) > 75 ? addDays(tk, -75) : first;
  let pts = ts.filter(e => e.k >= startK);
  if (!pts.length) { pts = [ts[ts.length - 1]]; startK = pts[0].k; }
  if (startK >= tk) startK = addDays(tk, -7);
  const moving = (c.losing || c.gaining) && g.weight_kg;
  const endK = future ? addDays(tk, Math.max(21, c.goalDays ? Math.min(c.goalDays, 200) : 60)) : tk;
  const span = Math.max(1, daysBetween(startK, endK));
  const raw = allW.filter(w => dayOf(w.ts) >= startK);
  const showProj = future && moving;
  const projAt = k => { const v = c.trend - c.rate.kgWeek / 7 * daysBetween(tk, k); return c.losing ? Math.max(g.weight_kg, v) : Math.min(g.weight_kg, v); };
  const proj = showProj ? [[tk, c.trend], [endK, projAt(endK)]] : [];
  const vals = [...pts.map(e => e.t), ...raw.map(w => w.weight_kg), ...proj.map(p => p[1]), c.trend, ...(future && g.weight_kg ? [g.weight_kg] : [])].map(toDisp);
  let lo = Math.min(...vals), hi = Math.max(...vals); const padY = Math.max(0.6, (hi - lo) * 0.12); lo -= padY; hi += padY;
  const x = k => pl + (daysBetween(startK, k) / span) * (W - pl - pr), yv = v => pt + (hi - v) / (hi - lo) * (H - pt - pb), y = kg => yv(toDisp(kg));
  const path = arr => arr.map((p, i) => `${i ? 'L' : 'M'}${x(p[0]).toFixed(1)},${y(p[1]).toFixed(1)}`).join('');
  const goalIn = g.weight_kg && toDisp(g.weight_kg) >= lo && toDisp(g.weight_kg) <= hi, tx = x(tk);
  return `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="${future ? 'Weight trend and forecast' : 'Weight history'}">
    ${[0, 0.5, 1].map(f => lo + (hi - lo) * f).map(v => `<line class="grid" x1="${pl}" x2="${W - pr}" y1="${yv(v).toFixed(1)}" y2="${yv(v).toFixed(1)}"/><text x="${pl - 6}" y="${(yv(v) + 3).toFixed(1)}" text-anchor="end">${v.toFixed(hi - lo < 4 ? 1 : 0)}</text>`).join('')}
    ${goalIn ? `<line class="goal" x1="${pl}" x2="${W - pr}" y1="${y(g.weight_kg).toFixed(1)}" y2="${y(g.weight_kg).toFixed(1)}"/>` : ''}
    ${future ? `<line class="grid" x1="${tx}" x2="${tx}" y1="${pt}" y2="${H - pb}"/>` : ''}
    ${raw.map(w => `<circle class="raw${w.comparable === false ? ' off' : ''}" cx="${x(dayOf(w.ts)).toFixed(1)}" cy="${y(w.weight_kg).toFixed(1)}" r="2.4"/>`).join('')}
    <path class="tl" d="${path(pts.map(e => [e.k, e.t]).concat(pts[pts.length - 1].k === tk ? [] : [[tk, c.trend]]))}"/>
    ${showProj ? `<path class="proj" d="${path(proj)}"/>` : ''}
    <circle class="now" cx="${tx.toFixed(1)}" cy="${y(c.trend).toFixed(1)}" r="4"/>
    ${!future || tx - pl > 64 ? `<text x="${pl}" y="${H - 5}">${esc(dateLabel(startK))}</text>` : ''}
    <text x="${future ? tx : W - pr}" y="${H - 5}" text-anchor="${future ? 'middle' : 'end'}" class="ink">Today</text>
    ${future ? `<text x="${W - pr}" y="${H - 5}" text-anchor="end">${esc(dateLabel(endK))}</text>` : ''}
  </svg>
  <div class="legend"><span><i class="l-tl"></i>Trend</span><span><i class="l-dot"></i>Weigh-in</span>${showProj ? '<span><i class="l-proj"></i>Forecast</span>' : ''}${goalIn ? '<span><i class="l-goal"></i>Goal</span>' : ''}</div>`;
}
/* Daily bars with the target band behind them. mode 'cal': over the top = accent; 'pro': under the minimum = grey. */
function barChart(days, val, lo, hi, mode, label) {
  const W = 342, H = 104, pt = 6, pb = 16, n = days.length, gap = n > 40 ? 1 : 2, bw = (W - gap * (n - 1)) / n;
  const vs = days.map(val), max = Math.max(hi * 1.2, ...vs.filter(v => v > 0), 1), y = v => pt + (1 - v / max) * (H - pt - pb);
  const cls = v => mode === 'cal' ? (v > hi + 50 ? 'hi' : v < T().kcal_floor ? 'lo' : 'ok') : (v >= lo ? 'ok' : 'lo');
  return `<svg class="chart bars" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(label)}">
    <rect class="band" x="0" width="${W}" y="${y(hi).toFixed(1)}" height="${Math.max(1, y(lo) - y(hi)).toFixed(1)}"/>
    ${vs.map((v, i) => v > 0 ? `<rect class="${cls(v)}" x="${(i * (bw + gap)).toFixed(1)}" width="${bw.toFixed(1)}" y="${y(v).toFixed(1)}" height="${(H - pb - y(v)).toFixed(1)}"/>` : '').join('')}
    <text x="0" y="${H - 3}">${esc(dateLabel(days[0].k))}</text><text x="${W}" y="${H - 3}" text-anchor="end">${esc(dateLabel(days[n - 1].k))}</text>
  </svg>`;
}

/* ---------- Trends (all the data) ---------- */
function verdict(c) {
  const f = focusKey(), r = c.rate.kgWeek;
  if (c.rate.source === 'plan') return ['Early days', 'Log a week and weigh in most mornings to see where you’re headed.'];
  if (f === 'build') return r < -0.6 ? ['Gaining fast', 'Trim about 150 kcal so it’s mostly muscle.'] : r < -0.05 ? ['On track', 'Steady gain. Keep lifting heavy.'] : ['Flat', 'Add about 150 kcal a day.'];
  if (f === 'maintain') return Math.abs(r) < 0.25 ? ['Steady', 'Holding nicely.'] : [r > 0 ? 'Drifting down' : 'Drifting up', 'Small calorie nudge.'];
  if (r > 1) return ['Too fast', 'Eat a bit more to protect muscle.'];
  if (r > (f === 'recomp' ? 0.1 : 0.2)) return ['On track', f === 'recomp' ? 'Fat coming off while you build.' : 'Right pace.'];
  if (r > -0.05) return f === 'recomp' ? ['Holding', 'Normal for recomp. Watch waist and lifts.'] : ['Flat', 'Tighten calories a little.'];
  return ['Going up', 'Check the calories.'];
}
function whatIfHtml(intake, ex) {
  const c = calc(), g = G(), t = T();
  const pr = simulate(c.trend, intake, ex, c.ad.offset), wk = pr[0] - pr[7], up = g.weight_kg > c.trend;
  const gd = !g.weight_kg ? null : Math.abs(c.trend - g.weight_kg) < 0.1 ? 0 : pr.findIndex(w => up ? w >= g.weight_kg : w <= g.weight_kg);
  const warn = intake < t.kcal_floor ? `Below ${fmt(t.kcal_floor)} kcal is off the table. It costs muscle.` : wk > 1 ? 'Faster than 1 kg a week. Hard on muscle.' : '';
  return `${ln('Per week', wk > 0.01 ? `−${fmtW(wk, 2)} ${wu()}` : wk < -0.01 ? `+${fmtW(-wk, 2)} ${wu()}` : 'no change')}
    ${ln('Goal weight', gd == null ? 'not set' : gd > 0 ? esc(dateLabel(addDays(todayKey(), gd), { month: 'short', day: 'numeric', year: 'numeric' })) : gd === 0 ? 'reached' : 'not in 2 years')}
    ${warn ? `<p class="note static">${esc(warn)}</p>` : ''}`;
}
function viewTrends() {
  const c = calc(), g = G(), t = T(), tk = todayKey(), n = UI.range || 30, focus = focusKey();
  const days = lastDays(n, true).map(dayStats), done = days.filter(d => d.k !== tk), lg = done.filter(d => d.logged);
  const avg = f => lg.length ? sumBy(lg, f) / lg.length : null;
  const onT = lg.filter(d => d.eaten >= t.kcal_floor && d.eaten <= t.kcal_max + 100).length;
  const startK = days[0].k, wbd = weighByDay(), dash = '<span class="dim">–</span>';
  const change = (list, f, show, unit) => {
    if (!list.length) return dash;
    const a = list[0][f], b = list[list.length - 1][f];
    return list.length > 1 && a !== b ? `${show(a)} → ${show(b)}${unit} <small>${signed(b - a, show)}</small>` : `${show(b)}${unit}`;
  };
  const sc = f => weighIns().filter(w => w[f] != null && w.comparable !== false && dayOf(w.ts) >= startK);
  const wt0 = c.ts.find(e => e.k >= startK), waists = measurementsSorted().filter(m => m.waist_cm != null && dayOf(m.ts) >= startK);
  const [vt, vs] = verdict(c);
  const wiI = r10(c.avgKcal || (t.kcal_min + t.kcal_max) / 2), wiE = r5(c.weekLogged ? sumBy(c.week, 'exUsed') / 7 : 300);
  UI.pf = { wiI, wiE };
  UI.pOn = () => { const a = +UI.pf.wiI, b = +UI.pf.wiE; $('#wiIV').textContent = fmt(a); $('#wiEV').textContent = fmt(b); $('#wiOut').innerHTML = whatIfHtml(a, b); };
  const ms = milestones();
  const rateTxt = c.losing ? `−${fmtW(c.rate.kgWeek, 2)} ${wu()}/wk` : c.gaining ? `+${fmtW(-c.rate.kgWeek, 2)} ${wu()}/wk` : 'flat';
  const rows = [...days].reverse().filter(d => d.k >= (S.user.start_date || '')).map(d => { const w = wbd[d.k]; const st = d.k === tk ? '' : kcalStatus(d);
    return `<tr data-act="gotoDay" data-k="${d.k}"><td>${esc(dateLabel(d.k, { month: 'short', day: 'numeric' }))}</td><td class="${st === 'over' ? 'miss' : ''}">${d.logged ? fmt(d.eaten) : '–'}</td><td>${d.exUsed ? fmt(d.exUsed) : '–'}</td><td class="${d.logged && d.protein >= t.protein_g_min ? 'hit' : ''}">${d.logged ? Math.round(d.protein) : '–'}</td><td>${d.cardioMin || '–'}</td><td>${d.lifting ? '✓' : '–'}</td><td>${d.steps != null ? (d.steps / 1000).toFixed(1) + 'k' : '–'}</td><td>${w ? fmtW(w.weight_kg) : '–'}</td><td>${w?.body_fat_pct != null ? fmt1(w.body_fat_pct) : '–'}</td></tr>`; }).join('');
  return `<header class="top"><h1>Trends</h1><div class="seg" role="group" aria-label="Range">${[[7, '7D'], [30, '30D'], [90, '90D']].map(([v, l]) => `<button class="${n === v ? 'on' : ''}" data-act="range" data-n="${v}">${l}</button>`).join('')}</div></header>
  <section class="headline">
    <div class="cap acc">${esc(vt)}</div>
    ${c.goalDate && focus !== 'maintain' ? `<div class="big">${esc(dateLabel(c.goalDate, { month: 'short', day: 'numeric' }))}<small> ${esc(String(parseKey(c.goalDate).getFullYear()))}</small></div><div class="sub">${fmtW(g.weight_kg)} ${wu()} goal · ${relDays(c.goalDays)} · ${esc(vs)}</div>`
      : `<div class="big">${fmtW(c.trend)}<small> ${wu()}</small></div><div class="sub">${esc(vs)}</div>`}
  </section>
  <section class="sec tight"><div id="wchart">${weightChart({ future: true, from: startK })}</div></section>
  <section class="sec">${cap(`Last ${n} days`, `<span class="cap">${lg.length}/${done.length} logged</span>`)}
    ${ln('Avg eaten', avg('eaten') != null ? `${fmt(avg('eaten'))} kcal` : dash)}
    ${ln('Avg burned', lg.length ? `${fmt(avg('exUsed'))} kcal` : dash)}
    ${ln('Avg protein', avg('protein') != null ? `${Math.round(avg('protein'))} g` : dash)}
    ${ln('Calories on target', lg.length ? `${onT} / ${lg.length} days` : dash)}
    ${t.cardio_min_per_day ? ln(`Cardio ${t.cardio_min_per_day}+ min`, `${done.filter(d => d.cardioMin >= t.cardio_min_per_day).length} / ${done.length} days`) : ''}
    ${ln('Lifting', `${done.filter(d => d.lifting).length} sessions`)}
    ${ln('Rate', `${rateTxt} <small>${c.rate.source}</small>`)}
    ${ln('Maintenance', `≈ ${fmt(maintenance())} kcal`)}
  </section>
  <section class="sec">${cap('Body')}
    ${ln('Weight (trend)', wt0 ? `${fmtW(wt0.t)} → ${fmtW(c.trend)} <small>${signed(c.trend - wt0.t, v => fmtW(v, 1))}</small>` : dash, { act: 'tab', data: 'data-tab="body"' })}
    ${ln('Body fat', change(sc('body_fat_pct'), 'body_fat_pct', v => (+v).toFixed(1), '%'), { act: 'tab', data: 'data-tab="body"' })}
    ${ln('Muscle', change(sc('muscle_mass_kg'), 'muscle_mass_kg', v => fmtW(v, 1), ''), { act: 'tab', data: 'data-tab="body"' })}
    ${ln('Waist', change(waists, 'waist_cm', v => fmt1(v), ' cm'), { act: 'tab', data: 'data-tab="body"' })}
  </section>
  <section class="sec">${cap('Calories', `<span class="cap">band ${fmt(t.kcal_min)}–${fmt(t.kcal_max)}</span>`)}${barChart(days, d => d.logged ? d.eaten : 0, t.kcal_min, t.kcal_max, 'cal', 'Calories per day')}</section>
  <section class="sec">${cap('Protein', `<span class="cap">band ${t.protein_g_min}–${t.protein_g_max} g</span>`)}${barChart(days, d => d.logged ? d.protein : 0, t.protein_g_min, t.protein_g_max, 'pro', 'Protein per day')}</section>
  ${ms.length ? `<section class="sec">${cap('When you’ll see change')}${ms.map(m => ln(`${m.done ? '✓ ' : ''}${esc(m.t)}`, `${esc(m.when)}${m.sub ? ` <small>${esc(m.sub)}</small>` : ''}`, { cls: m.done ? 'done' : m.next ? 'next' : '' })).join('')}</section>` : ''}
  <section class="sec">${cap('What if')}
    <div class="slider-field"><div class="row between"><span class="lab">Eat per day</span><span class="mono"><b id="wiIV">${fmt(wiI)}</b> kcal</span></div><input type="range" min="1200" max="3600" step="50" value="${wiI}" data-f="wiI" aria-label="Calories per day"></div>
    <div class="slider-field"><div class="row between"><span class="lab">Burn in workouts</span><span class="mono"><b id="wiEV">${fmt(wiE)}</b> kcal</span></div><input type="range" min="0" max="900" step="25" value="${wiE}" data-f="wiE" aria-label="Workout calories per day"></div>
    <div id="wiOut">${whatIfHtml(wiI, wiE)}</div></section>
  <section class="sec">${cap('Every day', '<button class="add" data-act="exportCSV">Export CSV</button>')}
    <div class="tablewrap"><table class="data"><thead><tr><th>Date</th><th>In</th><th>Burn</th><th>Prot</th><th>Cardio</th><th>Lift</th><th>Steps</th><th>Wt</th><th>BF%</th></tr></thead><tbody>${rows}</tbody></table></div></section>`;
}

/* ---------- Coach ---------- */
function goalBar() {
  const g = G(), t = T(), areas = (g.areas || []).filter(a => a !== 'Full body');
  return `<button class="goalbar" id="goalbar" data-act="tab" data-tab="goals"><span class="cap">Goal</span><span class="gtxt">${esc(focusName())}${areas.length ? ` · ${esc(areas.join(', '))}` : ''} · ${fmt(t.kcal_min)}–${fmt(t.kcal_max)} kcal · ${t.protein_g_min} g</span><span class="go">${IS.right}</span></button>`;
}
function chatIntro() {
  return `<div class="msg model">${esc(voice(`Salam ${uname()}! I’m your coach and I can do everything in the app for you. Send me a photo of your food, tell me a workout or your weight, ask anything, or change your plan right here.${hasAI() ? '' : ' (Offline for now. Add a free Gemini key in More → Settings → AI for photos and full chat.)'}`))}</div>`;
}
/* The chat input: + (camera, photos, file), a preview of what's attached, the coach's quick replies, the text box. */
function chatDock(onb) {
  return `<div class="dock${onb ? ' onb' : ''}">
    <div class="chips chat-chips" id="qchips">${quickChips()}</div>
    <div id="attprev">${attachHtml()}</div>
    <div class="chatbar">
      <div class="attwrap"><button class="attbtn" data-act="attachMenu" aria-label="Add a photo or file">${I.plus}</button>
        <div class="attmenu" id="attmenu" hidden><button data-act="attachCam">${IS.camera}<span>Camera</span></button><button data-act="attachLib">${IS.image}<span>Photos</span></button><button data-act="attachDoc">${IS.doc}<span>File</span></button></div></div>
      <textarea id="chatIn" data-f="msg" rows="1" placeholder="${onb ? 'Type your answer' : 'Message your coach'}" aria-label="Message"></textarea>
      <button class="sendbtn" data-act="send" aria-label="Send">${I.send}</button>
    </div>
  </div>`;
}
function viewCoach() {
  return `<header class="top"><h1>Coach</h1><button class="pill" data-act="toggleMode">${isBot() ? 'Bot mode' : 'Normal'}</button></header>
  ${goalBar()}
  <div class="chat" id="chat">${S.chat.length ? S.chat.slice(-40).map(msgHtml).join('') : chatIntro()}</div>
  ${chatDock(false)}`;
}

/* ---------- first run ---------- */
function viewWelcome() {
  return `<div class="setup-hero"><img class="logo" src="icon.svg" alt=""><h1>Lean</h1><p>Your own AI coach for food, training and progress. Free, private, and everything stays on this phone.</p></div>
  <section class="sec first">
    <button class="btn" data-act="setupStart">${I.chat} Set up with the coach</button>
    <p class="small muted center" style="margin-top:10px">About 3 minutes. The coach asks a few questions and builds your plan.</p>
    <button class="btn ghost" data-act="importData">${IS.doc} I have a plan file</button>
    <button class="linkbtn" data-act="setupManual">Set up by hand instead</button>
  </section>`;
}
function viewKey() {
  return `<header class="top"><button class="backbtn" data-act="setupBack">${IS.left}Back</button><h1>One quick step</h1><span></span></header>
  <p class="muted">Your coach runs on Google’s free AI. You need a free key, once. It takes about a minute and no card is needed.</p>
  <section class="sec">
    ${ln('1', 'Tap “Get my free key” and sign in with Google', { cls: 'step' })}
    ${ln('2', 'Tap “Create API key”, then Copy', { cls: 'step' })}
    ${ln('3', 'Come back here and tap Paste', { cls: 'step' })}
    <a class="btn ghost" href="https://aistudio.google.com/apikey" target="_blank" rel="noopener">Get my free key ↗</a>
    <div class="keyrow"><input id="okey" type="password" placeholder="Paste your key here" autocomplete="off" autocapitalize="off" spellcheck="false" aria-label="Gemini API key"><button class="btn sm ghost" data-act="keyPaste">Paste</button></div>
    <button class="btn" data-act="keySave">Continue</button>
    <p id="okeyMsg" class="small muted" style="margin-top:10px" aria-live="polite"></p>
    <p class="tiny dim">The key stays on this phone. Only your messages to the coach are sent to Google’s AI.</p>
  </section>
  <button class="linkbtn" data-act="setupManual">No thanks, set up by hand</button>`;
}
function viewOnboard() {
  const list = chatList();
  return `<header class="top"><h1>Let’s get you set up</h1><button class="pill" data-act="setupManual">Skip</button></header>
  <div class="chat" id="chat">${list.map(msgHtml).join('')}</div>
  ${list.length > 2 ? '<button class="linkbtn" data-act="onboardRestart">Start over</button>' : ''}
  ${chatDock(true)}`;
}
function viewReady() {
  const u = S.user, t = u.targets, g = u.goals, c = calc(), p = S.onboard?.plan || {};
  return `<div class="setup-hero"><h1>Your plan, ${esc(u.name)}</h1><p>${esc(focusName())}${g.objective ? ` · ${esc(g.objective)}` : ''}</p></div>
  <section class="sec first">${cap('Every day')}
    ${ln('Calories', `<b>${fmt(t.kcal_min)}–${fmt(t.kcal_max)}</b> kcal`)}
    ${ln('Protein', `${t.protein_g_min}–${t.protein_g_max} g`)}
    ${t.cardio_min_per_day ? ln('Cardio', `${t.cardio_min_per_day} min`) : ''}
    ${ln('Steps', fmt(t.steps))}
    ${ln('Strength training', `${t.lifting_per_week}× a week`)}
  </section>
  <section class="sec">${cap('Your numbers')}
    ${p.bmr ? ln('BMR (burn at rest)', `${fmt(p.bmr)} kcal`) : ''}
    ${p.maint ? ln('Maintenance', `≈ ${fmt(p.maint)} kcal`) : ''}
    ${ln('Weight now', `${fmtW(c.trend)} ${wu()}`)}
    ${g.weight_kg ? ln('Goal weight', `${fmtW(g.weight_kg)} ${wu()}`) : ''}
    ${c.goalDate && focusKey() !== 'maintain' ? ln('Goal date', esc(dateLabel(c.goalDate, { month: 'short', day: 'numeric', year: 'numeric' }))) : ''}
  </section>
  ${g.training_plan ? `<section class="sec">${cap('Training plan')}<p class="plan">${esc(g.training_plan)}</p></section>` : ''}
  ${(p.notes || []).map(n => `<p class="note static">${esc(n)}</p>`).join('')}
  <p class="small muted" style="margin-top:22px">Change anything any time, just tell the coach.</p>
  <button class="btn" data-act="readyGo">Let’s go</button>`;
}

/* ---------- More ---------- */
function viewMore() {
  const last = weighIns().pop(), days = new Set(S.food_entries.map(e => dayOf(e.ts))).size;
  const row = (tab, title, sub) => `<button class="ln more" data-act="tab" data-tab="${tab}"><span class="lk">${title}</span><i></i><span class="lv">${sub} ›</span></button>`;
  return `<header class="top"><h1>More</h1></header>
  <section class="sec first">
    ${row('goals', 'Goals & targets', esc(focusKey() === 'recomp' ? 'Recomp' : focusName()))}
    ${row('body', 'Body', last ? `${fmtW(last.weight_kg)} ${wu()}` : '')}
    ${row('log', 'History', `${days} day${days === 1 ? '' : 's'}`)}
    ${row('report', 'Doctor report', '')}
    ${row('settings', 'Settings', '')}
  </section>`;
}

/* ---------- Goals (everything customizable) ---------- */
function viewGoals() {
  const u = S.user, t = u.targets, g = u.goals;
  if (!UI.pf.__goals) {
    UI.pf = { __goals: true, focus: focusKey(), areas: [...(g.areas?.length ? g.areas : ['Full body'])], objective: g.objective || '', training_plan: g.training_plan || '', g_target_date: g.target_date || '' };
    for (const [k, f] of Object.entries(GOAL_FIELDS)) if (!f.kind) { const v = (f.at === 't' ? t : g)[k]; UI.pf[(f.at === 't' ? 't_' : 'g_') + k] = v == null ? '' : f.w ? +toDisp(v).toFixed(1) : v; }
  }
  const f = UI.pf;
  const suggHtml = fo => { const s = suggestTargets(fo); return `<div class="sugg"><div><div class="cap">Suggested for ${esc(FOCUS[fo].name)}</div><div class="mono">${fmt(s.kcal_min)}–${fmt(s.kcal_max)} kcal · ${s.protein_g_min}–${s.protein_g_max} g</div><div class="mono dim">lift ${s.lifting_per_week}× a week</div></div><button class="btn sm ghost" data-act="useSuggested">Use</button></div>`; };
  UI.pChip = (k, v) => { if (k === 'focus') $('#sugg').innerHTML = suggHtml(v); };
  const fld = (key, label, attrs = 'inputmode="decimal"') => field('gf-' + key, label, f[key] ?? '', `data-f="${key}" ${attrs}`);
  const w = `(${wu()})`, last = S.goal_log[S.goal_log.length - 1];
  return `<header class="top">${back()}<h1>Goals</h1><span></span></header>
  <p class="small muted">Change anything here, or just tell the coach.</p>
  <section class="sec">${cap('Focus')}${chips('focus', Object.entries(FOCUS).map(([k, x]) => [k, x.name, x.blurb]), f.focus, 'col')}</section>
  <section class="sec">${cap('Focus areas')}<div class="chips">${AREAS.map(a => `<button class="chip${f.areas.includes(a) ? ' on' : ''}" data-act="toggleArea" data-v="${esc(a)}" aria-pressed="${f.areas.includes(a)}">${esc(a)}</button>`).join('')}</div></section>
  <section class="sec">${cap('What you want')}<textarea data-f="objective" rows="2" placeholder="In your words. e.g. flat stomach, bigger arms, look sharp by summer" aria-label="Your objective">${esc(f.objective)}</textarea></section>
  <section class="sec">${cap('Training plan')}<textarea data-f="training_plan" rows="4" placeholder="e.g. Mon, Wed, Fri: full-body strength 45 min. Daily: 30 min walk." aria-label="Training plan">${esc(f.training_plan)}</textarea></section>
  <section class="sec">${cap('Daily targets')}
    <div id="sugg">${suggHtml(f.focus)}</div>
    <div class="grid2">${fld('t_kcal_min', 'Calories min', 'inputmode="numeric"')}${fld('t_kcal_max', 'Calories max', 'inputmode="numeric"')}</div>
    <div class="grid2">${fld('t_protein_g_min', 'Protein min (g)', 'inputmode="numeric"')}${fld('t_protein_g_max', 'Protein max (g)', 'inputmode="numeric"')}</div>
    <div class="grid2">${fld('t_cardio_min_per_day', 'Cardio (min/day)', 'inputmode="numeric"')}${fld('t_lifting_per_week', 'Lifting (days/week)', 'inputmode="numeric"')}</div>
    <div class="grid2">${fld('t_steps', 'Steps', 'inputmode="numeric"')}${fld('t_sleep_h', 'Sleep (h)')}</div>
    <div class="grid2">${fld('t_kcal_floor', 'Calorie floor', 'inputmode="numeric"')}<p class="tiny dim floorhint">Never below this. Protects muscle and keeps hunger sane.</p></div></section>
  <section class="sec">${cap('Goal numbers')}
    <div class="grid2">${fld('g_weight_kg', `Goal weight ${w}`)}${fld('g_body_fat_pct', 'Goal body fat %')}</div>
    <div class="grid2">${fld('g_waist_cm_max', 'Waist under (cm)')}${fld('g_muscle_mass_kg', `Muscle goal ${w}`)}</div>
    <div class="grid2">${fld('g_start_weight_kg', `Start weight ${w}`)}${fld('g_start_body_fat_pct', 'Start body fat %')}</div>
    <div class="grid2">${fld('g_pace_kg_wk', 'Pace (kg/week)')}<div class="field"><label for="gf-td">Target date</label><input id="gf-td" type="date" data-f="g_target_date" value="${esc(f.g_target_date || '')}"></div></div>
    <button class="btn" data-act="goalsSave">Save</button></section>
  ${S.goal_log.length ? `<section class="sec">${cap('Changes', last ? `<button class="add" data-act="undoGoal" data-id="${esc(last.id)}">Undo last</button>` : '')}
    ${S.goal_log.slice(-8).reverse().map(x => `<div class="hist"><div class="cap">${esc(dateLabel(dayOf(x.ts), { month: 'short', day: 'numeric' }))} · ${esc(timeLabel(x.ts))} · ${x.source === 'chat' ? 'coach chat' : 'this page'}</div>${describeChanges(x.changes).map(l => `<div class="mono small">${esc(l)}</div>`).join('')}</div>`).join('')}</section>` : ''}`;
}

/* ---------- Body ---------- */
function viewBody() {
  const ws = weighIns();
  const full = ws.filter(w => SCALE_METRICS.filter(([k]) => w[k] != null).length >= 5);
  const last = full.length ? full[full.length - 1] : ws[ws.length - 1], prev = full.length > 1 ? full[full.length - 2] : null;
  const ms = measurementsSorted().reverse(), photos = ms.flatMap(m => (m.photo_ids || []).map(p => ({ p, k: dayOf(m.ts) })));
  const metric = ([k, l, u, dec]) => {
    const v = last?.[k]; if (v == null) return ln(esc(l), '<span class="dim">–</span>');
    const pv = prev?.[k], diff = pv != null ? v - pv : null, isKg = k.endsWith('_kg');
    const show = n => isKg ? fmtW(n, k === 'weight_kg' ? 1 : 2) : (+n).toFixed(dec);
    return ln(esc(l), `${show(v)}${isKg ? ' ' + wu() : u ? ' ' + u : ''}${diff ? ` <small>${signed(diff, show)}</small>` : ''}`);
  };
  return `<header class="top">${back()}<h1>Body</h1><span></span></header>
  <section class="sec first">${cap('Weight', `<div class="seg" role="group" aria-label="Chart range"><button class="${UI.chart === 'past' ? 'on' : ''}" data-act="chartMode" data-m="past">Past</button><button class="${UI.chart === 'future' ? 'on' : ''}" data-act="chartMode" data-m="future">Future</button></div>`)}
    <div id="wchart">${weightChart({ future: UI.chart === 'future' })}</div></section>
  <div class="btnrow" style="margin-top:14px"><button class="btn sm" data-act="weighIn">${IS.plus} Weigh in</button><button class="btn sm ghost" data-act="scaleShot">${IS.image} Screenshot</button><button class="btn sm ghost" data-act="measure">${IS.ruler} Waist</button></div>
  <section class="sec">${cap(full.length ? 'Latest full scan' : 'Latest reading', last ? `<span class="cap">${esc(dateLabel(dayOf(last.ts)))} · ${esc(timeLabel(last.ts))}</span>` : '')}
    ${last ? SCALE_METRICS.map(metric).join('') : '<p class="small muted">No weigh-ins yet.</p>'}
    ${last?.comparable === false ? '<p class="tiny acc" style="margin-top:6px">Not a morning reading, so compare with care.</p>' : ''}</section>
  <section class="sec">${cap('Waist')}
    ${ms.length ? ms.slice(0, 8).map(m => ln(esc(dateLabel(dayOf(m.ts), { weekday: 'short', month: 'short', day: 'numeric' })), m.waist_cm != null ? `${fmt1(m.waist_cm)} cm <small>WHtR ${(m.waist_cm / S.user.height_cm).toFixed(2)}</small>` : `${(m.photo_ids || []).length} photo${(m.photo_ids || []).length === 1 ? '' : 's'}`, { act: 'editMeasure', data: `data-id="${m.id}"` })).join('')
      : '<p class="small muted">Log your waist every Sunday morning.</p>'}</section>
  ${photos.length ? `<section class="sec">${cap('Progress photos')}<div class="pgrid">${photos.slice(0, 12).map(x => `<figure><img data-photo="${x.p}" alt="Progress photo ${esc(x.k)}"><figcaption class="tiny dim">${esc(dateLabel(x.k))}</figcaption></figure>`).join('')}</div></section>` : ''}
  <section class="sec">${cap('All weigh-ins')}
    ${[...ws].reverse().slice(0, 30).map(w => ln(`${esc(dateLabel(dayOf(w.ts), { month: 'short', day: 'numeric' }))} <span class="dim">${esc(timeLabel(w.ts))}${w.comparable === false ? ' · not comparable' : ''}</span>`, `${fmtW(w.weight_kg)}${w.body_fat_pct != null ? ` <small>${fmt1(w.body_fat_pct)}%</small>` : ''}`, { act: 'editWeigh', data: `data-id="${w.id}"` })).join('') || '<p class="small muted">None yet.</p>'}</section>`;
}

/* ---------- History ---------- */
function viewLog() {
  const days = [...new Set([...S.food_entries.map(e => dayOf(e.ts)), ...S.workouts.map(w => dayOf(w.ts))])].sort().reverse();
  UI.logN = UI.logN || 14;
  return `<header class="top">${back()}<h1>History</h1><span></span></header>
  ${days.slice(0, UI.logN).map(k => { const d = dayStats(k), st = k === todayKey() ? 'today' : kcalStatus(d);
    return `<section class="sec">${cap(`<button class="caplink" data-act="gotoDay" data-k="${k}">${esc(dateLabel(k, { weekday: 'short', month: 'short', day: 'numeric' }))} ›</button>`, `<span class="cap"><span class="stdot ${st}"></span>${fmt(d.eaten)} kcal · ${Math.round(d.protein)} g</span>`)}
      ${foodOn(k).map(foodRow).join('')}${workoutsOn(k).map(woRow).join('')}</section>`; }).join('') || '<div class="empty">Nothing logged yet.</div>'}
  ${days.length > UI.logN ? `<button class="btn ghost" data-act="logMore">Show older days</button>` : ''}`;
}

/* ---------- Settings ---------- */
function viewSettings() {
  const u = S.user, s = S.settings;
  if (!UI.pf.__set) UI.pf = { __set: true, name: u.name, age: u.age, height_cm: u.height_cm, activity: u.activity };
  const f = UI.pf, tf = (k, l, attrs = 'inputmode="decimal"') => field('st-' + k, l, f[k] ?? '', `data-f="${k}" ${attrs}`);
  const hookUrl = `${location.origin}${location.pathname}#import?weight=WEIGHT&bodyfat=BODYFAT&lbm=LEANMASS&bmi=BMI&ts=DATE`;
  return `<header class="top">${back()}<h1>Settings</h1><span></span></header>
  ${ln('Goals & targets', 'open ›', { act: 'tab', data: 'data-tab="goals"', cls: 'more' })}
  <section class="sec">${cap('Profile')}
    <div class="grid2">${tf('name', 'Name', 'autocomplete="given-name"')}${tf('age', 'Age', 'inputmode="numeric"')}</div>
    <div class="grid2">${tf('height_cm', 'Height (cm)')}${tf('activity', 'Activity (BMR ×)')}</div>
    <button class="btn sm ghost" data-act="saveProfile" style="margin-top:12px">Save profile</button></section>
  <section class="sec">${cap('Coach')}
    ${chips('tone', [['fun', 'Fun'], ['calm', 'Calm'], ['blunt', 'Blunt']], u.prefs?.tone || 'fun')}
    ${[['roman_urdu', 'Mix in Roman Urdu'], ['faith_phrases', 'Use Inshallah, Mashallah…'], ['halal', 'Halal food only'], ['vegetarian', 'Vegetarian'], ['lactose_intolerant', 'Lactose intolerant']].map(([k, l]) => `<label class="row small" style="margin-top:12px;gap:10px"><input type="checkbox" class="cb" data-act="togglePref" data-k="${k}" ${u.prefs?.[k] ? 'checked' : ''}><span>${l}</span></label>`).join('')}
    <label class="row small" style="margin-top:14px;gap:10px;align-items:flex-start"><input type="checkbox" class="cb" data-act="toggleMedsAI" ${s.share_meds_with_ai ? 'checked' : ''}><span>Let the AI coach see my medication note <span class="dim">(off by default)</span></span></label>
    ${ln('Medication note', 'open ›', { act: 'meds', cls: 'more' })}</section>
  <section class="sec">${cap('AI')}
    <p class="small muted" style="margin-bottom:12px">Free key from <a href="https://aistudio.google.com/apikey" target="_blank" rel="noopener">aistudio.google.com/apikey</a>. Stays on this phone.</p>
    ${field('gk', 'Gemini API key', s.geminiKey, 'type="password" data-f="geminiKey" placeholder="Paste key" autocomplete="off" autocapitalize="off" spellcheck="false"')}
    ${field('gm', 'Model', s.geminiModel, 'type="text" data-f="geminiModel" autocapitalize="off" spellcheck="false"')}
    <div class="btnrow" style="margin-top:14px"><button class="btn sm" data-act="saveKey">Save</button><button class="btn sm ghost" data-act="testKey">Test</button></div><p id="keyMsg" class="small muted" style="margin-top:10px" aria-live="polite"></p></section>
  <section class="sec">${cap('Scale sync')}
    <details><summary class="small">VeSync → Apple Health → Lean (set up once)</summary>
    <ol class="steps">
      <li>In <b>VeSync</b>: Profile → Apps → <b>Apple Health</b>, turn sync on.</li>
      <li>In <b>Shortcuts</b>, make a new shortcut. Add <b>Find Health Samples</b> four times: Weight, Body Fat Percentage, Lean Body Mass, Body Mass Index (sort by Start Date, latest first, limit 1).</li>
      <li>Add <b>Text</b> with this link, swapping in the four results and the weight’s Start Date (yyyy-MM-ddTHH:mm):<div class="codebox" id="hookUrl">${esc(hookUrl)}</div><button class="btn sm ghost" data-act="copyHook">Copy link</button></li>
      <li>Add <b>Open URLs</b> with that Text. Run it once.</li>
      <li>Automation → <b>App</b> → VeSync → <b>Is Closed</b> → Run Immediately → your shortcut.</li>
    </ol>
    <p class="tiny dim">Numbers go after “#”, so they never leave your phone. For all 13 numbers, use Screenshot on the Body page.</p></details></section>
  <section class="sec">${cap('Your data')}
    <div class="btnrow"><button class="btn sm ghost" data-act="exportData">Backup</button><button class="btn sm ghost" data-act="exportCSV">CSV</button><button class="btn sm ghost" data-act="importData">Import</button></div>
    <button class="btn sm danger" data-act="resetAll" style="margin-top:10px">Erase everything</button></section>
  <p class="tiny dim" style="margin-top:16px">Estimates, not medical advice.</p>`;
}

/* ---------- Doctor report ---------- */
function viewReport() {
  const c = calc(), u = S.user, g = G(), t = T(), tk = todayKey();
  const ws = weighIns(), first = ws[0];
  const d28 = lastDays(28, true).map(dayStats), lg = d28.filter(d => d.logged);
  const now = (k, dec) => { const s = scaleLatest(k); return s ? (+s.value).toFixed(dec) : null; };
  const avg = f => lg.length ? sumBy(lg, f) / lg.length : null;
  const cardioPct = Math.round(d28.filter(d => d.cardioMin >= t.cardio_min_per_day).length / 28 * 100);
  const nLifts = d28.filter(d => d.lifting).length;
  const row = (l, a, b) => `<tr><td>${l}</td><td>${a ?? '–'}</td><td>${b ?? '–'}</td></tr>`;
  const v = (rec, k, dec = 1) => rec?.[k] != null ? (+rec[k]).toFixed(dec) : null;
  const rate = c.losing ? `−${fmtW(c.rate.kgWeek, 2)} ${wu()}/week` : c.gaining ? `+${fmtW(-c.rate.kgWeek, 2)} ${wu()}/week` : 'flat';
  UI.reportText = noDash(`Progress summary for ${u.name || ''} (${dateLabel(u.start_date || tk, { month: 'short', day: 'numeric', year: 'numeric' })} to ${dateLabel(tk, { month: 'short', day: 'numeric', year: 'numeric' })})
Focus: ${focusName()}
Weight: ${first ? fmtW(first.weight_kg) : '?'} → ${fmtW(c.trend)} ${wu()} trend (goal ${g.weight_kg ? fmtW(g.weight_kg) : '?'})
Body fat: ${v(first, 'body_fat_pct') ?? '?'}% → ${c.bf ? c.bf.value.toFixed(1) : '?'}% (goal ${g.body_fat_pct ?? '?'}%)
Waist: ${c.waist0 ? fmt1(c.waist0.waist_cm) : '?'} → ${c.waistNow ? fmt1(c.waistNow.waist_cm) : '?'} cm (goal under ${g.waist_cm_max ?? '?'})
Last 4 weeks: ${lg.length}/28 days logged, avg ${avg('eaten') != null ? fmt(avg('eaten')) : '?'} kcal, ${avg('protein') != null ? Math.round(avg('protein')) : '?'} g protein, cardio ${t.cardio_min_per_day}+ min on ${cardioPct}% of days, ${nLifts} lifting sessions
Current rate: ${rate}${c.goalDate ? `, projected goal ${dateLabel(c.goalDate, { month: 'short', day: 'numeric', year: 'numeric' })}` : ''}`);
  return `<header class="top noprint">${back()}<h1>Report</h1><span></span></header>
  <article class="report">
    <h2>Progress summary${u.name ? `: ${esc(u.name)}` : ''}</h2>
    <p class="small muted">${esc(dateLabel(u.start_date || tk, { month: 'short', day: 'numeric', year: 'numeric' }))} to ${esc(dateLabel(tk, { month: 'short', day: 'numeric', year: 'numeric' }))} · ${esc(focusName())} · Day ${Math.max(1, daysBetween(u.start_date || tk, tk) + 1)}</p>
    <table class="rtable"><thead><tr><th></th><th>Start</th><th>Now</th></tr></thead><tbody>
      ${row('Weight (' + wu() + ')', first ? fmtW(first.weight_kg) : null, `${fmtW(c.trend)} trend`)}
      ${row('Body fat %', v(first, 'body_fat_pct'), c.bf ? c.bf.value.toFixed(1) : null)}
      ${row('Muscle mass (kg)', v(first, 'muscle_mass_kg', 2), now('muscle_mass_kg', 2))}
      ${row('Visceral fat', v(first, 'visceral_fat', 0), now('visceral_fat', 0))}
      ${row('Waist (cm)', c.waist0 ? fmt1(c.waist0.waist_cm) : null, c.waistNow ? fmt1(c.waistNow.waist_cm) : null)}
      ${row('Waist-to-height', c.waist0 ? (c.waist0.waist_cm / u.height_cm).toFixed(3) : null, c.whtr ? c.whtr.toFixed(3) : null)}
    </tbody></table>
    <h3 class="cap" style="margin-top:16px">Last 4 weeks</h3>
    <ul class="rlist"><li>${lg.length}/28 days logged</li><li>Avg intake ${avg('eaten') != null ? fmt(avg('eaten')) : '–'} kcal (target ${fmt(t.kcal_min)} to ${fmt(t.kcal_max)})</li><li>Avg protein ${avg('protein') != null ? Math.round(avg('protein')) : '–'} g (target ${t.protein_g_min} to ${t.protein_g_max})</li>
      <li>Cardio ${t.cardio_min_per_day}+ min on ${cardioPct}% of days</li><li>${nLifts} lifting sessions</li><li>Rate: ${rate}${c.goalDate ? `, projected goal ${esc(dateLabel(c.goalDate, { month: 'short', day: 'numeric', year: 'numeric' }))}` : ''}</li></ul>
    <div class="rchart">${weightChart()}</div>
    <p class="tiny muted" style="margin-top:10px">Self-tracked with a smart scale and food log. Trend weight uses morning readings only.</p>
  </article>
  <div class="btnrow noprint" style="margin-top:12px"><button class="btn" data-act="printReport">${IS.print} Print / Save PDF</button><button class="btn ghost" data-act="copyReport">Copy as text</button></div>`;
}
