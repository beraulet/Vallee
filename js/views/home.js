import { hasPainted, isMobileScene, renderPainted, lightFireflies, vignette, applyVignettes } from '../scene.js?v=202612260843';
import { renderValley, seasonOf, momentOf } from '../valley.js?v=202612260843';
import { get, day, update, updateDay, todayKey } from '../store.js?v=202612260843';
import { applyAmbiance } from '../ambiance.js?v=202612260843';
import { isConnected, connectHealth } from '../google.js?v=202612260843';
import { HEALTH_SCOPES } from '../config.js?v=202612260843';
import { todayEvents, quickAdd } from '../calendar.js?v=202612260843';
import { openTasks, completeTask, addTask } from '../tasks.js?v=202612260843';
import { jarHtml } from '../jar.js?v=202612260843';
import { unreadWeek, bookLabel, openBook } from '../book.js?v=202612260843';
import { potHtml } from '../pot.js?v=202612260843';
import { monthSummary } from './budget.js?v=202612260843';
import { healthReady, healthExpired, syncHealth } from '../health.js?v=202612260843';

const SEASON_LABEL = { hiver: 'Hiver', printemps: 'Printemps', ete: 'Été', automne: 'Automne' };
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

/* ---------- Vallée ---------- */

function growth() {
  const { habits } = get();
  const d = day();
  if (!habits.length) return 0;
  return habits.filter((h) => d.habits?.[h.id]).length / habits.length;
}

let resizeBound = false;
export function paintValley() {
  if (!resizeBound) {
    resizeBound = true;
    addEventListener('resize', () => paintValley());
    // Le ciel évolue au fil de la journée
    setInterval(() => { if (document.documentElement.dataset.moment !== momentOf()) paintValley(); }, 5 * 60 * 1000);
  }
  const bg = document.getElementById('valley-bg');
  const forced = new URLSearchParams(location.search).get('moment');
  const moment = ['matin', 'jour', 'soir', 'nuit'].includes(forced) ? forced : momentOf();
  document.documentElement.dataset.moment = moment;
  const aspect = innerWidth / innerHeight;
  if (!bg) return;
  if (!hasPainted()) { bg.innerHTML = renderValley({ growth: growth(), season: seasonOf(), moment, aspect }); return; }
  // On ne redessine la scène que si l'image ou la lumière change, sinon les animations repartiraient à zéro
  const key = `${moment}-${isMobileScene(aspect)}`;
  if (bg.dataset.scene !== key) { bg.innerHTML = renderPainted({ moment, aspect }); bg.dataset.scene = key; }
  lightFireflies(bg, growth());
}

/* ---------- Tuiles ---------- */

function heroHtml() {
  const { habits } = get();
  const d = day();
  const done = habits.filter((h) => d.habits?.[h.id]).length;
  return `
    <span class="chip">${SEASON_LABEL[seasonOf()]}<span class="long"> dans la vallée</span></span>
    <span class="chip">${done}/${habits.length} habitude${habits.length > 1 ? 's' : ''}</span>`;
}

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
    <p class="tile-sub">${detail || '&nbsp;'}</p>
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

// L'eau se « remplit » au lieu d'être cochée
const isWater = (h) => h.kind === 'water' || h.id === 'eau-matin';
const BOTTLE = `
  <svg class="bottle" viewBox="0 0 28 44" aria-hidden="true">
    <defs><clipPath id="bottle-in"><path d="M10 6h8v5c0 1.5 4 3 4 7v20a3 3 0 0 1-3 3H9a3 3 0 0 1-3-3V18c0-4 4-5.5 4-7Z"/></clipPath></defs>
    <rect x="9.5" y="1.5" width="9" height="4.5" rx="1.5" class="bottle-cap"/>
    <g clip-path="url(#bottle-in)">
      <rect class="bottle-water" x="0" y="14" width="28" height="30"/>
      <path class="bottle-wave" d="M0 15 q3.5 -2 7 0 t7 0 t7 0 t7 0 v4 H0Z"/>
      <circle class="bottle-bubble" cx="11" cy="34" r="1.2"/><circle class="bottle-bubble b2" cx="17" cy="37" r="0.9"/>
    </g>
    <path d="M10 6h8v5c0 1.5 4 3 4 7v20a3 3 0 0 1-3 3H9a3 3 0 0 1-3-3V18c0-4 4-5.5 4-7Z" class="bottle-glass"/>
    <path d="M9 20v14" class="bottle-shine"/>
  </svg>`;

function habitsHtml() {
  const { habits } = get();
  const d = day();
  return `
    <div class="tile-head"><h2 class="tile-title">Habitudes</h2>
      <button class="link-btn" data-action="toggle-edit-habits">${editingHabits ? 'Terminé' : 'Gérer'}</button></div>
    <div class="list">
      ${habits.map((h) => `
        <div class="habit-row">
          <button class="habit ${isWater(h) ? 'habit--water' : ''}" type="button" data-habit="${esc(h.id)}" aria-pressed="${Boolean(d.habits?.[h.id])}">
            ${isWater(h) ? BOTTLE : '<span class="check" aria-hidden="true"></span>'}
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
  const pct = d.steps != null ? Math.min(100, (d.steps / STEP_GOAL) * 100) : 0;
  return `
    <div class="tile-head"><h2 class="tile-title">Pas</h2><span class="tile-meta">objectif ${STEP_GOAL.toLocaleString('fr-FR')}</span></div>
    <p class="tile-big">${d.steps != null ? d.steps.toLocaleString('fr-FR') : '–'}</p>
    <div class="tile-foot">
      <div class="gauge"><span style="--v:${pct}%"></span></div>
      ${healthReady() ? '' : `<form class="row-form" data-form="steps" style="margin-top:8px">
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

// Dernier niveau connu du bocal, pour l'afficher même quand la session Google a expiré
const JAR_KEY = 'vallee:jar';
function jarLevel() {
  const month = todayKey().slice(0, 7);
  if (cache.budget) return { known: cache.budget.rate != null, rate: cache.budget.rate, connected: true };
  try {
    const saved = JSON.parse(localStorage.getItem(JAR_KEY));
    if (saved?.month === month && saved.rate != null) return { known: true, rate: saved.rate, connected: true };
  } catch { /* rien d'enregistré */ }
  return { known: false, connected: isConnected() };
}

// Le bocal et le chaudron, posés dans l'herbe : pas de tuile, juste leur niveau. Le détail est dans leurs onglets.
function keepsakesHtml() {
  const jar = jarLevel();
  const jarText = jar.known ? `Budget : il reste ${Math.max(0, Math.round(jar.rate * 100))} % des revenus du mois`
    : jar.connected ? 'Budget : renseigne ton salaire pour remplir le bocal' : 'Budget : connecte-toi à Google pour remplir le bocal';
  const meal = get().meals[todayKey()];
  const mealText = meal ? `Au menu : ${meal}` : "Aucun repas prévu aujourd'hui";
  const week = unreadWeek();
  return `
    ${week ? `<button class="keepsake keepsake--book" type="button" data-week="${week}" title="${bookLabel(week)}">
      <img src="assets/vignettes/agenda.webp" alt=""><span class="chip">Ta semaine</span></button>` : ''}
    <a class="keepsake" href="#/budget" aria-label="${esc(jarText)}" title="${esc(jarText)}">${jarHtml(jar.rate)}</a>
    <a class="keepsake" href="#/cuisine" aria-label="${esc(mealText)}" title="${esc(mealText)}">${potHtml(Boolean(meal))}</a>`;
}

const TILES = { keepsakes: keepsakesHtml, hero: heroHtml, sleep: sleepHtml, habits: habitsHtml, steps: stepsHtml, agenda: agendaHtml, tasks: tasksHtml };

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
  applyAmbiance();
  paint('sleep', 'steps');
}

async function loadBudgetSummary() {
  if (!isConnected()) return;
  const before = jarLevel().rate;
  try {
    cache.budget = await monthSummary();
    localStorage.setItem(JAR_KEY, JSON.stringify({ month: todayKey().slice(0, 7), rate: cache.budget.rate }));
  } catch (e) { console.warn(e); }
  if (jarLevel().rate !== before) paint('keepsakes');
}

export function refreshHome() {
  loadEvents(); loadTasks(); loadHealth(); loadBudgetSummary();
}

/* ---------- Rendu + interactions ---------- */

export function renderHome(el) {
  paintValley();
  el.innerHTML = `<div class="home">
  <div class="hero">
    <div class="hero-chips" data-tile="hero"></div>
    <div class="keepsakes" data-tile="keepsakes"></div>
  </div>
  <section class="bento">
    <article class="tile" data-tint="mist" data-tile="sleep" ${vignette('sommeil')} style="--w:4; --h:2; --w-md:3"></article>
    <article class="tile" data-tint="honey" data-tile="habits" ${vignette('habitudes')} style="--w:5; --h:2; --w-md:3"></article>
    <article class="tile" data-tint="sage" data-tile="steps" ${vignette('pas')} style="--w:3; --h:2; --w-md:6"></article>
    <article class="tile" data-tint="jade" data-tile="agenda" ${vignette('agenda')} style="--w:6; --h:3; --w-md:6"></article>
    <article class="tile" data-tint="blossom" data-tile="tasks" ${vignette('taches')} style="--w:6; --h:3; --w-md:6"></article>
  </section></div>`;
  root = el.firstElementChild;
  applyVignettes(root);
  paint(...Object.keys(TILES));

  root.addEventListener('click', onClick);
  root.addEventListener('submit', onSubmit);
  refreshHome();
}

async function onClick(e) {
  const t = e.target.closest('button');
  if (!t || !root.contains(t)) return;

  if (t.dataset.week) {
    openBook(t.dataset.week, { onClose: () => paint('keepsakes', 'sleep', 'steps') });
  } else if (t.dataset.habit) {
    const id = t.dataset.habit;
    updateDay((dd) => { dd.habits[id] = !dd.habits[id]; });
    paint('habits', 'hero'); paintValley();
  } else if (t.dataset.removeHabit) {
    const id = t.dataset.removeHabit;
    update((s) => { s.habits = s.habits.filter((h) => h.id !== id); });
    paint('habits', 'hero'); paintValley();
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
    applyAmbiance(); paint('sleep');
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
    paint('habits', 'hero'); paintValley();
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
