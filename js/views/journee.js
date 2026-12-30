// Journée : trois moments en temps réel. Noir = impératifs (Google Agenda), couleur pleine = blocs posés à heure fixe,
// pointillés = flottants rattachés à un moment, sans heure.
import { get, update, todayKey, day } from '../store.js?v=202612301151';
import { isConnected } from '../google.js?v=202612301151';
import { todayEvents, eventsBetween } from '../calendar.js?v=202612301151';
import { esc } from './home.js?v=202612301151';

const MOMENTS = [
  { id: 'matin', label: 'Matin', from: 0, to: 720 },
  { id: 'aprem', label: 'Après-midi', from: 720, to: 1080 },
  { id: 'soir', label: 'Soir', from: 1080, to: 1440 },
];
const IDEAS = ['Courses', 'Déjeuner', 'Dîner', 'Détente', 'Ménage'];
const PLACES = ['Chez moi', 'Bibliothèque'];
const EVENTS_EVERY = 5 * 60 * 1000;

let root = null;
let selected = null;       // jour affiché 'YYYY-MM-DD', null = aujourd'hui
let month = null;          // vue du mois : 'YYYY-MM', null = vue du jour
let shownKey = '';
let timer = null;
const events = {};         // 'YYYY-MM-DD' ou 'YYYY-MM' -> { list, error, at }
const DAYS = ['lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi', 'dimanche'];

const pad = (n) => String(n).padStart(2, '0');
const hhmm = (m) => `${pad(Math.floor(m / 60))}:${pad(m % 60)}`;
const toMin = (t) => { const [h, m] = String(t).split(':').map(Number); return h * 60 + m; };
const nowMin = () => { const d = new Date(); return d.getHours() * 60 + d.getMinutes(); };
const parse = (k) => { const [y, m, d = 1] = k.split('-').map(Number); return new Date(y, m - 1, d); };
const shift = (k, n) => { const d = parse(k); d.setDate(d.getDate() + n); return todayKey(d); };
const shiftMonth = (ym, n) => { const d = parse(ym); d.setMonth(d.getMonth() + n); return todayKey(d).slice(0, 7); };
const key = () => selected || todayKey();
const isToday = () => key() === todayKey();
const longDate = (k) => parse(k).toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' });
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

// Ce qu'on sait de l'agenda ce jour-là : la journée chargée, sinon le mois
const agenda = (k) => events[k]?.list || events[k.slice(0, 7)]?.list || [];
const allDay = (k) => agenda(k).filter((e) => e.allDay && e.from <= k && k < e.to);

// Événements ramenés en minutes dans la journée
function imperatives(k = key()) {
  const from = parse(k), to = parse(shift(k, 1));
  return agenda(k).filter((e) => !e.allDay && e.start && e.end && e.end > from && e.start < to).map((e) => ({
    kind: 'imperatif', title: e.title, link: e.link,
    a: e.start < from ? 0 : e.start.getHours() * 60 + e.start.getMinutes(),
    b: e.end >= to ? 1440 : e.end.getHours() * 60 + e.end.getMinutes(),
  }));
}

function fixed(k = key()) {
  const mine = plan(k).filter((p) => p.kind === 'bloc').map((p) => ({ ...p, a: toMin(p.start), b: toMin(p.end) }));
  return [...imperatives(k), ...mine].sort((x, y) => x.a - y.a || y.b - x.b);
}

// Ce qu'une colonne contient, dans l'ordre. Un créneau à cheval sur deux moments apparaît dans les deux.
// Les flottants n'ont pas d'heure : « rang » ne sert qu'à garder leur place entre les autres.
function column(m, k = key()) {
  const slots = fixed(k).filter((i) => i.a < m.to && i.b > m.from)
    .map((i) => ({ ...i, from: Math.max(i.a, m.from), until: Math.min(i.b, m.to), rang: Math.max(i.a, m.from) }));
  const floats = plan(k).filter((p) => p.kind === 'flottant' && p.moment === m.id);
  return [...slots, ...floats].sort((x, y) => x.rang - y.rang);
}

const momentNow = () => MOMENTS.find((m) => nowMin() < m.to);

/* ---------- Dessin ---------- */

const hours = (it) => `${hhmm(it.a)} à ${it.b === 1440 ? 'minuit' : hhmm(it.b)}`;

function slotHtml(it) {
  const now = nowMin(), live = isToday() && it.from <= now && it.until > now;
  const cls = ['slot', it.kind === 'imperatif' ? 'slot--imp' : '', isToday() && it.until <= now ? 'is-past' : '', live ? 'is-now' : ''].join(' ');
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
  const now = nowMin(), here = isToday() && momentNow() === m;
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
  const out = allDay(k).map((e) => `<span class="chip">${esc(e.title)}</span>`);
  const meal = get().meals[k];
  if (meal) out.push(`<a class="chip" href="#/cuisine">Au menu : ${esc(meal)}</a>`);
  const { habits } = get();
  if (isToday() && habits.length) out.push(`<a class="chip" href="#/accueil">Habitudes : ${habits.filter((h) => day().habits?.[h.id]).length} sur ${habits.length}</a>`);
  if (!isConnected() && !agenda(k).length) out.push('<span class="tile-sub">Connecte-toi à Google pour voir tes impératifs.</span>');
  else if (ev?.error) out.push(`<span class="tile-error">${esc(ev.error)}</span>`);
  return out.join('');
}

// Une case du mois : ce qui est à heure fixe, puis les flottants
function cellHtml(k) {
  const list = fixed(k), floats = plan(k).filter((p) => p.kind === 'flottant'), notes = allDay(k);
  const text = [...list.map((i) => `${hhmm(i.a)} ${i.title}`), ...floats.map((p) => p.title)].join(', ');
  return `<button type="button" class="mois-day ${k === todayKey() ? 'is-today' : ''} ${k < todayKey() ? 'is-past' : ''}" data-day="${k}" aria-label="${esc(`${longDate(k)} : ${text || 'rien de prévu'}`)}">
    <span class="mois-num">${parse(k).getDate()}</span>
    ${notes.slice(0, 1).map((e) => `<span class="mois-note">${esc(e.title)}</span>`).join('')}
    ${list.slice(0, 4).map((i) => `<span class="mois-slot ${i.kind === 'imperatif' ? 'slot--imp' : ''}" ${i.kind === 'imperatif' ? '' : `data-tint="${tint(i)}"`}>${hhmm(i.a)} ${esc(i.title)}</span>`).join('')}
    ${list.length > 4 ? `<span class="mois-note">et ${list.length - 4} de plus</span>` : ''}
    ${floats.length ? `<span class="mois-note mois-floats">${esc(floats.map((p) => p.title).join(', '))}</span>` : ''}
  </button>`;
}

function monthHtml() {
  const first = parse(month), last = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate();
  return `<div class="mois">
    ${DAYS.map((d) => `<span class="mois-head">${d.slice(0, 3)}</span>`).join('')}
    ${'<span></span>'.repeat((first.getDay() + 6) % 7)}
    ${Array.from({ length: last }, (_, i) => cellHtml(`${month}-${pad(i + 1)}`)).join('')}
  </div>`;
}

function paint() {
  if (!root?.isConnected) return;
  shownKey = todayKey();
  const tab = month ? 'mois' : isToday() ? 'jour' : key() === shift(todayKey(), 1) ? 'demain' : '';
  root.querySelectorAll('[data-go]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.go === tab)));
  root.querySelector('[data-part="title"]').textContent = month ? parse(month).toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' }) : longDate(key());
  root.querySelector('[data-step="-1"]').setAttribute('aria-label', month ? 'Mois précédent' : 'Jour précédent');
  root.querySelector('[data-step="1"]').setAttribute('aria-label', month ? 'Mois suivant' : 'Jour suivant');
  root.querySelector('.day-add').hidden = Boolean(month);
  root.querySelector('[data-action="copy"]').hidden = !plan().length;
  const cols = root.querySelector('[data-part="cols"]');
  cols.className = month ? 'tile' : 'day-cols';
  cols.innerHTML = month ? monthHtml() : MOMENTS.map((m) => columnHtml(m)).join('');
  root.querySelector('[data-part="notes"]').innerHTML = month
    ? (events[month]?.error ? `<span class="tile-error">${esc(events[month].error)}</span>` : '<span class="tile-sub">Clique sur un jour pour le préparer.</span>')
    : notesHtml();
}

/* ---------- Agenda ---------- */

async function loadEvents() {
  if (!isConnected()) return;
  const k = month || key(), from = parse(k);
  try { events[k] = { list: month ? await eventsBetween(from, parse(shiftMonth(month, 1))) : await todayEvents(from), at: Date.now() }; }
  catch (e) {
    console.warn('Journée', e);
    const expired = e.message === 'not-connected' || e.message === 'expired';
    events[k] = { ...events[k], at: Date.now(), error: expired ? 'Session Google expirée : reconnecte-toi.' : "Impossible de charger l'agenda pour le moment." };
  }
  if (root?.isConnected && k === (month || key()) && !dragging) repaint();
}

export function refreshDay() { if (root?.isConnected) loadEvents(); }

function tick() {
  if (!root?.isConnected) { clearInterval(timer); timer = null; return; }
  if (document.hidden || dragging) return;
  const changed = shownKey !== todayKey();
  repaint();
  if (changed || Date.now() - (events[month || key()]?.at || 0) > EVENTS_EVERY) loadEvents();
}

// Redessine sans perdre le focus clavier
function repaint() {
  const a = root.contains(document.activeElement) ? document.activeElement : null;
  const attr = a && ['data-edit', 'data-done', 'data-add-float', 'data-day'].find((n) => a.hasAttribute(n));
  const sel = attr && `[${attr}="${CSS.escape(a.getAttribute(attr))}"]`;
  paint();
  if (sel && !root.contains(a)) root.querySelector(sel)?.focus({ preventScroll: true });
}

/* ---------- Ajouter et modifier ---------- */

const editPlans = (fn) => update((s) => {
  s.plans ||= {};
  fn(s.plans);
  for (const k of Object.keys(s.plans)) if (!s.plans[k].length) delete s.plans[k];
});
const savePlan = (k, fn) => editPlans((plans) => { plans[k] = fn(plans[k] || []); });
const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const same = (a, b) => a.kind === b.kind && a.title === b.title && (a.kind === 'bloc' ? a.start === b.start && a.end === b.end : a.moment === b.moment);

// Pose des créneaux sur d'autres jours. Les copies partagent « serie » pour pouvoir les changer ou les retirer ensemble.
function repeat(items, k, dates) {
  editPlans((plans) => {
    for (const it of items) {
      const serie = it.serie || newId();
      plans[k] = plans[k].map((p) => (p.id === it.id ? { ...p, serie } : p));
      for (const d of dates) {
        plans[d] ||= [];
        if (!plans[d].some((p) => same(p, it))) plans[d].push({ ...it, id: newId(), serie, done: false });
      }
    }
  });
}

/* Choix des jours : cases de la semaine + date de fin */

function repeatHtml(k) {
  // Jusqu'à la fin du mois, ou du mois suivant quand il ne reste qu'une semaine
  const end = new Date(parse(k).getFullYear(), parse(k).getMonth() + 1, 0);
  const until = end - parse(k) < 7 * 864e5 ? new Date(end.getFullYear(), end.getMonth() + 2, 0) : end;
  return `<div class="day-weekdays">${DAYS.map((d, i) => `<label title="${d}"><input type="checkbox" name="wd" value="${i}" aria-label="${d}"><span>${d[0].toUpperCase()}</span></label>`).join('')}
      <button type="button" class="link-btn" data-all>Tous</button></div>
    <label>Jusqu'au<input class="field" type="date" name="until" min="${shift(k, 1)}" value="${todayKey(until)}"></label>
    <p class="tile-sub" data-count aria-live="polite"></p>`;
}

function chosenDates(form, k) {
  const f = new FormData(form), wd = f.getAll('wd').map(Number), until = f.get('until'), out = [];
  if (!wd.length || !until) return out;
  const max = shift(k, 366);
  for (let d = shift(k, 1); d <= until && d <= max; d = shift(d, 1)) if (wd.includes((parse(d).getDay() + 6) % 7)) out.push(d);
  return out;
}

function bindRepeat(form, k) {
  const show = () => {
    const n = chosenDates(form, k).length, any = form.querySelector('[name="wd"]:checked');
    form.querySelector('[data-count]').textContent = !any ? '' : n ? `${n} jour${n > 1 ? 's' : ''} en plus de celui-ci` : 'Aucun jour ne correspond avant cette date.';
  };
  form.addEventListener('change', () => { form.querySelector('.tile-error').hidden = true; show(); });
  form.querySelector('[data-all]').addEventListener('click', () => {
    const boxes = [...form.querySelectorAll('[name="wd"]')], on = !boxes.every((b) => b.checked);
    boxes.forEach((b) => { b.checked = on; });
    show();
  });
}

function openDialog(label, html) {
  const dlg = document.createElement('dialog');
  dlg.className = 'day-form';
  dlg.setAttribute('aria-label', label);
  dlg.innerHTML = html;
  document.body.append(dlg);
  dlg.addEventListener('close', () => dlg.remove());
  // Fermer en cliquant à côté, sauf si le clic a commencé dans la fenêtre (sélection de texte)
  let outside = false;
  dlg.addEventListener('pointerdown', (e) => { outside = e.target === dlg; });
  dlg.addEventListener('click', (e) => { if ((e.target === dlg && outside) || e.target.closest('[data-cancel]')) dlg.close(); });
  return dlg;
}

function openCopy() {
  const k = key(), items = plan(k);
  const dlg = openDialog('Copier la journée', `<form class="stack-form" method="dialog">
    <h2>Copier la journée</h2>
    <p class="tile-sub">Reprend tes blocs et flottants du ${longDate(k)} sur les jours choisis. Ce qui y est déjà posé reste en place.</p>
    ${repeatHtml(k)}
    <p class="tile-error" hidden></p>
    <div class="day-form-foot"><button type="button" class="btn-soft" data-cancel>Annuler</button>
      <button type="submit" class="btn-soft btn-primary">Copier</button></div></form>`);
  const form = dlg.querySelector('form');
  bindRepeat(form, k);
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const dates = chosenDates(form, k);
    if (!dates.length) { const p = form.querySelector('.tile-error'); p.textContent = 'Choisis au moins un jour de la semaine.'; p.hidden = false; return; }
    repeat(items, k, dates);
    dlg.close();
    go({ month: dates[0].slice(0, 7) });   // le mois montre le résultat
  });
  dlg.showModal();
}

function openForm(item) {
  const k = key(), block = item.kind === 'bloc';
  const known = [...new Set(Object.values(get().plans || {}).flat().filter((p) => p.kind === item.kind).map((p) => p.title))];
  const titles = [...new Set([...(block ? ['Révision dq', 'Travail'] : IDEAS), ...known])].slice(0, 8);
  const pills = (name, list) => `<div class="pills">${list.map((t) => `<button type="button" class="btn-soft btn-small" data-fill="${name}" data-value="${esc(t)}">${esc(t)}</button>`).join('')}</div>`;
  const dlg = openDialog(block ? 'Bloc à heure fixe' : 'Flottant', `<form class="stack-form" method="dialog">
    <h2>${item.id ? 'Modifier' : 'Ajouter'} ${block ? 'un bloc' : 'un flottant'}</h2>
    <p class="tile-sub day-form-date">${longDate(k)}</p>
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
    ${item.id ? '' : `<details><summary>Répéter sur d'autres jours</summary>${repeatHtml(k)}</details>`}
    ${item.serie ? '<label class="day-form-check"><input type="checkbox" name="all"> Appliquer aussi aux jours suivants de la série</label>' : ''}
    <p class="tile-error" hidden></p>
    <div class="day-form-foot">
      ${item.id ? '<button type="button" class="link-btn" data-remove>Supprimer</button>' : ''}
      <button type="button" class="btn-soft" data-cancel>Annuler</button>
      <button type="submit" class="btn-soft btn-primary">Enregistrer</button>
    </div></form>`);
  const form = dlg.querySelector('form');
  if (!item.id) bindRepeat(form, k);
  const later = () => Boolean(item.serie && form.elements.all.checked);
  dlg.addEventListener('click', (e) => {
    const fill = e.target.closest('[data-fill]');
    if (fill) form.elements[fill.dataset.fill].value = fill.dataset.value;
    else if (e.target.closest('[data-remove]')) {
      const all = later();
      editPlans((plans) => {
        for (const d of Object.keys(plans)) plans[d] = plans[d].filter((p) => !(p.id === item.id || (all && d > k && p.serie === item.serie)));
      });
      dlg.close(); paint();
    }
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
      next.rang = /d[ée]jeuner/i.test(next.title) ? m.from - 1 : Math.max(m.from, ...column(m, k).map((i) => i.rang)) + 1;
    }
    const dates = item.id ? [] : chosenDates(form, k), all = later();
    next.id ||= newId();
    savePlan(k, (l) => (l.some((p) => p.id === next.id) ? l.map((p) => (p.id === next.id ? next : p)) : [...l, next]));
    if (dates.length) repeat([next], k, dates);
    if (all) {
      const { id, done, ...shared } = next;
      editPlans((plans) => { for (const d of Object.keys(plans)) if (d > k) plans[d] = plans[d].map((p) => (p.serie === item.serie ? { ...p, ...shared } : p)); });
    }
    dlg.close(); paint();
  });
  dlg.showModal();
}

function newBlock(start) {
  const a = Math.min(start, 22 * 60);
  openForm({ kind: 'bloc', title: 'Révision dq', start: hhmm(a), end: hhmm(Math.min(a + 120, 1439)) });
}

// Change de jour ou de mois
function go({ day: d = null, month: m = null }) {
  month = m;
  if (!m) selected = d === todayKey() ? null : d;
  paint(); loadEvents();
}

function onClick(e) {
  const t = e.target.closest('button, a');
  if (!t) return;
  if (t.dataset.go) go(t.dataset.go === 'mois' ? { month: key().slice(0, 7) } : { day: shift(todayKey(), t.dataset.go === 'demain' ? 1 : 0) });
  else if (t.dataset.step) go(month ? { month: shiftMonth(month, Number(t.dataset.step)) } : { day: shift(key(), Number(t.dataset.step)) });
  else if (t.dataset.day) go({ day: t.dataset.day });
  else if (t.dataset.action === 'copy') openCopy();
  else if (t.dataset.edit) {
    const it = plan().find((p) => p.id === t.dataset.edit);
    if (it) openForm(it);
  } else if (t.dataset.done) {
    savePlan(key(), (l) => l.map((p) => (p.id === t.dataset.done ? { ...p, done: !p.done } : p)));
    paint();
  } else if (t.dataset.addFloat) openForm({ kind: 'flottant', moment: t.dataset.addFloat });
  else if (t.dataset.action === 'add-block') newBlock(!isToday() ? 9 * 60 : Math.ceil(nowMin() / 30) * 30);
  else if (t.dataset.action === 'add-float') openForm({ kind: 'flottant', moment: !isToday() ? 'matin' : momentNow().id });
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
  // Une synchro redessine l'onglet : on garde alors le jour affiché
  if (!root?.isConnected) { selected = null; month = null; }
  dragging = null;
  el.innerHTML = `<section class="day">
    <div class="day-bar">
      <div class="day-switch" role="group" aria-label="Affichage">
        <button type="button" data-go="jour">Aujourd'hui</button><button type="button" data-go="demain">Demain</button><button type="button" data-go="mois">Mois</button>
      </div>
      <div class="day-nav"><button type="button" class="icon-btn" data-step="-1">‹</button><h2 data-part="title" aria-live="polite"></h2><button type="button" class="icon-btn" data-step="1">›</button></div>
      <div class="day-add"><button type="button" class="btn-soft" data-action="copy">Copier la journée</button><button type="button" class="btn-soft" data-action="add-float">+ Flottant</button><button type="button" class="btn-soft btn-primary" data-action="add-block">+ Bloc</button></div>
    </div>
    <div class="day-cols" data-part="cols"></div>
    <div class="day-foot"><div class="day-notes" data-part="notes"></div>
      <div class="day-legend"><span><i class="slot--imp"></i>Impératif</span><span><i data-tint="semaine"></i>Bloqué</span><span><i class="float" data-tint="habitudes"></i>Flottant</span></div></div>
  </section>`;
  root = el.firstElementChild;
  root.addEventListener('click', onClick);
  bindDrag(root);
  paint(); loadEvents();
  clearInterval(timer);
  timer = setInterval(tick, 20000);
}
