import { get, day, update, updateDay, todayKey } from '../store.js?v=202612301151';
import { isConnected, connectHealth } from '../google.js?v=202612301151';
import { HEALTH_SCOPES } from '../config.js?v=202612301151';
import { todayEvents, quickAdd } from '../calendar.js?v=202612301151';
import { openTasks, completeTask, addTask } from '../tasks.js?v=202612301151';
import { unreadWeek, bookLabel, openBook } from '../book.js?v=202612301151';
import { monthSummary } from './budget.js?v=202612301151';
import { healthReady, healthExpired, syncHealth } from '../health.js?v=202612301151';

const STEP_GOAL = 8000;

export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmtSleep = (m) => (m == null ? '–' : `${Math.floor(m / 60)} h ${String(Math.round(m % 60)).padStart(2, '0')}`);
const fmtTime = (d) => d.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
const slug = (s) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'habitude';

// Cache en mémoire pour ne pas faire clignoter les tuiles en changeant d'onglet
const cache = { events: null, tasks: null, eventsError: null, tasksError: null, healthError: null };
let root = null;
let editingHabits = false;
let editingSleep = false;

/* ---------- Tuiles ---------- */

// Les 7 derniers jours, aujourd'hui compris
const week = () => Array.from({ length: 7 }, (_, i) => {
  const dt = new Date(); dt.setDate(dt.getDate() - 6 + i);
  return { label: dt.toLocaleDateString('fr-FR', { weekday: 'long' }), today: i === 6, ...get().days[todayKey(dt)] };
});

// Barres du sommeil (10 h = pleine hauteur)
const sleepBars = () => `<div class="bars">${week().map((x) =>
    `<span class="${x.today ? 'is-today' : ''}" style="--v:${Math.min(100, (x.sleepMin || 0) / 6)}%" title="${x.label} : ${fmtSleep(x.sleepMin)}"></span>`).join('')}</div>`;

// Anneaux des pas, complets à l'objectif
const stepRings = () => `<div class="rings rings--mini">${week().map((x) => {
    const f = Math.min(1, (x.steps || 0) / STEP_GOAL);
    return `<svg class="ring ${x.today ? 'is-today' : ''}" viewBox="0 0 64 64"><title>${x.label} : ${x.steps != null ? `${x.steps.toLocaleString('fr-FR')} pas` : 'pas de donnée'}</title>
      <circle cx="32" cy="32" r="26" class="ring-bg"/>
      ${f ? `<circle cx="32" cy="32" r="26" class="ring-fill" pathLength="100" stroke-dasharray="${(f * 100).toFixed(1)} 100" transform="rotate(-90 32 32)"/>` : ''}</svg>`;
  }).join('')}</div>`;

function sleepHtml() {
  const d = day();
  const source = d.sleepManual ? 'saisi à la main' : d.sleepMin != null ? 'Pixel Watch' : 'cette nuit';
  const detail = [
    d.sleepScore != null ? `Score ${d.sleepScore}` : null,
    d.sleepDeep != null ? `profond ${fmtSleep(d.sleepDeep)}` : null,
    d.sleepRem != null ? `paradoxal ${fmtSleep(d.sleepRem)}` : null,
  ].filter(Boolean).join(' · ');
  const showForm = editingSleep || (!healthReady() && d.sleepMin == null);
  const form = `
    <form class="row-form" data-form="sleep">
      <input name="h" type="number" min="0" max="14" step="0.25" placeholder="heures" aria-label="Heures de sommeil" class="field"
        value="${d.sleepMin != null ? +(d.sleepMin / 60).toFixed(2) : ''}">
      <input name="s" type="number" min="0" max="100" placeholder="score" aria-label="Score de sommeil" class="field" value="${d.sleepScore ?? ''}">
      <button class="btn-soft" type="submit">OK</button>
    </form>`;
  return `
    <div class="tile-head"><h2 class="tile-title">Sommeil</h2><span class="tile-meta">${source}</span></div>
    <p class="tile-big">${fmtSleep(d.sleepMin)}</p>
    ${detail ? `<p class="tile-sub">${detail}</p>` : ''}
    ${showForm ? '' : sleepBars()}
    <div class="tile-foot">
      ${showForm ? form : ''}
      <div class="link-row">
        ${healthReady() ? '' : `<button class="link-btn" data-action="connect-health">${healthExpired() ? 'Actualiser la montre' : 'Connecter ma montre'}</button>`}
        ${showForm ? '' : `<button class="link-btn" data-action="edit-sleep">Corriger</button>`}
      </div>
      ${cache.healthError ? `<p class="tile-error">${esc(cache.healthError)}</p>` : ''}
    </div>`;
}

function last7(id) {
  const out = [];
  for (let i = 6; i >= 0; i--) {
    const dt = new Date(); dt.setDate(dt.getDate() - i);
    const dd = get().days[todayKey(dt)];
    out.push(`<span class="mini-dot ${dd?.habits?.[id] ? 'on' : ''}" title="${dt.toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric' })}"></span>`);
  }
  return out.join('');
}

function habitsHtml() {
  const { habits } = get();
  const d = day();
  return `
    <div class="tile-head"><h2 class="tile-title">Habitudes</h2>
      <button class="link-btn" data-action="toggle-edit-habits">${editingHabits ? 'Terminé' : 'Gérer'}</button></div>
    <div class="list">
      ${habits.map((h) => `
        <div class="habit-row">
          <button class="habit" type="button" data-habit="${esc(h.id)}" aria-pressed="${Boolean(d.habits?.[h.id])}">
            <span class="check" aria-hidden="true"></span>
            <span class="habit-label">${esc(h.label)}</span>
            <span class="mini-dots" aria-hidden="true">${last7(h.id)}</span>
          </button>
          ${editingHabits ? `<button class="icon-btn" data-remove-habit="${esc(h.id)}" aria-label="Supprimer ${esc(h.label)}">✕</button>` : ''}
        </div>`).join('')}
    </div>
    ${editingHabits || !habits.length ? `
      <form class="row-form tile-foot" data-form="habit">
        <input name="label" class="field" placeholder="Nouvelle habitude…" maxlength="60" required>
        <button class="btn-soft" type="submit">Ajouter</button>
      </form>` : ''}`;
}

function stepsHtml() {
  const d = day();
  return `
    <div class="tile-head"><h2 class="tile-title">Pas</h2></div>
    <p class="tile-big">${d.steps != null ? d.steps.toLocaleString('fr-FR') : '–'}</p>
    <p class="tile-sub">sur ${STEP_GOAL.toLocaleString('fr-FR')}</p>
    ${stepRings()}
    <div class="tile-foot">
      ${healthReady() ? '' : `<form class="row-form" data-form="steps">
        <input name="steps" type="number" min="0" class="field" placeholder="pas" aria-label="Nombre de pas" value="${d.steps ?? ''}">
        <button class="btn-soft" type="submit">OK</button></form>`}
    </div>`;
}

function needsGoogle(what) {
  return `<p class="tile-empty">Connecte-toi à Google (en haut à droite) pour voir ${what}.</p>`;
}

function agendaHtml() {
  let body;
  if (!isConnected() && !cache.events) body = needsGoogle('ton agenda');
  else if (cache.eventsError) body = `<p class="tile-error">${esc(cache.eventsError)}</p>`;
  else if (!cache.events) body = `<p class="tile-empty">Chargement…</p>`;
  else if (!cache.events.length) body = `<p class="tile-empty">Rien de prévu aujourd'hui. Journée libre.</p>`;
  else body = `<ul class="list">${cache.events.map((e) => `
      <li><span class="time">${e.allDay ? 'jour' : fmtTime(e.start)}</span>
        <span class="dot" style="--dot:${esc(e.color || 'var(--jade)')}"></span>
        <span class="ellipsis">${esc(e.title)}</span></li>`).join('')}</ul>`;
  return `
    <div class="tile-head"><h2 class="tile-title">Agenda</h2><span class="tile-meta">aujourd'hui</span></div>
    ${body}
    ${isConnected() ? `<form class="row-form tile-foot" data-form="event">
      <input name="text" class="field" placeholder="Ex. : Dentiste demain 14h" maxlength="120" required aria-label="Ajouter un événement">
      <button class="btn-soft" type="submit">Ajouter</button></form>` : ''}`;
}

function tasksHtml() {
  let body;
  if (!isConnected() && !cache.tasks) body = needsGoogle('tes tâches');
  else if (cache.tasksError) body = `<p class="tile-error">${esc(cache.tasksError)}</p>`;
  else if (!cache.tasks) body = `<p class="tile-empty">Chargement…</p>`;
  else if (!cache.tasks.length) body = `<p class="tile-empty">Aucune tâche en cours.</p>`;
  else body = `<div class="list">${cache.tasks.slice(0, 8).map((t) => `
      <button class="habit task" type="button" data-task="${esc(t.id)}" aria-pressed="false">
        <span class="check" aria-hidden="true"></span>
        <span class="ellipsis">${esc(t.title)}</span>
        ${t.due ? `<span class="tile-meta">${t.due.toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', timeZone: 'UTC' })}</span>` : ''}
      </button>`).join('')}</div>`;
  return `
    <div class="tile-head"><h2 class="tile-title">Tâches</h2><span class="tile-meta">${cache.tasks?.length ? `${cache.tasks.length} en cours` : ''}</span></div>
    ${body}
    ${isConnected() ? `<form class="row-form tile-foot" data-form="task">
      <input name="title" class="field" placeholder="Nouvelle tâche…" maxlength="120" required aria-label="Ajouter une tâche">
      <button class="btn-soft" type="submit">Ajouter</button></form>` : ''}`;
}

function budgetHtml() {
  const m = cache.budget;
  const eur = (n) => (Number(n) || 0).toLocaleString('fr-FR', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 });
  let body;
  if (!isConnected()) body = needsGoogle('ton budget');
  else if (!m) body = `<p class="tile-empty">${cache.budgetError ? 'Budget indisponible pour le moment.' : 'Chargement…'}</p>`;
  else {
    const pct = m.budget ? Math.min(100, (m.spent / m.budget) * 100) : 0;
    body = `
      <p class="tile-big">${eur(m.reste)}</p>
      <p class="tile-sub">reste à vivre, ${eur(m.spent)} dépensés${m.budget ? ` sur ${eur(m.budget)}` : ''}</p>
      ${m.budget ? `<div class="tile-foot"><div class="gauge ${m.spent > m.budget ? 'over' : ''}"><span style="--v:${pct}%"></span></div></div>` : ''}`;
  }
  return `<div class="tile-head"><h2 class="tile-title">Budget du mois</h2></div>${body}`;
}

function menuHtml() {
  const meal = get().meals[todayKey()];
  return `<div><h2 class="tile-title">Au menu</h2><p class="tile-sub">${meal ? esc(meal) : "Rien de prévu aujourd'hui"}</p></div>
    <span class="tile-sub">Voir la semaine</span>`;
}

// Bilan de la semaine écoulée, affiché tant qu'il n'a pas été lu
function weekHtml() {
  const k = unreadWeek();
  return k ? `<button class="tile tile--row" data-tint="semaine" type="button" data-week="${k}" style="--w:12; --h:1; --w-md:6">
    <span><strong class="tile-title">Ton bilan est prêt</strong><br><span class="tile-sub">${bookLabel(k)}</span></span><span class="tile-sub">Lire</span></button>` : '';
}

const TILES = { week: weekHtml, budget: budgetHtml, menu: menuHtml, sleep: sleepHtml, habits: habitsHtml, steps: stepsHtml, agenda: agendaHtml, tasks: tasksHtml };

function paint(...names) {
  if (!root || !root.isConnected) return;
  for (const n of names) {
    const el = root.querySelector(`[data-tile="${n}"]`);
    if (el) el.innerHTML = TILES[n]();
  }
}

/* ---------- Chargements ---------- */

const errMsg = (e, what) =>
  e.status === 403 ? `Accès refusé à ${what}. Reconnecte-toi à Google pour accepter les autorisations.`
    : e.message === 'not-connected' || e.message === 'expired' ? 'Session Google expirée : reconnecte-toi.'
      : `Impossible de charger ${what} pour le moment.`;

async function loadEvents() {
  if (!isConnected()) return;
  try { cache.events = await todayEvents(); cache.eventsError = null; }
  catch (e) { cache.eventsError = errMsg(e, "l'agenda"); }
  paint('agenda');
}

async function loadTasks() {
  if (!isConnected()) return;
  try { cache.tasks = await openTasks(); cache.tasksError = null; }
  catch (e) { cache.tasksError = errMsg(e, 'les tâches'); }
  paint('tasks');
}

async function loadHealth() {
  if (!healthReady()) return;
  const r = await syncHealth();
  cache.healthError = r.ok ? null
    : (r.sleepError === 403 || r.stepsError === 403)
      ? "Google Health refuse l'accès. Vérifie que l'API Google Health est activée dans ton projet Google Cloud."
      : 'Données de la montre indisponibles pour le moment.';
  if (!r.ok && r.detail) cache.healthError += ` (Google : ${r.detail})`;
  paint('sleep', 'steps');
}

async function loadBudgetSummary() {
  if (!isConnected()) return;
  try { cache.budget = await monthSummary(); cache.budgetError = false; }
  catch (e) { console.warn(e); cache.budgetError = true; }
  paint('budget');
}

export function refreshHome() {
  loadEvents(); loadTasks(); loadHealth(); loadBudgetSummary();
}

/* ---------- Rendu + interactions ---------- */

export function renderHome(el) {
  el.innerHTML = `<section class="bento">
    <div data-tile="week" style="display:contents"></div>
    <article class="tile" data-tint="sommeil" data-half data-tile="sleep" style="--w:4; --w-md:3"></article>
    <article class="tile" data-tint="pas" data-half data-tile="steps" style="--w:4; --w-md:3"></article>
    <article class="tile" data-tint="habitudes" data-tile="habits" style="--w:4; --w-md:6"></article>
    <article class="tile" data-tile="agenda" style="--w:4; --w-md:3"></article>
    <article class="tile" data-tile="tasks" style="--w:4; --w-md:3"></article>
    <a class="tile" href="#/budget" data-tint="budget" data-tile="budget" style="--w:4; --w-md:6"></a>
    <a class="tile tile--row" href="#/cuisine" data-tint="noir" data-tile="menu" style="--w:12; --h:1; --w-md:6"></a>
  </section>`;
  root = el.firstElementChild;
  paint(...Object.keys(TILES));

  root.addEventListener('click', onClick);
  root.addEventListener('submit', onSubmit);
  refreshHome();
}

async function onClick(e) {
  const t = e.target.closest('button');
  if (!t || !root.contains(t)) return;

  if (t.dataset.week) {
    openBook(t.dataset.week, { onClose: () => paint('week', 'sleep', 'steps') });
  } else if (t.dataset.habit) {
    const id = t.dataset.habit;
    updateDay((dd) => { dd.habits[id] = !dd.habits[id]; });
    paint('habits');
  } else if (t.dataset.removeHabit) {
    const id = t.dataset.removeHabit;
    update((s) => { s.habits = s.habits.filter((h) => h.id !== id); });
    paint('habits');
  } else if (t.dataset.action === 'toggle-edit-habits') {
    editingHabits = !editingHabits; paint('habits');
  } else if (t.dataset.action === 'edit-sleep') {
    editingSleep = true; paint('sleep');
  } else if (t.dataset.action === 'connect-health') {
    try { await connectHealth(HEALTH_SCOPES); cache.healthError = null; await loadHealth(); }
    catch { cache.healthError = "La connexion à la montre n'a pas abouti."; paint('sleep'); }
  } else if (t.dataset.task) {
    const id = t.dataset.task;
    t.setAttribute('aria-pressed', 'true');
    try {
      await completeTask(id);
      setTimeout(() => { cache.tasks = cache.tasks.filter((x) => x.id !== id); paint('tasks'); }, 500);
    } catch (err) { t.setAttribute('aria-pressed', 'false'); cache.tasksError = errMsg(err, 'les tâches'); paint('tasks'); }
  }
}

async function onSubmit(e) {
  const form = e.target.closest('form[data-form]');
  if (!form) return;
  e.preventDefault();
  const f = new FormData(form);
  const kind = form.dataset.form;

  if (kind === 'sleep') {
    const h = parseFloat(f.get('h')), s = parseInt(f.get('s'), 10);
    updateDay((dd) => {
      dd.sleepMin = Number.isFinite(h) ? Math.round(h * 60) : undefined;
      dd.sleepScore = Number.isFinite(s) ? s : undefined;
      dd.sleepManual = Number.isFinite(h);
    });
    editingSleep = false;
    paint('sleep');
  } else if (kind === 'steps') {
    const n = parseInt(f.get('steps'), 10);
    updateDay((dd) => { dd.steps = Number.isFinite(n) ? n : undefined; });
    paint('steps');
  } else if (kind === 'habit') {
    const label = String(f.get('label') || '').trim();
    if (!label) return;
    update((s) => {
      let id = slug(label), i = 2;
      while (s.habits.some((h) => h.id === id)) id = `${slug(label)}-${i++}`;
      s.habits.push({ id, label });
    });
    paint('habits');
    root.querySelector('[data-form="habit"] input')?.focus();
  } else if (kind === 'task') {
    const title = String(f.get('title') || '').trim();
    if (!title) return;
    form.reset();
    try { await addTask(title); await loadTasks(); }
    catch (err) { cache.tasksError = errMsg(err, 'les tâches'); paint('tasks'); }
  } else if (kind === 'event') {
    const text = String(f.get('text') || '').trim();
    if (!text) return;
    form.reset();
    try { await quickAdd(text); await loadEvents(); }
    catch (err) { cache.eventsError = errMsg(err, "l'agenda"); paint('agenda'); }
  }
}
