// Journée : trois moments en temps réel. Noir = impératifs (Google Agenda), couleur pleine = blocs posés à heure fixe,
// pointillés = flottants rattachés à un moment, sans heure.
import { get, update, todayKey, day } from '../store.js?v=202612301116';
import { isConnected } from '../google.js?v=202612301116';
import { todayEvents } from '../calendar.js?v=202612301116';
import { esc } from './home.js?v=202612301116';

const MOMENTS = [
  { id: 'matin', label: 'Matin', from: 0, to: 720 },
  { id: 'aprem', label: 'Après-midi', from: 720, to: 1080 },
  { id: 'soir', label: 'Soir', from: 1080, to: 1440 },
];
const IDEAS = ['Courses', 'Déjeuner', 'Dîner', 'Détente', 'Ménage'];
const PLACES = ['Chez moi', 'Bibliothèque'];
const EVENTS_EVERY = 5 * 60 * 1000;

let root = null;
let offset = 0;            // 0 = aujourd'hui, 1 = demain
let shownKey = '';
let timer = null;
const events = {};         // date -> { list, error, at }

const pad = (n) => String(n).padStart(2, '0');
const hhmm = (m) => `${pad(Math.floor(m / 60))}:${pad(m % 60)}`;
const toMin = (t) => { const [h, m] = String(t).split(':').map(Number); return h * 60 + m; };
const dateAt = (n) => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), d.getDate() + n); };
const nowMin = () => { const d = new Date(); return d.getHours() * 60 + d.getMinutes(); };
const key = () => todayKey(dateAt(offset));
const plan = (k = key()) => get().plans?.[k] || [];

// La couleur se déduit du nom, pour ne pas avoir à la choisir
function tint(it) {
  const t = it.title.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  if (it.kind === 'bloc') return /travail|boulot/.test(t) ? 'sommeil' : 'semaine';
  if (/course|marche|achat/.test(t)) return 'habitudes';
  if (/repas|dejeuner|diner|cuisin|gouter/.test(t)) return 'budget';
  if (/detente|repos|pause|sport|balade|lecture|film|serie|sieste/.test(t)) return 'pas';
  return 'coeur';
}

// Événements de l'agenda ramenés en minutes dans la journée affichée
function imperatives(k = key()) {
  const from = dateAt(offset), to = dateAt(offset + 1);
  return (events[k]?.list || []).filter((e) => !e.allDay && e.start && e.end && e.end > from && e.start < to).map((e) => ({
    kind: 'imperatif', title: e.title, link: e.link,
    a: e.start < from ? 0 : e.start.getHours() * 60 + e.start.getMinutes(),
    b: e.end >= to ? 1440 : e.end.getHours() * 60 + e.end.getMinutes(),
  }));
}

function fixed() {
  const mine = plan().filter((p) => p.kind === 'bloc').map((p) => ({ ...p, a: toMin(p.start), b: toMin(p.end) }));
  return [...imperatives(), ...mine].sort((x, y) => x.a - y.a || y.b - x.b);
}

// Ce qu'une colonne contient, dans l'ordre. Un créneau à cheval sur deux moments apparaît dans les deux.
// Les flottants n'ont pas d'heure : « rang » ne sert qu'à garder leur place entre les autres.
function column(m) {
  const slots = fixed().filter((i) => i.a < m.to && i.b > m.from)
    .map((i) => ({ ...i, from: Math.max(i.a, m.from), until: Math.min(i.b, m.to), rang: Math.max(i.a, m.from) }));
  const floats = plan().filter((p) => p.kind === 'flottant' && p.moment === m.id);
  return [...slots, ...floats].sort((x, y) => x.rang - y.rang);
}

const momentNow = () => MOMENTS.find((m) => nowMin() < m.to);

/* ---------- Dessin ---------- */

const hours = (it) => `${hhmm(it.a)} à ${it.b === 1440 ? 'minuit' : hhmm(it.b)}`;

function slotHtml(it) {
  const now = nowMin(), live = !offset && it.from <= now && it.until > now;
  const cls = ['slot', it.kind === 'imperatif' ? 'slot--imp' : '', !offset && it.until <= now ? 'is-past' : '', live ? 'is-now' : ''].join(' ');
  const attrs = `class="${cls}" data-rang="${it.rang}" style="--long:${it.until - it.from}; --fait:${live ? (((now - it.from) / (it.until - it.from)) * 100).toFixed(1) : 0}%"`;
  const inner = `<strong>${esc(it.title)}${it.from > it.a ? ' <small>(suite)</small>' : ''}</strong>
    <span>${esc([it.place, hours(it)].filter(Boolean).join(', '))}</span>
    ${live ? `<span class="slot-live"><b>En cours</b><span>jusqu'à ${it.b === 1440 ? 'minuit' : hhmm(it.b)}</span></span>` : ''}`;
  if (it.kind !== 'imperatif') return `<button type="button" ${attrs} data-edit="${esc(it.id)}" data-tint="${tint(it)}">${inner}</button>`;
  return /^https:/.test(it.link || '')
    ? `<a ${attrs} href="${esc(it.link)}" target="_blank" rel="noopener">${inner}</a>`
    : `<div ${attrs}>${inner}</div>`;
}

const floatHtml = (p) => `<div class="float ${p.done ? 'is-done' : ''}" data-tint="${tint(p)}" data-rang="${p.rang}" draggable="true" data-id="${esc(p.id)}">
    <button type="button" class="check" data-done="${esc(p.id)}" aria-pressed="${Boolean(p.done)}" aria-label="Fait : ${esc(p.title)}"></button>
    <button type="button" class="float-title" data-edit="${esc(p.id)}">${esc(p.title)}</button>
  </div>`;

function columnHtml(m) {
  const now = nowMin(), here = !offset && momentNow() === m;
  const items = column(m);
  const html = items.map((it) => (it.kind === 'flottant' ? floatHtml(it) : slotHtml(it)));
  // Temps libre : un repère rouge se place avant le prochain créneau à heure fixe
  if (here && !items.some((i) => i.kind !== 'flottant' && i.from <= now && i.until > now)) {
    const next = items.findIndex((i) => i.kind !== 'flottant' && i.from > now);
    html.splice(next < 0 ? html.length : next, 0, `<div class="day-now"><span>${hhmm(now)}, temps libre</span></div>`);
  }
  return `<section class="day-col" data-moment="${m.id}">
    <div class="day-col-head"><h2>${m.label}</h2>${here ? `<span class="day-here">${hhmm(now)}</span>` : ''}
      <button type="button" class="icon-btn" data-add-float="${m.id}" aria-label="Ajouter un flottant : ${m.label}">+</button></div>
    ${html.join('') || '<p class="tile-empty">Rien de prévu.</p>'}
  </section>`;
}

function notesHtml() {
  const k = key(), ev = events[k];
  const out = (ev?.list || []).filter((e) => e.allDay).map((e) => `<span class="chip">${esc(e.title)}</span>`);
  const meal = get().meals[k];
  if (meal) out.push(`<a class="chip" href="#/cuisine">Au menu : ${esc(meal)}</a>`);
  const { habits } = get();
  if (!offset && habits.length) out.push(`<a class="chip" href="#/accueil">Habitudes : ${habits.filter((h) => day().habits?.[h.id]).length} sur ${habits.length}</a>`);
  if (!isConnected() && !ev?.list) out.push('<span class="tile-sub">Connecte-toi à Google pour voir tes impératifs.</span>');
  else if (ev?.error) out.push(`<span class="tile-error">${esc(ev.error)}</span>`);
  return out.join('');
}

function paint() {
  if (!root?.isConnected) return;
  shownKey = key();
  root.querySelectorAll('[data-offset]').forEach((b) => b.setAttribute('aria-pressed', String(Number(b.dataset.offset) === offset)));
  root.querySelector('[data-part="cols"]').innerHTML = MOMENTS.map(columnHtml).join('');
  root.querySelector('[data-part="notes"]').innerHTML = notesHtml();
}

/* ---------- Agenda ---------- */

async function loadEvents() {
  if (!isConnected()) return;
  const k = key(), date = dateAt(offset);
  try { events[k] = { list: await todayEvents(date), at: Date.now() }; }
  catch (e) {
    console.warn('Journée', e);
    const expired = e.message === 'not-connected' || e.message === 'expired';
    events[k] = { ...events[k], at: Date.now(), error: expired ? 'Session Google expirée : reconnecte-toi.' : "Impossible de charger l'agenda pour le moment." };
  }
  if (root?.isConnected && k === key() && !dragging) repaint();
}

export function refreshDay() { if (root?.isConnected) loadEvents(); }

function tick() {
  if (!root?.isConnected) { clearInterval(timer); timer = null; return; }
  if (document.hidden || dragging) return;
  const changed = shownKey !== key();
  repaint();
  if (changed || Date.now() - (events[key()]?.at || 0) > EVENTS_EVERY) loadEvents();
}

// Redessine sans perdre le focus clavier
function repaint() {
  const a = root.contains(document.activeElement) ? document.activeElement : null;
  const attr = a && ['data-edit', 'data-done', 'data-add-float'].find((n) => a.hasAttribute(n));
  const sel = attr && `[${attr}="${CSS.escape(a.getAttribute(attr))}"]`;
  paint();
  if (sel && !root.contains(a)) root.querySelector(sel)?.focus({ preventScroll: true });
}

/* ---------- Ajouter et modifier ---------- */

const savePlan = (k, fn) => update((s) => {
  s.plans ||= {};
  const next = fn(s.plans[k] || []);
  if (next.length) s.plans[k] = next; else delete s.plans[k];
});

function openForm(item) {
  const k = key(), block = item.kind === 'bloc';
  const known = [...new Set(Object.values(get().plans || {}).flat().filter((p) => p.kind === item.kind).map((p) => p.title))];
  const titles = [...new Set([...(block ? ['Révision dq', 'Travail'] : IDEAS), ...known])].slice(0, 8);
  const pills = (name, list) => `<div class="pills">${list.map((t) => `<button type="button" class="btn-soft btn-small" data-fill="${name}" data-value="${esc(t)}">${esc(t)}</button>`).join('')}</div>`;
  const dlg = document.createElement('dialog');
  dlg.className = 'day-form';
  dlg.setAttribute('aria-label', block ? 'Bloc à heure fixe' : 'Flottant');
  dlg.innerHTML = `<form class="stack-form" method="dialog">
    <h2>${item.id ? 'Modifier' : 'Ajouter'} ${block ? 'un bloc' : 'un flottant'}</h2>
    <label>Quoi<input class="field" name="title" maxlength="60" required value="${esc(item.title || '')}"></label>
    ${pills('title', titles)}
    ${block ? `
      <div class="day-form-row">
        <label>De<input class="field" type="time" name="start" required value="${item.start}"></label>
        <label>À<input class="field" type="time" name="end" required value="${item.end}"></label>
      </div>
      <label>Où (facultatif)<input class="field" name="place" maxlength="40" value="${esc(item.place || '')}"></label>
      ${pills('place', PLACES)}`
    : `<label>Quand<select class="field" name="moment">${MOMENTS.map((m) => `<option value="${m.id}" ${m.id === item.moment ? 'selected' : ''}>${m.label}</option>`).join('')}</select></label>`}
    <p class="tile-error" hidden></p>
    <div class="day-form-foot">
      ${item.id ? '<button type="button" class="link-btn" data-remove>Supprimer</button>' : ''}
      <button type="button" class="btn-soft" data-cancel>Annuler</button>
      <button type="submit" class="btn-soft btn-primary">Enregistrer</button>
    </div></form>`;
  document.body.append(dlg);
  const form = dlg.querySelector('form');
  dlg.addEventListener('close', () => dlg.remove());
  dlg.addEventListener('click', (e) => {
    const fill = e.target.closest('[data-fill]');
    if (fill) form.elements[fill.dataset.fill].value = fill.dataset.value;
    else if (e.target === dlg || e.target.closest('[data-cancel]')) dlg.close();
    else if (e.target.closest('[data-remove]')) { savePlan(k, (l) => l.filter((p) => p.id !== item.id)); dlg.close(); paint(); }
  });
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(form));
    const next = { ...item, title: f.title.trim() };
    const fail = (msg) => { const p = form.querySelector('.tile-error'); p.textContent = msg; p.hidden = false; };
    if (!next.title) return fail('Donne un nom à ce créneau.');
    if (block) {
      if (toMin(f.end) <= toMin(f.start)) return fail("L'heure de fin doit être après l'heure de début.");
      Object.assign(next, { start: f.start, end: f.end, place: f.place.trim() });
    } else if (next.moment !== f.moment || next.rang == null) {
      next.moment = f.moment;
      const m = MOMENTS.find((x) => x.id === f.moment);
      // Le petit-déjeuner et le déjeuner ouvrent leur moment, le reste se range à la fin
      next.rang = /d[ée]jeuner/i.test(next.title) ? m.from - 1 : Math.max(m.from, ...column(m).map((i) => i.rang)) + 1;
    }
    next.id ||= Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    savePlan(k, (l) => (l.some((p) => p.id === next.id) ? l.map((p) => (p.id === next.id ? next : p)) : [...l, next]));
    dlg.close(); paint();
  });
  dlg.showModal();
}

function newBlock(start) {
  const a = Math.min(start, 22 * 60);
  openForm({ kind: 'bloc', title: 'Révision dq', start: hhmm(a), end: hhmm(Math.min(a + 120, 1439)) });
}

function onClick(e) {
  const t = e.target.closest('button, a');
  if (!t) return;
  if (t.dataset.offset) {
    offset = Number(t.dataset.offset); paint(); loadEvents();
  } else if (t.dataset.edit) {
    const it = plan().find((p) => p.id === t.dataset.edit);
    if (it) openForm(it);
  } else if (t.dataset.done) {
    savePlan(key(), (l) => l.map((p) => (p.id === t.dataset.done ? { ...p, done: !p.done } : p)));
    paint();
  } else if (t.dataset.addFloat) openForm({ kind: 'flottant', moment: t.dataset.addFloat });
  else if (t.dataset.action === 'add-block') newBlock(offset ? 9 * 60 : Math.ceil(nowMin() / 30) * 30);
  else if (t.dataset.action === 'add-float') openForm({ kind: 'flottant', moment: offset ? 'matin' : momentNow().id });
}

// Glisser un flottant dans un autre moment, ou entre deux créneaux
let dragging = null;
function bindDrag(el) {
  const clear = () => el.querySelectorAll('.is-over, .drop-before').forEach((z) => z.classList.remove('is-over', 'drop-before'));
  const target = (e) => {
    const zone = dragging && e.target.closest?.('[data-moment]');
    if (!zone) return null;
    const items = [...zone.querySelectorAll('[data-rang]')].filter((i) => i.dataset.id !== dragging);
    const i = items.findIndex((x) => { const r = x.getBoundingClientRect(); return e.clientY < r.top + r.height / 2; });
    return { zone, next: items[i], prev: i < 0 ? items.at(-1) : items[i - 1] };
  };
  el.addEventListener('dragstart', (e) => {
    const f = e.target.closest?.('.float');
    if (!f) return;
    dragging = f.dataset.id; e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', dragging);
  });
  el.addEventListener('dragover', (e) => {
    const t = target(e); clear();
    if (t) { e.preventDefault(); t.zone.classList.add('is-over'); t.next?.classList.add('drop-before'); }
  });
  el.addEventListener('drop', (e) => {
    const t = target(e);
    if (!t) return;
    e.preventDefault();
    const a = t.prev && Number(t.prev.dataset.rang), b = t.next && Number(t.next.dataset.rang);
    const rang = t.prev && t.next ? (a + b) / 2 : t.prev ? a + 1 : t.next ? b - 1 : MOMENTS.find((m) => m.id === t.zone.dataset.moment).from;
    const id = dragging; dragging = null;
    savePlan(key(), (l) => l.map((p) => (p.id === id ? { ...p, moment: t.zone.dataset.moment, rang } : p)));
    paint();
  });
  el.addEventListener('dragend', () => { dragging = null; clear(); });
}

export function renderJournee(el) {
  offset = 0; dragging = null;
  el.innerHTML = `<section class="day">
    <div class="day-bar">
      <div class="day-switch" role="group" aria-label="Jour affiché">
        <button type="button" data-offset="0">Aujourd'hui</button><button type="button" data-offset="1">Demain</button>
      </div>
      <div class="day-legend"><span><i class="slot--imp"></i>Impératif</span><span><i data-tint="semaine"></i>Bloqué</span><span><i class="float" data-tint="habitudes"></i>Flottant</span></div>
      <div class="day-add"><button type="button" class="btn-soft btn-primary" data-action="add-block">+ Bloc</button><button type="button" class="btn-soft" data-action="add-float">+ Flottant</button></div>
    </div>
    <div class="day-cols" data-part="cols"></div>
    <div class="day-notes" data-part="notes"></div>
  </section>`;
  root = el.firstElementChild;
  root.addEventListener('click', onClick);
  bindDrag(root);
  paint(); loadEvents();
  clearInterval(timer);
  timer = setInterval(tick, 20000);
}
