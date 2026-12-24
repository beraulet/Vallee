// Google Health (Pixel Watch) : pas du jour et sommeil de la nuit.
import { healthApi as api, healthConnected, healthWasConnected, hasHealthScope } from './google.js?v=202612241013';
import { HEALTH_SCOPES, HEART_SCOPES } from './config.js?v=202612241013';
import { updateDay, todayKey } from './store.js?v=202612241013';

const BASE = 'https://health.googleapis.com/v4/users/me';
const civil = (d) => ({
  date: { year: d.getFullYear(), month: d.getMonth() + 1, day: d.getDate() },
  time: { hours: 0, minutes: 0, seconds: 0, nanos: 0 },
});

export const healthReady = () => healthConnected(HEALTH_SCOPES);
export const heartReady = () => healthReady() && HEART_SCOPES.every(hasHealthScope);
export const healthExpired = () => healthWasConnected() && !healthReady();

// Pas par jour sur une période (max 90 jours côté Google) -> { 'YYYY-MM-DD': pas }
async function stepsRange(from, days) {
  const end = new Date(from); end.setDate(end.getDate() + days);
  const r = await api(`${BASE}/dataTypes/steps/dataPoints:dailyRollUp`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ range: { start: civil(from), end: civil(end) }, windowSizeDays: 1 }),
  });
  const out = {};
  (r.rollupDataPoints || []).forEach((p, i) => {
    const d = p.civilStartTime?.date;
    const key = d ? toKey(d) : todayKey(new Date(from.getFullYear(), from.getMonth(), from.getDate() + i));
    out[key] = Number(p.steps?.countSum ?? 0);
  });
  return out;
}

// Fréquence cardiaque par jour (moyenne, min, max), par tranches de 14 jours (limite Google)
async function heartRange(from, days) {
  const out = {};
  for (let off = 0; off < days; off += 14) {
    const start = new Date(from); start.setDate(start.getDate() + off);
    const end = new Date(start); end.setDate(end.getDate() + Math.min(14, days - off));
    const r = await api(`${BASE}/dataTypes/heart-rate/dataPoints:dailyRollUp`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ range: { start: civil(start), end: civil(end) }, windowSizeDays: 1 }),
    });
    (r.rollupDataPoints || []).forEach((p) => {
      const d = p.civilStartTime?.date;
      const v = Object.values(p).find((x) => x && typeof x === 'object' && 'beatsPerMinuteAvg' in x);
      if (d && v) out[toKey(d)] = { avg: Math.round(v.beatsPerMinuteAvg), min: Math.round(v.beatsPerMinuteMin), max: Math.round(v.beatsPerMinuteMax) };
    });
  }
  return out;
}

const storeHeart = (key, h) => updateDay((d) => { d.hrAvg = h.avg; d.hrMin = h.min; d.hrMax = h.max; }, key, { silent: true });

// Nuits depuis une date -> { 'YYYY-MM-DD' (jour du réveil): { minutes, deep, rem, start, end } }
async function nightsSince(from) {
  const filter = `sleep.interval.civil_end_time >= "${todayKey(from)}"`;
  const all = [];
  let token = '';
  for (let page = 0; page < 8; page++) {
    const r = await api(`${BASE}/dataTypes/sleep/dataPoints?filter=${encodeURIComponent(filter)}&pageSize=25${token ? `&pageToken=${encodeURIComponent(token)}` : ''}`);
    all.push(...(r.dataPoints || []).map((p) => p.sleep).filter((x) => x?.summary));
    token = r.nextPageToken;
    if (!token) break;
  }
  // Google renvoie l'heure de fin en UTC (endTime) : on la ramène à la date locale.
  const endKey = (x) => {
    const civ = x.interval?.civilEndTime?.date;
    if (civ) return toKey(civ);
    return x.interval?.endTime ? todayKey(new Date(x.interval.endTime)) : '';
  };
  const byDay = {};
  all.forEach((x) => { const k = endKey(x); if (k) (byDay[k] ||= []).push(x); });
  const out = {};
  for (const [k, list] of Object.entries(byDay)) {
    // La nuit = la session principale (sinon la plus longue), sans les siestes
    const main = list.filter((x) => x.metadata?.mainSleep);
    const pool = main.length ? main : list;
    const best = pool.reduce((a, b) => (Number(b.summary.minutesAsleep) > Number(a.summary.minutesAsleep) ? b : a));
    const stages = Object.fromEntries((best.summary.stagesSummary || []).map((st) => [String(st.type).toUpperCase(), Number(st.minutes || 0)]));
    out[k] = {
      minutes: Number(best.summary.minutesAsleep), deep: stages.DEEP, rem: stages.REM,
      start: best.interval?.startTime || null, end: best.interval?.endTime || null,
    };
  }
  return out;
}

function storeNight(key, n) {
  updateDay((d) => {
    // On ne remplace pas une saisie manuelle
    if (d.sleepManual) return;
    d.sleepMin = n.minutes; d.sleepDeep = n.deep; d.sleepRem = n.rem;
    d.sleepStart = n.start; d.sleepEnd = n.end;
  }, key, { silent: true });
}

// Message renvoyé par Google, pour comprendre un refus
function detail(e) {
  try { const j = JSON.parse(e.body); return [j.error?.status, j.error?.message].filter(Boolean).join(' : '); }
  catch { return e.body ? String(e.body).slice(0, 200) : String(e.message || e); }
}

const toKey = (d) => `${d.year}-${String(d.month).padStart(2, '0')}-${String(d.day).padStart(2, '0')}`;

export async function syncHealth() {
  if (!healthReady()) return { ok: false, reason: 'scopes' };
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const out = { ok: true };
  try {
    const s = (await stepsRange(today, 1))[todayKey(today)];
    if (s != null) updateDay((d) => { d.steps = s; }, todayKey(today), { silent: true });
  } catch (e) { out.ok = false; out.stepsError = e.status || e.message; out.detail = detail(e); }
  try {
    const y = new Date(today); y.setDate(y.getDate() - 1);
    const n = (await nightsSince(y))[todayKey(today)];
    if (n) storeNight(todayKey(today), n);
  } catch (e) { out.ok = false; out.sleepError = e.status || e.message; out.detail ||= detail(e); }
  if (heartReady()) {
    try { const h = (await heartRange(today, 1))[todayKey(today)]; if (h) storeHeart(todayKey(today), h); }
    catch (e) { console.warn('cœur', detail(e)); }
  }
  return out;
}

// Historique des 30 derniers jours (une fois toutes les 6 h au plus)
const histKey = () => `vallee:healthHistoryAt${heartReady() ? ':coeur' : ''}`;
export async function syncHistory({ force = false } = {}) {
  if (!healthReady()) return { ok: false, reason: 'scopes' };
  if (!force && Date.now() - Number(localStorage.getItem(histKey()) || 0) < 6 * 3600e3) return { ok: true, skipped: true };
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const from = new Date(today); from.setDate(from.getDate() - 30);
  const out = { ok: true };
  try {
    const st = await stepsRange(from, 31);
    for (const [k, v] of Object.entries(st)) updateDay((d) => { d.steps = v; }, k, { silent: true });
  } catch (e) { out.ok = false; out.detail = detail(e); }
  try {
    const nights = await nightsSince(from);
    for (const [k, n] of Object.entries(nights)) storeNight(k, n);
  } catch (e) { out.ok = false; out.detail ||= detail(e); }
  if (heartReady()) {
    try { const hr = await heartRange(from, 31); for (const [k, h] of Object.entries(hr)) storeHeart(k, h); }
    catch (e) { console.warn('cœur', detail(e)); }
  }
  if (out.ok) localStorage.setItem(histKey(), String(Date.now()));
  return out;
}
