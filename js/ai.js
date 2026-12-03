'use strict';
/* Gemini calls (user's own free key, stored only on the phone). */

const hasAI = () => !!(S.settings.geminiKey || '').trim();
/* Backups when the chosen model is busy (503), over its free limit (429) or retired (404).
   Benchmarked Dec 1, 2026 with Lean's own prompts: these three were exact on typed meals, label and all 13 scale
   numbers, ~1 to 5 s, zero failures. Full Flash, 3.8 Flash and Pro failed most calls on the free tier, so they're left out. */
const GEMINI_FALLBACKS = ['gemini-flash-lite-latest', 'gemini-3.5-flash-lite', 'gemini-3.1-flash-lite'];

async function gemini({ prompt, img, system, history, json = true, temperature = 0.2, raw = false }) {
  const key = (S.settings.geminiKey || '').trim();
  if (!key) throw new Error('NOKEY');
  const chosen = (S.settings.geminiModel || DEFAULT_SETTINGS.geminiModel).trim();
  const parts = [{ text: prompt || '' }];
  if (img) parts.push({ inline_data: { mime_type: 'image/jpeg', data: img.split(',')[1] } });
  const body = JSON.stringify({ contents: history || [{ role: 'user', parts }], generationConfig: { temperature, ...(json ? { responseMimeType: 'application/json' } : {}) }, ...(system ? { systemInstruction: { parts: [{ text: system }] } } : {}) });
  // Free-tier models get busy or retired; try the chosen one, then backups, before giving up.
  const models = [...new Set([chosen, ...GEMINI_FALLBACKS])];
  let res = null, last = null;
  for (const model of models) {
    const ctl = new AbortController(); const to = setTimeout(() => ctl.abort(), 50000);
    try {
      res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
        method: 'POST', signal: ctl.signal, headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key }, body,
      });
    } catch (e) {
      throw new Error(e.name === 'AbortError' ? 'The AI took too long. Check your connection and try again.' : 'No connection to the AI. Check your internet.');
    } finally { clearTimeout(to); }
    if (res.ok) { gemini.lastModel = model; break; }
    let msg = ''; try { msg = (await res.json()).error?.message || ''; } catch (e) { /* ignore */ }
    if (/api key/i.test(msg) || res.status === 401 || res.status === 403) throw new Error('Gemini rejected the key. Check it in Settings → AI.');
    last = { status: res.status, msg };
    if (![404, 429, 500, 503].includes(res.status)) break; // a real request problem: backups won't help
  }
  if (!res || !res.ok) {
    if (last?.status === 429) throw new Error('Free AI limit reached for now. Try again in a bit, or enter it yourself.');
    if (last?.status === 503 || last?.status === 500) throw new Error('Google’s free AI is busy right now. Try again in a minute, or enter it yourself.');
    throw new Error(last?.msg || 'The AI couldn’t answer. Try again.');
  }
  const j = await res.json();
  const txt = (j.candidates?.[0]?.content?.parts || []).map(p => p.text || '').join('');
  if (!json || raw) { if (!txt.trim()) throw new Error('The AI sent an empty reply. Try again.'); return txt; }
  const m = txt.match(/[[{][\s\S]*[\]}]/);
  if (!m) throw new Error('The AI reply couldn’t be read. Try again.');
  return JSON.parse(m[0]);
}

const REF_TABLE = FOODS.filter(f => f.tags.includes('ref')).map(f => `${f.portions[0].label} ${f.name}: ${Math.round(f.portions[0].kcal)} kcal, ${Math.round(f.portions[0].protein)} g protein`).join('; ');

async function aiFoodText(text) {
  const r = await gemini({ prompt: `Estimate calories and macros for this food log: "${text.slice(0, 500)}".
Split it into separate foods. Use typical portions when no amount is given. Halal food only.
When a food matches one of these reference values, use them: ${REF_TABLE}.
Reply with JSON only: {"items":[{"name":string,"amount":string,"kcal":number,"protein_g":number,"carbs_g":number,"fat_g":number}],"note":string}` });
  return (r.items || []).filter(i => i && i.name);
}

async function aiMealPhoto(img, hint) {
  return gemini({ img, prompt: `You estimate food calories from photos. Identify each distinct food or drink.
For each, estimate grams and the kcal, protein, carbs and fat for THAT portion, assuming typical home or restaurant preparation (halal).
Include oil that is clearly part of the dish (fried food, curries). Do NOT add extra cooking oil, butter or ghee you cannot see; the user adds that separately.
Use the plate, cutlery and hands for scale. Be realistic, not optimistic.${hint ? `\nThe user says: "${hint.slice(0, 300)}". Trust this for what the foods are and how many.` : ''}
Reply with JSON only: {"items":[{"name":string,"grams":number,"kcal":number,"protein_g":number,"carbs_g":number,"fat_g":number}],"kcal_low":number,"kcal_high":number,"likely_cooked_in_fat":boolean,"note":string}` });
}

/* Nutrition label, product package, or a Factor meal label / Factor app screen. */
async function aiLabel(img) {
  return gemini({ img, prompt: `Read the nutrition information in this photo. It may be a nutrition facts label, a meal kit label, or a screenshot of a meal app (like Factor).
Reply with JSON only: {"name":string|null,"serving_label":string,"serving_grams":number|null,"kcal":number,"protein_g":number,"carbs_g":number|null,"fat_g":number|null,"kcal_per_100g":number|null,"protein_per_100g":number|null,"tags":string[]}
kcal and macros are per serving (one meal for a prepared meal). Convert kJ to kcal if needed (divide by 4.184). tags may include "calorie_smart" or "high_protein" if shown.` });
}

/* VeSync (or any smart scale) result screenshot → all 13 metrics + date/time. */
async function aiScaleShot(img) {
  return gemini({ img, prompt: `This is a screenshot of a smart scale app result screen. Read every metric shown.
Reply with JSON only, using null for anything not shown:
{"datetime":"YYYY-MM-DDTHH:MM" or null,"weight_kg":number|null,"bmi":number|null,"body_fat_pct":number|null,"metabolic_age":number|null,"fat_free_kg":number|null,"subcutaneous_fat_pct":number|null,"visceral_fat":number|null,"body_water_pct":number|null,"skeletal_muscle_pct":number|null,"bone_mass_kg":number|null,"bmr_kcal":number|null,"muscle_mass_kg":number|null,"protein_pct":number|null}
If weights are shown in lb, convert to kg (divide by 2.20462). datetime is the measurement time shown on screen, in local time.` });
}

/* The coach chat: one call per message, so it stays light on the free tier. Returns { reply, chips, actions }. */
/* Forgiving JSON reader: code fences, text around the object, trailing commas, raw line breaks inside strings. */
function parseLooseJSON(txt) {
  let t = String(txt || '').trim().replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '');
  try { return JSON.parse(t); } catch (e) { /* keep trying */ }
  const a = t.indexOf('{'), b = t.lastIndexOf('}');
  if (a >= 0 && b > a) t = t.slice(a, b + 1);
  try { return JSON.parse(t); } catch (e) { /* keep trying */ }
  let out = '', inStr = false, esc = false;
  for (const ch of t) {
    if (inStr) { if (esc) esc = false; else if (ch === '\\') esc = true; else if (ch === '"') inStr = false; else if (ch === '\n') { out += '\\n'; continue; } else if (ch === '\r') continue; }
    else if (ch === '"') inStr = true;
    out += ch;
  }
  return JSON.parse(out.replace(/,\s*([}\]])/g, '$1'));
}
async function aiCoach(system, contents) {
  // JSON mode without a strict schema: tested on the free Flash-Lite models, a big schema made replies slow and garbled.
  let r = null, txt = '';
  for (let attempt = 0; attempt < 2 && !r; attempt++) {
    txt = await gemini({ system, history: contents, json: true, raw: true, temperature: attempt ? 0.2 : 0.5 });
    try { r = parseLooseJSON(txt); } catch (e) { gemini.lastBad = txt; }
  }
  if (!r) { if (!/^\s*[\[{]/.test(txt)) return { reply: txt.trim(), chips: [], actions: [] }; throw new Error('The AI reply couldn’t be read. Try again.'); }
  if (Array.isArray(r)) r = { reply: '', actions: r };
  return { reply: String(r.reply ?? r.message ?? r.text ?? ''), chips: (Array.isArray(r.chips) ? r.chips : []).map(x => String(x).slice(0, 60)).filter(Boolean).slice(0, 4), actions: Array.isArray(r.actions) ? r.actions : [] };
}
