// Almanach : sommeil, pas et habitudes au fil des jours.
import { get, update, updateDay, todayKey } from '../store.js?v=202612260843';
import { healthReady, heartReady, syncHistory } from '../health.js?v=202612260843';
import { connectHealth, connect } from '../google.js?v=202612260843';
import { pastWeeks, unreadWeek, bookLabel, openBook } from '../book.js?v=202612260843';
import { HEALTH_SCOPES } from '../config.js?v=202612260843';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const slug = (s) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'habitude';

const fmtH = (min) => (min == null ? '–' : `${Math.floor(min / 60)} h ${String(Math.round(min % 60)).padStart(2, '0')}`);
const fmtN = (n) => Math.round(n).toLocaleString('fr-FR');
const clock = (iso) => (iso ? new Date(iso).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' }) : null);
const dayLabel = (d, opts = { weekday: 'short', day: 'numeric' }) => d.toLocaleDateString('fr-FR', opts);
const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
const today0 = () => { const d = new Date(); d.setHours(0, 0, 0, 0); return d; };
const lastDays = (n) => Array.from({ length: n }, (_, i) => addDays(today0(), i - n + 1));
const avg = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null);

let status = '';
let editingHabits = false;

/* ---------- Sommeil ---------- */

// Lune plus ou moins pleine selon la durée (8 h = pleine)
function moon(min, title, isToday) {
  const f = min == null ? 0 : Math.min(1, min / 480);
  const r = 9;
  // Croissant : un disque d'ombre décalé selon le remplissage
  const shift = (f * 2 * r).toFixed(1);
  return `<span class="moon ${min == null ? 'is-empty' : ''} ${isToday ? 'is-today' : ''}" title="${esc(title)}">
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <circle cx="12" cy="12" r="${r}" class="moon-dark"/>
      ${min == null ? '' : `<clipPath id="m${title.length}${shift}"><circle cx="12" cy="12" r="${r}"/></clipPath>
      <g clip-path="url(#m${title.length}${shift})">
        <circle cx="12" cy="12" r="${r}" class="moon-lit"/>
        <circle cx="${(12 - shift).toFixed(1)}" cy="12" r="${r}" class="moon-dark"/>
      </g>`}
      <circle cx="12" cy="12" r="${r}" class="moon-rim"/>
    </svg></span>`;
}

// Heure de coucher en minutes autour de minuit (22 h = -120)
const bedMinutes = (iso) => { const d = new Date(iso); let m = d.getHours() * 60 + d.getMinutes(); if (m > 12 * 60) m -= 24 * 60; return m; };
const fmtBed = (m) => { const x = ((Math.round(m) % 1440) + 1440) % 1440; return `${String(Math.floor(x / 60)).padStart(2, '0')}:${String(x % 60).padStart(2, '0')}`; };

function sleepTiles() {
  const { days } = get();
  const t = days[todayKey()] || {};
  const nights = lastDays(30);
  const week = lastDays(7).map((d) => days[todayKey(d)]?.sleepMin).filter((m) => m != null);
  const beds = lastDays(7).map((d) => days[todayKey(d)]?.sleepStart).filter(Boolean).map(bedMinutes);
  const bedAvg = avg(beds);
  const spread = beds.length > 2 ? Math.sqrt(avg(beds.map((b) => (b - bedAvg) ** 2))) : null;
  const regular = spread == null ? null : spread < 30 ? 'très régulier' : spread < 60 ? 'plutôt régulier' : 'assez variable';
  const span = t.sleepStart && t.sleepEnd ? `${clock(t.sleepStart)} → ${clock(t.sleepEnd)}` : null;

  return `
    <article class="tile" data-tint="mist" style="--w:4; --h:2; --w-md:6">
      <div class="tile-head"><h2 class="tile-title">Cette nuit</h2><span class="tile-meta">${t.sleepManual ? 'saisi à la main' : t.sleepMin != null ? 'Pixel Watch' : ''}</span></div>
      <p class="tile-big">${fmtH(t.sleepMin)}</p>
      <div class="chips">
        ${span ? `<span class="chip">${span}</span>` : ''}
        ${t.sleepDeep != null ? `<span class="chip">profond ${fmtH(t.sleepDeep)}</span>` : ''}
        ${t.sleepRem != null ? `<span class="chip">paradoxal ${fmtH(t.sleepRem)}</span>` : ''}
      </div>
      ${t.sleepMin == null ? '<p class="tile-empty">Pas encore de nuit enregistrée aujourd\'hui.</p>' : ''}
    </article>
    <article class="tile" data-tint="plum" style="--w:8; --h:2; --w-md:6">
      <div class="tile-head"><h2 class="tile-title">Trente nuits</h2><span class="tile-meta">la lune se remplit avec la durée (pleine à 8 h)</span></div>
      <div class="moons">${nights.map((d) => {
        const m = days[todayKey(d)]?.sleepMin;
        return moon(m, `${dayLabel(d, { weekday: 'long', day: 'numeric', month: 'long' })} : ${m == null ? 'pas de donnée' : fmtH(m)}`, todayKey(d) === todayKey());
      }).join('')}</div>
      <div class="alm-stats">
        <div><span class="tile-meta">Moyenne 7 nuits</span><strong>${week.length ? fmtH(avg(week)) : '–'}</strong></div>
        <div><span class="tile-meta">Coucher moyen</span><strong>${bedAvg != null ? fmtBed(bedAvg) : '–'}</strong></div>
        <div><span class="tile-meta">Rythme</span><strong>${regular || '–'}</strong></div>
      </div>
    </article>`;
}

/* ---------- Pas ---------- */

const STEP_GOAL = 8000;

// Anneau qui se complète vers l'objectif de 8 000 pas
function ring(v, size = 64) {
  const r = 26; const c = 2 * Math.PI * r;
  const f = v == null ? 0 : Math.min(1, v / STEP_GOAL);
  return `<svg class="ring ${f >= 1 ? 'is-full' : ''}" viewBox="0 0 64 64" width="${size}" height="${size}" aria-hidden="true">
    <circle cx="32" cy="32" r="${r}" class="ring-bg"/>
    ${f > 0 ? `<circle cx="32" cy="32" r="${r}" class="ring-fill" stroke-dasharray="${(f * c).toFixed(1)} ${c.toFixed(1)}" transform="rotate(-90 32 32)"/>` : ''}
  </svg>`;
}

function stepsTile() {
  const { days } = get();
  const week = lastDays(7);
  const vals = week.map((d) => days[todayKey(d)]?.steps ?? null);
  const reached = vals.filter((v) => v != null && v >= STEP_GOAL).length;
  const known = vals.filter((v) => v != null);
  return `
    <article class="tile" data-tint="sage" style="--w:8; --h:2; --w-md:6">
      <div class="tile-head"><h2 class="tile-title">Sept jours de marche</h2>
        <span class="tile-meta">objectif ${fmtN(STEP_GOAL)} pas${known.length ? ` · atteint ${reached} jour${reached > 1 ? 's' : ''} sur 7` : ''}</span></div>
      <div class="rings">${week.map((d, i) => {
        const v = vals[i];
        return `<div class="ring-col ${todayKey(d) === todayKey() ? 'is-today' : ''}" title="${esc(dayLabel(d, { weekday: 'long', day: 'numeric' }))} : ${v == null ? 'pas de donnée' : `${fmtN(v)} pas`}">
          <div class="ring-wrap">${ring(v)}<span class="ring-val">${v == null ? '–' : v >= 1000 ? `${(v / 1000).toFixed(1).replace('.', ',')}k` : v}</span></div>
          <span class="tile-meta">${dayLabel(d, { weekday: 'short' }).replace('.', '')}</span>
        </div>`;
      }).join('')}</div>
      ${known.length ? `<p class="tile-meta">Moyenne : ${fmtN(avg(known))} pas par jour</p>` : ''}
    </article>`;
}

/* ---------- Cœur ---------- */

function heartTile() {
  const { days } = get();
  const t = days[todayKey()] || {};
  const week = lastDays(7).map((d) => ({ d, x: days[todayKey(d)] })).filter(({ x }) => x?.hrAvg != null);
  if (!heartReady()) {
    return `<article class="tile" data-tint="blossom" style="--w:4; --h:2; --w-md:6">
      <div class="tile-head"><h2 class="tile-title">Cœur</h2></div>
      <p class="tile-meta">Pour afficher ta fréquence cardiaque, reconnecte-toi une fois et accepte l'accès aux mesures de santé.</p>
      <button class="btn-soft" data-action="connect-heart" style="margin-top:auto">Ajouter le cœur</button>
    </article>`;
  }
  const lo = Math.min(...week.map(({ x }) => x.hrMin)); const hi = Math.max(...week.map(({ x }) => x.hrMax));
  const pos = (v) => (((v - lo) / Math.max(1, hi - lo)) * 100).toFixed(1);
  return `<article class="tile" data-tint="blossom" style="--w:4; --h:2; --w-md:6">
    <div class="tile-head"><h2 class="tile-title">Cœur</h2><span class="tile-meta">battements par minute</span></div>
    <p class="tile-big">${t.hrAvg ?? '–'}<span class="tile-unit"> moy.</span></p>
    <div class="chips">
      ${t.hrMin != null ? `<span class="chip">min ${t.hrMin}</span><span class="chip">max ${t.hrMax}</span>` : '<span class="tile-meta">Pas encore de mesure aujourd\'hui.</span>'}
    </div>
    ${week.length > 1 ? `<div class="hr-week">${week.map(({ d, x }) => `
      <div class="hr-row" title="${esc(dayLabel(d, { weekday: 'long', day: 'numeric' }))} : ${x.hrMin}–${x.hrMax}, moyenne ${x.hrAvg}">
        <span class="tile-meta">${dayLabel(d, { weekday: 'short' }).replace('.', '')}</span>
        <span class="hr-track"><span class="hr-range" style="left:${pos(x.hrMin)}%; right:${(100 - pos(x.hrMax)).toFixed(1)}%"></span><span class="hr-avg" style="left:${pos(x.hrAvg)}%"></span></span>
      </div>`).join('')}</div>` : ''}
  </article>`;
}

/* ---------- Forme du jour (score calculé) ---------- */

// Google ne fournit pas de score : on le calcule. Sommeil 50 % (7 h 30 = plein), pas 30 % (8 000 = plein),
// cœur 20 % (fréquence minimale du jour proche de ta valeur habituelle = plein).
function dayScore(x, hrBase) {
  if (!x) return null;
  const parts = [];
  if (x.sleepMin != null) parts.push([0.5, Math.min(1, x.sleepMin / 450)]);
  if (x.steps != null) parts.push([0.3, Math.min(1, x.steps / STEP_GOAL)]);
  if (x.hrMin != null && hrBase) parts.push([0.2, 1 - Math.min(1, Math.max(0, (x.hrMin - hrBase) / 10))]);
  if (!parts.length || (x.sleepMin == null && x.steps == null)) return null;
  const w = parts.reduce((a, [k]) => a + k, 0);
  return Math.round((parts.reduce((a, [k, v]) => a + k * v, 0) / w) * 100);
}

function scoreTile() {
  const { days } = get();
  const mins = Object.values(days).map((x) => x.hrMin).filter((v) => v != null).sort((a, b) => a - b);
  const hrBase = mins.length >= 5 ? mins[Math.floor(mins.length / 2)] : null;
  const now = new Date();
  const first = new Date(now.getFullYear(), now.getMonth(), 1);
  const nDays = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
  const lead = (first.getDay() + 6) % 7;
  const month = Array.from({ length: nDays }, (_, i) => new Date(now.getFullYear(), now.getMonth(), i + 1));
  const scores = month.map((d) => (d > now ? null : dayScore(days[todayKey(d)], hrBase)));
  const known = scores.filter((v) => v != null);
  const level = (v) => (v == null ? 0 : v < 40 ? 1 : v < 60 ? 2 : v < 80 ? 3 : 4);
  return `
    <article class="tile" data-tint="jade" style="--w:5; --h:3; --w-md:6">
      <div class="tile-head"><h2 class="tile-title">Forme de ${now.toLocaleDateString('fr-FR', { month: 'long' })}</h2>
        <span class="tile-meta">${known.length ? `moyenne ${Math.round(avg(known))}/100` : ''}</span></div>
      <div class="cal">
        ${['L', 'M', 'M', 'J', 'V', 'S', 'D'].map((x) => `<span class="cal-h">${x}</span>`).join('')}
        ${'<span></span>'.repeat(lead)}
        ${month.map((d, i) => {
          const v = scores[i]; const x = days[todayKey(d)] || {};
          const info = [v != null ? `forme ${v}/100` : null, x.sleepMin != null ? `sommeil ${fmtH(x.sleepMin)}` : null,
            x.steps != null ? `${fmtN(x.steps)} pas` : null, x.hrMin != null ? `cœur ${x.hrMin}–${x.hrMax}` : null].filter(Boolean).join(' · ');
          return `<span class="cal-day ${todayKey(d) === todayKey() ? 'is-today' : ''}" data-level="${d > now ? 'f' : level(v)}" title="${esc(dayLabel(d, { weekday: 'long', day: 'numeric' }))}${info ? ` : ${info}` : ''}">${d.getDate()}</span>`;
        }).join('')}
      </div>
      <p class="tile-meta">Score calculé à partir du sommeil (50 %), des pas (30 %) et du cœur (20 %).</p>
    </article>`;
}

/* ---------- Habitudes ---------- */

function streak(id) {
  const { days } = get();
  let n = 0;
  let d = today0();
  if (!days[todayKey(d)]?.habits?.[id]) d = addDays(d, -1); // aujourd'hui n'est pas encore fini
  while (days[todayKey(d)]?.habits?.[id]) { n++; d = addDays(d, -1); }
  return n;
}

function habitsTile() {
  const { days, habits } = get();
  const now = new Date();
  const nDays = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
  const month = Array.from({ length: nDays }, (_, i) => new Date(now.getFullYear(), now.getMonth(), i + 1));
  return `
    <article class="tile" data-tint="honey" style="--w:7; --h:3; --w-md:6">
      <div class="tile-head"><h2 class="tile-title">Habitudes du mois</h2>
        <button class="link-btn" data-action="toggle-edit">${editingHabits ? 'Terminé' : 'Gérer'}</button></div>
      <p class="tile-meta">Touche une case pour cocher ou décocher un jour oublié.</p>
      <div class="hgrid">
        ${habits.map((h) => {
          const n = streak(h.id);
          const done = month.filter((d) => days[todayKey(d)]?.habits?.[h.id]).length;
          return `<div class="hrow">
            <div class="hrow-label"><span>${esc(h.label)}</span>
              <span class="tile-meta">${done} jour${done > 1 ? 's' : ''} ce mois${n >= 2 ? ` · ${n} jours d'affilée` : ''}</span></div>
            <div class="hcells">${month.map((d) => {
              const k = todayKey(d);
              const on = Boolean(days[k]?.habits?.[h.id]);
              return `<button class="hcell ${on ? 'on' : ''} ${k === todayKey() ? 'is-today' : ''}" ${d > now ? 'disabled' : ''}
                data-cell="${esc(h.id)}" data-day="${k}" aria-pressed="${on}" title="${esc(h.label)}, ${esc(dayLabel(d, { weekday: 'long', day: 'numeric' }))}"></button>`;
            }).join('')}</div>
            ${editingHabits ? `<button class="icon-btn" data-remove="${esc(h.id)}" aria-label="Supprimer ${esc(h.label)}">✕</button>` : ''}
          </div>`;
        }).join('')}
      </div>
      ${editingHabits || !habits.length ? `
        <form class="row-form tile-foot" data-form="habit">
          <input name="label" class="field" placeholder="Nouvelle habitude…" maxlength="60" required>
          <button class="btn-soft" type="submit">Ajouter</button>
        </form>` : ''}
    </article>`;
}

/* ---------- Livre des semaines ---------- */

function weeksTile() {
  const weeks = pastWeeks();
  const fresh = unreadWeek();
  return `
    <article class="tile" data-tint="persimmon" style="--w:12; --h:1; --w-md:6">
      <div class="tile-head"><h2 class="tile-title">Le livre des semaines</h2><span class="tile-meta">une nouvelle page chaque dimanche</span></div>
      ${weeks.length ? `<div class="week-list">${weeks.map((k) => `<button class="btn-soft ${k === fresh ? 'is-new' : ''}" type="button" data-week="${k}">${bookLabel(k).replace('Semaine du ', '')}${k === fresh ? '<span class="tile-meta"> à lire</span>' : ''}</button>`).join('')}</div>`
        : '<p class="tile-empty">La première page s\'écrira dimanche.</p>'}
    </article>`;
}

/* ---------- Page ---------- */

function html() {
  return `
  <section class="bento almanach">
    ${!healthReady() ? `<article class="tile" style="--w:12; --h:1">
      <p class="tile-meta">Connecte ta montre pour remplir l'almanach avec ton sommeil et tes pas.</p>
      <button class="btn-soft" data-action="connect-health">Connecter ma montre</button></article>` : ''}
    ${status ? `<p class="alm-status" style="grid-column:1/-1">${esc(status)}</p>` : ''}
    ${sleepTiles()}
    ${stepsTile()}
    ${heartTile()}
    ${scoreTile()}
    ${habitsTile()}
    ${weeksTile()}
  </section>`;
}

export function renderAlmanach(el) {
  el.innerHTML = '<div></div>';
  const root = el.firstElementChild;
  const paint = () => { if (root.isConnected) root.innerHTML = html(); };
  paint();

  root.addEventListener('click', async (e) => {
    const t = e.target.closest('button');
    if (!t) return;
    if (t.dataset.week) {
      openBook(t.dataset.week, { onClose: paint });
    } else if (t.dataset.cell) {
      const id = t.dataset.cell;
      updateDay((d) => { d.habits[id] = !d.habits[id]; }, t.dataset.day);
      paint();
    } else if (t.dataset.remove) {
      const id = t.dataset.remove;
      update((s) => { s.habits = s.habits.filter((h) => h.id !== id); });
      paint();
    } else if (t.dataset.action === 'toggle-edit') {
      editingHabits = !editingHabits; paint();
    } else if (t.dataset.action === 'connect-heart') {
      try { await connect(); await load(true); } catch { status = "La connexion n'a pas abouti."; paint(); }
    } else if (t.dataset.action === 'connect-health') {
      try { await connectHealth(HEALTH_SCOPES); await load(true); } catch { status = "La connexion à la montre n'a pas abouti."; paint(); }
    }
  });
  root.addEventListener('submit', (e) => {
    const f = e.target.closest('[data-form="habit"]');
    if (!f) return;
    e.preventDefault();
    const label = new FormData(f).get('label').trim();
    if (!label) return;
    update((s) => {
      let id = slug(label); let i = 2;
      while (s.habits.some((h) => h.id === id)) id = `${slug(label)}-${i++}`;
      s.habits.push({ id, label });
    });
    paint();
    root.querySelector('[data-form="habit"] input')?.focus();
  });

  async function load(force = false) {
    if (!healthReady()) return;
    const r = await syncHistory({ force });
    if (r.skipped) return;
    status = r.ok ? '' : `Historique de la montre indisponible pour le moment${r.detail ? ` (Google : ${r.detail})` : ''}.`;
    paint();
  }
  load();
}
