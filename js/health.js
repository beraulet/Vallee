// Google Health (Pixel Watch) : pas du jour et sommeil de la nuit.
import { healthApi as api, healthConnected, healthWasConnected } from './google.js?v=202612240833';
import { HEALTH_SCOPES } from './config.js?v=202612240833';
import { updateDay, todayKey } from './store.js?v=202612240833';

const BASE = 'https://health.googleapis.com/v4/users/me';
const civil = (d) => ({
  date: { year: d.getFullYear(), month: d.getMonth() + 1, day: d.getDate() },
  time: { hours: 0, minutes: 0, seconds: 0, nanos: 0 },
});

export const healthReady = () => healthConnected(HEALTH_SCOPES);
export const healthExpired = () => healthWasConnected() && !healthReady();

async function steps(today) {
  const end = new Date(today); end.setDate(end.getDate() + 1);
  const r = await api(`${BASE}/dataTypes/steps/dataPoints:dailyRollUp`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ range: { start: civil(today), end: civil(end) }, windowSizeDays: 1 }),
  });
  const p = r.rollupDataPoints?.[0];
  return p ? Number(p.steps?.countSum ?? 0) : null;
}

async function lastNight(today) {
  const y = new Date(today); y.setDate(y.getDate() - 1);
  const filter = `sleep.interval.civil_end_time >= "${todayKey(y)}"`;
  const r = await api(`${BASE}/dataTypes/sleep/dataPoints?filter=${encodeURIComponent(filter)}&pageSize=25`);
  const key = todayKey(today);
  // La nuit = la session principale (sinon la plus longue) qui se termine aujourd'hui.
  // Google renvoie l'heure de fin en UTC (endTime) : on la ramène à la date locale.
  const endKey = (s) => {
    const civ = s.interval?.civilEndTime?.date;
    if (civ) return toKey(civ);
    const t = s.interval?.endTime;
    return t ? todayKey(new Date(t)) : '';
  };
  const sessions = (r.dataPoints || [])
    .map((p) => p.sleep)
    .filter((s) => s?.summary && endKey(s) === key);
  const main = sessions.filter((s) => s.metadata?.mainSleep);
  if (main.length) sessions.splice(0, sessions.length, ...main);
  if (!sessions.length) return null;
  const best = sessions.reduce((a, b) => (Number(b.summary.minutesAsleep) > Number(a.summary.minutesAsleep) ? b : a));
  const stages = Object.fromEntries((best.summary.stagesSummary || []).map((s) => [String(s.type).toUpperCase(), Number(s.minutes || 0)]));
  return { minutes: Number(best.summary.minutesAsleep), deep: stages.DEEP, rem: stages.REM };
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
    const s = await steps(today);
    if (s != null) updateDay((d) => { d.steps = s; }, todayKey(today), { silent: true });
  } catch (e) { out.ok = false; out.stepsError = e.status || e.message; out.detail = detail(e); }
  try {
    const n = await lastNight(today);
    if (n) updateDay((d) => {
      // On ne remplace pas une saisie manuelle
      if (!d.sleepManual) { d.sleepMin = n.minutes; d.sleepDeep = n.deep; d.sleepRem = n.rem; }
    }, todayKey(today), { silent: true });
  } catch (e) { out.ok = false; out.sleepError = e.status || e.message; out.detail ||= detail(e); }
  return out;
}
