// La page du dimanche : raconte une semaine (lundi → dimanche) à partir des données de l'app.
// Calcul pur, sans affichage ni réseau. Une donnée absente n'est jamais racontée.
import { todayKey } from './store.js?v=202612260843';

const STEP_GOAL = 8000;
const GOOD_NIGHT = 7 * 60;
const SHORT_NIGHT = 6 * 60;

export const addDays = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
export const mondayOf = (d) => addDays(d, -((d.getDay() + 6) % 7));
export const fromKey = (k) => { const [y, m, d] = k.split('-').map(Number); return new Date(y, m - 1, d); };

// Dernière semaine racontable : celle en cours si on est dimanche, sinon la précédente
export const latestWeek = (now = new Date()) => (now.getDay() === 0 ? mondayOf(now) : addDays(mondayOf(now), -7));

const span = (from, n) => Array.from({ length: n }, (_, i) => addDays(from, i));
const avg = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null);
const sum = (a) => a.reduce((x, y) => x + y, 0);
const fmtN = (n) => Math.round(n).toLocaleString('fr-FR');
const round100 = (n) => Math.round(n / 100) * 100;
const eur = (n) => Math.round(n).toLocaleString('fr-FR', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 });
const fmtH = (min) => { const m = Math.round(min); return `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')}`; };
const weekday = (d) => d.toLocaleDateString('fr-FR', { weekday: 'long' });
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const NUM = ['zéro', 'une', 'deux', 'trois', 'quatre', 'cinq', 'six', 'sept'];
const plural = (n, one, many = `${one}s`) => `${NUM[n] || n} ${n > 1 ? many : one}`;

export function weekTitle(monday) {
  const end = addDays(monday, 6);
  const month = (d) => d.toLocaleDateString('fr-FR', { month: 'long' });
  const first = (d) => (d.getDate() === 1 ? '1er' : d.getDate());
  return monday.getMonth() === end.getMonth()
    ? `Semaine du ${first(monday)} au ${end.getDate()} ${month(end)}`
    : `Semaine du ${first(monday)} ${month(monday)} au ${first(end)} ${month(end)}`;
}

// Mesures d'une période. Les pas du jour en cours sont ignorés : la journée n'est pas finie.
function measure(state, dates, now) {
  const today = todayKey(now);
  const rows = dates.filter((d) => todayKey(d) <= today).map((d) => {
    const k = todayKey(d);
    const x = state.days[k] || {};
    return {
      d, k, sleep: x.sleepMin ?? null,
      steps: k !== today && x.steps ? x.steps : null, // 0 pas : montre pas portée
      habits: x.habits || {}, meal: state.meals?.[k] || null,
    };
  });
  return {
    rows,
    nights: rows.filter((r) => r.sleep != null),
    walks: rows.filter((r) => r.steps != null),
    meals: rows.filter((r) => r.meal),
    ticks: (id) => rows.filter((r) => r.habits[id]).length,
  };
}

export function hasWeek(state, monday, now = new Date()) {
  const m = measure(state, span(monday, 7), now);
  return Boolean(m.nights.length || m.walks.length || m.meals.length || state.habits.some((h) => m.ticks(h.id)));
}

// Dépenses du quotidien : sans les dépenses fixes confirmées chaque mois
const dailySpend = (expenses, dates) => {
  const keys = new Set(dates.map((d) => todayKey(d)));
  const list = expenses.filter((e) => keys.has(e.date) && !e.origin?.startsWith('rec:'));
  return { count: list.length, total: sum(list.map((e) => e.amount)) };
};

/* ---------- Récit ---------- */

function sleepSentence({ nights }) {
  if (!nights.length) return null;
  const short = nights.filter((n) => n.sleep < SHORT_NIGHT).length;
  const good = nights.filter((n) => n.sleep >= GOOD_NIGHT).length;
  const mean = `${fmtH(avg(nights.map((n) => n.sleep)))} de sommeil en moyenne`;
  if (short >= 3) return `La brume est restée un moment sur la vallée : ${plural(short, 'nuit courte', 'nuits courtes')}, et ${mean}.`;
  if (good > nights.length / 2) return `Le ciel était clair presque toute la semaine, avec ${mean}.`;
  if (short) return `Un peu de brume, avec ${plural(short, 'nuit courte', 'nuits courtes')}, puis une lumière plus douce : ${mean}.`;
  return `Une lumière douce a baigné la vallée, avec ${mean}.`;
}

function walkSentence({ walks }) {
  if (!walks.length) return null;
  const best = walks.reduce((a, b) => (b.steps > a.steps ? b : a));
  const reached = walks.filter((w) => w.steps >= STEP_GOAL).length;
  const goal = reached ? ` L'objectif de ${fmtN(STEP_GOAL)} pas a été atteint ${reached} jour${reached > 1 ? 's' : ''}.` : '';
  return `${cap(weekday(best.d))}, les bottes sont allées le plus loin : ${fmtN(best.steps)} pas.${goal}`;
}

function habitSentence(m, habits) {
  const total = sum(habits.map((h) => m.ticks(h.id)));
  if (!total) return null;
  return `Tu as pris soin de tes habitudes ${total} fois.`;
}

function mealSentence({ meals }) {
  if (!meals.length) return null;
  return meals.length === 1 ? `Le chaudron a servi une fois, pour « ${meals[0].meal} ».` : `Le chaudron a servi ${meals.length} fois, dont une pour « ${meals[0].meal} ».`;
}

/* ---------- Ce que la vallée a remarqué ---------- */

// Compare deux groupes de jours, seulement s'ils sont assez fournis pour que l'écart veuille dire quelque chose
function contrast(a, b, minDays) {
  return a.length >= minDays && b.length >= minDays ? avg(a) - avg(b) : null;
}

function findings(state, m, prev, month, expenses, weekDates) {
  const out = [];

  const known = month.rows.filter((r) => r.sleep != null && r.steps != null);
  const gap = contrast(known.filter((r) => r.sleep >= GOOD_NIGHT).map((r) => r.steps), known.filter((r) => r.sleep < GOOD_NIGHT).map((r) => r.steps), 4);
  if (gap != null && Math.abs(gap) >= 800) {
    out.push({ icon: 'pas', lead: 'Sur 30 jours, après une nuit de 7 h ou plus, tu marches en moyenne', strong: `${fmtN(round100(Math.abs(gap)))} pas de ${gap > 0 ? 'plus' : 'moins'}`, tail: ' dans la journée.' });
  }

  const best = state.habits.map((h) => ({ h, n: m.ticks(h.id), before: prev.ticks(h.id) })).sort((a, b) => b.n - a.n)[0];
  if (best?.n >= 3) {
    out.push({ icon: 'habitudes', lead: `« ${best.h.label} » :`, strong: `${best.n} jours sur 7`, tail: best.before && best.n > best.before ? `, contre ${best.before} la semaine d'avant.` : '.' });
  }

  if (expenses) {
    const now = dailySpend(expenses, weekDates);
    const before = dailySpend(expenses, weekDates.map((d) => addDays(d, -7)));
    const eatOut = (r) => sum(expenses.filter((e) => e.date === r.k && /restaurant/i.test(e.category)).map((e) => e.amount));
    const start = expenses.reduce((a, e) => (e.date < a ? e.date : a), '9999');
    const tracked = month.rows.filter((r) => r.k >= start); // avant la première dépense notée, on ne sait rien
    const meals = contrast(tracked.filter((r) => !r.meal).map(eatOut), tracked.filter((r) => r.meal).map(eatOut), 4);
    if (meals != null && meals >= 2) {
      out.push({ icon: 'chaudron-plein', lead: 'Sur 30 jours, quand un repas est prévu, tu dépenses en moyenne', strong: `${eur(meals)} de moins au restaurant`, tail: ' ce jour-là.' });
    } else if (now.count) {
      const diff = now.total - before.total;
      const cmp = before.count && start <= todayKey(addDays(weekDates[0], -7)) && Math.abs(diff) >= 5 ? `, soit ${eur(Math.abs(diff))} de ${diff < 0 ? 'moins' : 'plus'} que la semaine d'avant.` : '.';
      out.push({ icon: 'bocal', lead: 'Hors dépenses fixes, tu as dépensé', strong: eur(now.total), tail: cmp });
    }
  }

  if (out.length < 3 && m.nights.length >= 4 && prev.nights.length >= 4) {
    const diff = avg(m.nights.map((n) => n.sleep)) - avg(prev.nights.map((n) => n.sleep));
    if (Math.abs(diff) >= 15) out.push({ icon: 'sommeil', lead: 'Tes nuits ont été plus', strong: `${diff > 0 ? 'longues' : 'courtes'} de ${Math.round(Math.abs(diff))} min`, tail: ' en moyenne que la semaine d\'avant.' });
  }
  if (out.length < 3 && m.walks.length >= 3 && !out.some((f) => f.icon === 'pas')) {
    out.push({ icon: 'pas', lead: 'Tu as marché en moyenne', strong: `${fmtN(avg(m.walks.map((w) => w.steps)))} pas`, tail: ' par jour.' });
  }
  return out.slice(0, 3);
}

// Une seule proposition, la plus utile, jamais un reproche
function nextStep(state, m) {
  const sleep = avg(m.nights.map((n) => n.sleep));
  if (sleep != null && sleep < 390) return 'éteindre la lanterne un peu plus tôt, un soir ou deux.';
  const steps = avg(m.walks.map((w) => w.steps));
  if (steps != null && steps < STEP_GOAL * 0.75) return 'une balade de plus, même courte.';
  const quiet = state.habits.map((h) => ({ h, n: m.ticks(h.id) })).filter((x) => x.n < 4).sort((a, b) => a.n - b.n)[0];
  if (quiet) return `« ${quiet.h.label} », ne serait-ce qu'une fois de plus.`;
  return 'continuer à ce rythme, il te va bien.';
}

export function weekStory(state, monday, { expenses = null, now = new Date() } = {}) {
  const dates = span(monday, 7);
  const m = measure(state, dates, now);
  const prev = measure(state, span(addDays(monday, -7), 7), now);
  const month = measure(state, span(addDays(monday, -23), 30), now);
  return {
    title: weekTitle(monday),
    story: [sleepSentence(m), walkSentence(m), habitSentence(m, state.habits), mealSentence(m)].filter(Boolean),
    findings: findings(state, m, prev, month, expenses, dates),
    next: nextStep(state, m),
  };
}
