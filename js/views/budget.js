import { isConnected } from '../google.js?v=202612301019';
import { get, update, todayKey } from '../store.js?v=202612301019';
import {
  loadBudget, addExpense, removeExpense, addIncome, removeIncome, addRecurring, removeRecurring,
  setSalary, setTarget, setTargets, addExpenses, spreadsheetUrl, monthOf,
} from '../budget-sheet.js?v=202612301019';
import { prepareImport, pendingImport, IMPORT_PREFIX } from '../budget-import.js?v=202612301019';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const eur = (n, d = 0) => (Number(n) || 0).toLocaleString('fr-FR', { style: 'currency', currency: 'EUR', minimumFractionDigits: d, maximumFractionDigits: d });
const eur2 = (n) => eur(n, 2);
const monthLabel = (m) => new Date(`${m}-01T12:00:00`).toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' });
const shiftMonth = (m, k) => { const d = new Date(`${m}-01T12:00:00`); d.setMonth(d.getMonth() + k); return todayKey(d).slice(0, 7); };
const dayLabel = (k) => new Date(`${k}T12:00:00`).toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric', month: 'short' });

// État de la vue
const ui = { editSalary: false, month: todayKey().slice(0, 7), data: null, error: null, busy: false, editTargets: false, notice: null, showAllJournal: false, plan: null };
let root = null;

/* ---------- Calculs ---------- */

export function computeMonth(data, month) {
  const exp = data.expenses.filter((e) => monthOf(e.date) === month);
  const inc = data.incomes.filter((e) => monthOf(e.date) === month);
  const salary = Number(data.settings.Salaire) || 0;
  const aides = inc.reduce((s, e) => s + e.amount, 0);
  const revenus = salary + aides;
  const spent = exp.reduce((s, e) => s + e.amount, 0);
  const byCat = {};
  exp.forEach((e) => { byCat[e.category] = (byCat[e.category] || 0) + e.amount; });
  const cats = data.categories.map((c) => ({ ...c, real: byCat[c.name] || 0 }));
  Object.keys(byCat).forEach((n) => { if (!cats.some((c) => c.name === n)) cats.push({ name: n, priority: 1, target: 0, real: byCat[n] }); });
  const budget = cats.reduce((s, c) => s + c.target, 0);
  return { exp, inc, salary, aides, revenus, spent, budget, cats, reste: revenus - spent, rate: revenus ? (revenus - spent) / revenus : null };
}

// Récurrentes du mois pas encore confirmées / ignorées (proposées dès le début du mois)
function dueRecurring(data, month) {
  const today = todayKey();
  if (month > today.slice(0, 7)) return [];
  // Mois repris de l'ancien fichier : les dépenses fixes y sont déjà
  if (data.expenses.some((e) => e.origin.startsWith(IMPORT_PREFIX) && monthOf(e.date) === month)) return [];
  const skips = get().budgetSkips || {};
  const date = month === today.slice(0, 7) ? today : `${month}-01`;
  return data.recurring
    .map((r) => ({ ...r, key: `rec:${r.label}:${month}`, date }))
    .filter((r) => !skips[r.key] && !data.expenses.some((e) => e.origin === r.key));
}

/* ---------- Rendu ---------- */

function statTiles(m) {
  const pct = m.budget ? Math.min(100, (m.spent / m.budget) * 100) : 0;
  const over = m.budget && m.spent > m.budget;
  return `
    <article class="tile" data-tint="budget" style="--w:4; --h:2; --w-md:6">
      <div class="tile-head"><h2 class="tile-title">Reste à vivre</h2></div>
      <p class="tile-big">${eur(m.reste)}</p>
      <p class="tile-sub">${m.rate != null ? `${Math.max(0, Math.round(m.rate * 100))} % des revenus du mois` : 'Renseigne ton salaire pour le calculer'}</p>
      ${m.rate != null ? `<div class="tile-foot"><div class="gauge"><span style="--v:${Math.max(0, Math.min(100, m.rate * 100))}%"></span></div></div>` : ''}
    </article>
    <article class="tile" data-half style="--w:4; --h:2; --w-md:3">
      <div class="tile-head"><h2 class="tile-title">Dépensé</h2><span class="tile-meta">${m.exp.length} dépense${m.exp.length > 1 ? 's' : ''}</span></div>
      <p class="tile-big">${eur(m.spent)}</p>
      <div class="tile-foot">
        <div class="gauge ${over ? 'over' : ''}" title="${eur(m.spent)} sur ${eur(m.budget)} prévus"><span style="--v:${pct}%"></span></div>
        <p class="tile-sub">${m.budget ? `${over ? '▲ ' : ''}sur ${eur(m.budget)} prévus` : 'Aucun objectif défini'}</p>
      </div>
    </article>
    <article class="tile" data-half style="--w:4; --h:2; --w-md:3">
      <div class="tile-head"><h2 class="tile-title">Revenus</h2><span class="tile-meta">salaire + aides</span></div>
      <p class="tile-big">${eur(m.revenus)}</p>
      <p class="tile-sub">Salaire ${eur(m.salary)}${m.aides ? ` · aides ${eur(m.aides)}` : ''}</p>
    </article>`;
}

function quickAddTile(data) {
  // Catégories triées par fréquence d'utilisation
  const freq = {};
  data.expenses.forEach((e) => { freq[e.category] = (freq[e.category] || 0) + 1; });
  const names = [...new Set([...data.categories.map((c) => c.name), ...Object.keys(freq)])].sort((a, b) => (freq[b] || 0) - (freq[a] || 0) || a.localeCompare(b, 'fr'));
  return `
    <article class="tile tile--first-mobile" data-tint="budget-clair" style="--w:5; --h:3; --w-md:6">
      <div class="tile-head"><h2 class="tile-title">Nouvelle dépense</h2></div>
      <form class="stack-form" data-form="expense">
        <input name="amount" class="field field-big" inputmode="decimal" placeholder="0,00 €" required aria-label="Montant" autocomplete="off">
        <input name="label" class="field" placeholder="Libellé (ex. Auchan)" maxlength="80" required aria-label="Libellé" list="labels-list" autocomplete="off">
        <datalist id="labels-list">${[...new Set(data.expenses.slice(-200).map((e) => e.label))].map((l) => `<option value="${esc(l)}">`).join('')}</datalist>
        <div class="row-form">
          <select name="category" class="field" aria-label="Catégorie">${names.map((n) => `<option>${esc(n)}</option>`).join('')}</select>
          <input name="date" type="date" class="field" value="${todayKey()}" aria-label="Date" style="max-width:160px">
        </div>
        <button class="btn-soft btn-primary" type="submit">Ajouter la dépense</button>
      </form>
    </article>`;
}

function dueTile(data) {
  const due = dueRecurring(data, ui.month);
  if (!due.length) return '';
  return `
    <article class="tile" data-tint="habitudes" style="--w:7; --h:2; --w-md:6">
      <div class="tile-head"><h2 class="tile-title">À confirmer ce mois-ci</h2><span class="tile-meta">dépenses fixes</span></div>
      <ul class="list">${due.map((r) => `
        <li><span class="ellipsis">${esc(r.label)} <span class="tile-meta">· ${esc(r.category)}</span></span>
          <strong>${eur2(r.amount)}</strong>
          <button class="btn-soft btn-small" data-confirm-rec="${esc(r.key)}">Confirmer</button>
          <button class="icon-btn" data-skip-rec="${esc(r.key)}" aria-label="Ignorer ${esc(r.label)} ce mois-ci" title="Ignorer ce mois-ci">✕</button></li>`).join('')}
      </ul>
    </article>`;
}

function categoriesTile(m) {
  const rows = m.cats
    .filter((c) => c.target || c.real || ui.editTargets)
    .sort((a, b) => b.priority - a.priority || b.target - a.target || a.name.localeCompare(b.name, 'fr'));
  return `
    <article class="tile" style="--w:7; --h:5; --w-md:6">
      <div class="tile-head"><h2 class="tile-title">Budget par catégorie</h2>
        <button class="link-btn" data-action="edit-targets">${ui.editTargets ? 'Terminé' : 'Modifier les objectifs'}</button></div>
      <div class="cat-table" role="table" aria-label="Budget, réel et écart par catégorie">
        <div class="cat-row cat-head" role="row"><span role="columnheader">Catégorie</span><span role="columnheader">Réel / budget</span><span role="columnheader">Écart</span></div>
        ${rows.map((c) => {
          const ratio = c.target ? c.real / c.target : (c.real ? 1.01 : 0);
          const over = c.real > c.target;
          const ecart = c.target - c.real;
          return `
          <div class="cat-row" role="row" title="${esc(c.name)} : ${eur2(c.real)} dépensés sur ${eur2(c.target)} prévus">
            <span role="cell" class="ellipsis">${esc(c.name)}</span>
            <span role="cell" class="cat-meter">
              ${ui.editTargets
                ? `<input class="field field-small" inputmode="decimal" data-target="${esc(c.name)}" value="${c.target || ''}" placeholder="0" aria-label="Objectif ${esc(c.name)}">`
                : `<span class="gauge ${over ? 'over' : ''}"><span style="--v:${Math.min(100, ratio * 100)}%"></span></span>
                   <span class="cat-nums">${eur(c.real)} / ${eur(c.target)}</span>`}
            </span>
            <span role="cell" class="cat-gap ${over ? 'is-over' : ''}">${over ? '▲ ' : ''}${eur(Math.abs(ecart))}${over ? ' de plus' : ''}</span>
          </div>`;
        }).join('') || '<p class="tile-empty">Aucune dépense ce mois-ci.</p>'}
      </div>
    </article>`;
}

function journalTile(m) {
  const sorted = [...m.exp].sort((a, b) => b.date.localeCompare(a.date) || b.row - a.row);
  const shown = ui.showAllJournal ? sorted : sorted.slice(0, 12);
  let lastDay = null;
  const items = shown.map((e) => {
    const head = e.date !== lastDay ? `<li class="journal-day">${esc(dayLabel(e.date))}</li>` : '';
    lastDay = e.date;
    return `${head}<li><span class="ellipsis">${esc(e.label)} <span class="tile-meta">· ${esc(e.category)}</span></span>
      <strong>${eur2(e.amount)}</strong>
      <button class="icon-btn" data-del-expense="${e.row}" aria-label="Supprimer ${esc(e.label)}" title="Supprimer">✕</button></li>`;
  }).join('');
  return `
    <article class="tile" style="--w:5; --h:5; --w-md:6">
      <div class="tile-head"><h2 class="tile-title">Journal</h2><span class="tile-meta">${esc(monthLabel(ui.month))}</span></div>
      ${items ? `<ul class="list journal">${items}</ul>` : '<p class="tile-empty">Aucune dépense ce mois-ci.</p>'}
      ${sorted.length > 12 ? `<button class="link-btn" data-action="toggle-journal">${ui.showAllJournal ? 'Réduire' : `Tout voir (${sorted.length})`}</button>` : ''}
    </article>`;
}

function incomesTile(m) {
  return `
    <article class="tile" style="--w:7; --h:3; --w-md:6">
      <div class="tile-head"><h2 class="tile-title">Revenus du mois</h2></div>
      ${ui.editSalary || !m.salary ? `
      <form class="row-form" data-form="salary">
        <input name="salary" class="field" inputmode="decimal" value="${m.salary || ''}" placeholder="Salaire mensuel net" aria-label="Salaire mensuel" autofocus>
        <button class="btn-soft btn-primary" type="submit">Enregistrer</button>
        ${m.salary ? '<button class="btn-soft" type="button" data-action="cancel-salary">Annuler</button>' : ''}
      </form>` : `
      <div class="salary-line ${ui.flash === 'salary' ? 'flash' : ''}">
        <span class="tile-sub">Salaire mensuel</span>
        <strong>${eur2(m.salary)}</strong>
        <button class="link-btn" data-action="edit-salary">Modifier</button>
      </div>`}
      ${m.inc.length ? `<ul class="list">${m.inc.map((e) => `
        <li><span class="ellipsis">${esc(e.label)} <span class="tile-meta">· ${esc(dayLabel(e.date))}</span></span><strong>${eur2(e.amount)}</strong>
        <button class="icon-btn" data-del-income="${e.row}" aria-label="Supprimer ${esc(e.label)}">✕</button></li>`).join('')}</ul>` : ''}
      <form class="row-form tile-foot" data-form="income">
        <input name="label" class="field" placeholder="Aide (ex. CAF)" maxlength="60" required aria-label="Libellé de l'aide">
        <input name="amount" class="field" inputmode="decimal" placeholder="€" required aria-label="Montant" style="max-width:90px">
        <button class="btn-soft" type="submit">Ajouter</button>
      </form>
    </article>`;
}

function recurringTile(data) {
  const names = data.categories.map((c) => c.name);
  return `
    <article class="tile" style="--w:5; --h:3; --w-md:6">
      <div class="tile-head"><h2 class="tile-title">Dépenses fixes</h2><span class="tile-meta">proposées chaque mois</span></div>
      ${data.recurring.length ? `<ul class="list">${data.recurring.map((r) => `
        <li><span class="ellipsis">${esc(r.label)} <span class="tile-meta">· ${esc(r.category)}</span></span><strong>${eur2(r.amount)}</strong>
        <button class="icon-btn" data-del-rec="${r.row}" aria-label="Supprimer ${esc(r.label)}">✕</button></li>`).join('')}</ul>`
        : '<p class="tile-sub">Loyer, box, mobile, prêt… Ajoute-les une fois, l\'app te les proposera chaque mois.</p>'}
      <form class="stack-form tile-foot" data-form="recurring">
        <div class="row-form">
          <input name="label" class="field" placeholder="Libellé" maxlength="60" required aria-label="Libellé">
          <input name="amount" class="field" inputmode="decimal" placeholder="€" required aria-label="Montant" style="max-width:80px">
        </div>
        <div class="row-form">
          <select name="category" class="field" aria-label="Catégorie">${names.map((n) => `<option>${esc(n)}</option>`).join('')}</select>
          <button class="btn-soft" type="submit">Ajouter</button>
        </div>
      </form>
    </article>`;
}

function importTile() {
  if (!ui.plan) return '';
  const { months, fixes, ignored } = ui.plan;
  const todo = pendingImport(ui.plan, ui.data);
  const n = todo.expenses.length;
  const total = todo.expenses.reduce((s, e) => s + e.amount, 0);
  const parts = [n ? `${n} dépense${n > 1 ? 's' : ''}` : '', todo.targets.length ? `${todo.targets.length} objectif${todo.targets.length > 1 ? 's' : ''}` : ''].filter(Boolean);
  return `
    <article class="tile" data-tint="budget-clair" style="--w:12; --w-md:6">
      <div class="tile-head"><h2 class="tile-title">Reprendre l'ancien budget</h2>
        <span class="tile-meta">${n ? `${n} dépenses · ${eur2(total)}` : 'dépenses déjà reprises'}</span></div>
      <div class="import-cols">
        <div>
          <h3 class="import-title">Dans le fichier</h3>
          <ul class="list">${months.map(([m, v]) => `
            <li><span class="ellipsis">${esc(monthLabel(m))} <span class="tile-meta">· ${v.count} dépenses</span></span><strong>${eur2(v.total)}</strong></li>`).join('')}</ul>
          ${todo.targets.length ? `<p class="tile-sub">${todo.targets.length} objectifs mensuels encore vides seront aussi remplis.</p>` : ''}
          ${ignored ? `<p class="tile-sub">${ignored} ligne${ignored > 1 ? 's' : ''} sans date ou sans montant, laissée${ignored > 1 ? 's' : ''} de côté.</p>` : ''}
        </div>
        ${fixes.length ? `<div>
          <h3 class="import-title">Lignes corrigées (${fixes.length})</h3>
          <ul class="list import-fixes">${fixes.map((e) => `
            <li><span>${esc(e.label)} <span class="tile-meta">· ${esc(dayLabel(e.date))} · ${esc(e.notes.join(', '))}</span></span><strong>${eur2(e.amount)}</strong></li>`).join('')}</ul>
        </div>` : ''}
      </div>
      <div class="row-form tile-foot">
        ${parts.length ? `<button class="btn-soft btn-primary" data-action="confirm-import" ${ui.busy ? 'disabled' : ''}>Reprendre ${parts.join(' et ')}</button>` : ''}
        <button class="btn-soft" data-action="cancel-import">${parts.length ? 'Annuler' : 'Fermer'}</button>
      </div>
    </article>`;
}

async function onFile(e) {
  const input = e.target.closest('[data-import]');
  const file = input?.files?.[0];
  if (!file) return;
  try { ui.plan = await prepareImport(file, ui.data.categories); ui.error = null; }
  catch (err) {
    ui.plan = null;
    ui.error = err.message === 'no-journal'
      ? 'Pas de journal trouvé dans ce fichier : il faut un onglet avec Date, Libellé, Catégorie et Montant.'
      : "Ce fichier n'a pas pu être lu. Choisis ton ancien budget au format .xlsx.";
    console.warn(err);
  }
  render();
}

async function confirmImport() {
  const plan = ui.plan;
  await run(async () => {
    // Relecture juste avant d'écrire : relancer l'import ne crée jamais de doublon
    const data = await loadBudget();
    const todo = pendingImport(plan, data);
    if (todo.expenses.length) await addExpenses(todo.expenses);
    if (todo.targets.length) await setTargets(data.categories, todo.targets);
    ui.plan = null;
    ui.month = plan.months.at(-1)[0];
  }, 'Ancien budget repris.');
}

function render() {
  if (!root || !root.isConnected) return;
  const nav = `
    <div class="month-nav">
      <button class="icon-btn" data-month="-1" aria-label="Mois précédent">‹</button>
      <h2 class="month-title">${esc(monthLabel(ui.month))}</h2>
      <button class="icon-btn" data-month="1" aria-label="Mois suivant">›</button>
      ${ui.data && !ui.plan && !ui.data.expenses.some((e) => e.origin.startsWith(IMPORT_PREFIX)) ? `<label class="chip import-chip">Reprendre un ancien budget
        <input type="file" data-import accept=".xlsx" class="import-input"></label>` : ''}
      ${ui.busy ? '<span class="tile-meta">mise à jour…</span>' : ''}
      ${spreadsheetUrl() ? `<a class="chip sheet-link" href="${esc(spreadsheetUrl())}" target="_blank" rel="noopener">Ouvrir le Google Sheet</a>` : ''}
    </div>
    ${ui.error ? `<p class="tile-error">${esc(ui.error)}</p>` : ''}`;

  if (!isConnected()) {
    root.innerHTML = `<section class="bento"><article class="tile" style="--w:12; --h:1">
      <div class="tile-head"><h2 class="tile-title">Budget</h2></div>
      <p class="tile-empty">Connecte-toi à Google (en haut à droite) : ton budget est rangé dans un Google Sheet de ton Drive.</p></article></section>`;
    return;
  }
  if (!ui.data) {
    root.innerHTML = `<div class="month-bar">${nav}</div><section class="bento"><article class="tile" style="--w:12; --h:1"><p class="tile-empty">Chargement du budget…</p></article></section>`;
    return;
  }
  const m = computeMonth(ui.data, ui.month);
  root.innerHTML = `
    <div class="month-bar">${nav}</div>
    <section class="bento">
      ${importTile()}
      ${statTiles(m)}
      ${dueTile(ui.data)}
      ${quickAddTile(ui.data)}
      ${categoriesTile(m)}
      ${journalTile(m)}
      ${incomesTile(m)}
      ${recurringTile(ui.data)}
    </section>`;
}

/* ---------- Données ---------- */

async function refresh() {
  if (!isConnected()) return render();
  ui.busy = true; render();
  try { ui.data = await loadBudget(); ui.error = null; }
  catch (e) {
    ui.error = e.status === 403
      ? "Accès refusé au Google Sheet. Vérifie que l'API Google Sheets est activée, puis reconnecte-toi."
      : 'Impossible de charger le budget pour le moment.';
    console.warn(e);
  }
  ui.busy = false; render();
}

const parseAmount = (v) => parseFloat(String(v).replace(/\s/g, '').replace('€', '').replace(',', '.'));

let toastTimer = null;
function toast(msg) {
  let t = document.getElementById('toast');
  if (!t) { t = document.createElement('div'); t.id = 'toast'; t.className = 'toast'; t.setAttribute('role', 'status'); document.body.appendChild(t); }
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.classList.remove('show'); ui.flash = null; }, 2600);
}

async function run(action, notice) {
  ui.busy = true; render();
  try { await action(); await refresh(); if (notice) toast(notice); }
  catch (e) { ui.busy = false; ui.error = "L'enregistrement n'a pas abouti. Réessaie dans un instant."; console.warn(e); render(); }
}

/* ---------- Interactions ---------- */

async function onClick(e) {
  const b = e.target.closest('button');
  if (!b || !root.contains(b)) return;
  if (b.dataset.month) { ui.month = shiftMonth(ui.month, Number(b.dataset.month)); ui.showAllJournal = false; render(); }
  else if (b.dataset.action === 'edit-targets') {
    if (ui.editTargets) {
      const inputs = [...root.querySelectorAll('[data-target]')];
      const changed = inputs.filter((i) => {
        const c = ui.data.categories.find((x) => x.name === i.dataset.target);
        return (parseAmount(i.value) || 0) !== (c?.target || 0);
      });
      ui.editTargets = false;
      if (changed.length) {
        await run(async () => { for (const i of changed) await setTarget(ui.data.categories, i.dataset.target, parseAmount(i.value) || 0); }, 'Objectifs enregistrés.');
      } else render();
    } else { ui.editTargets = true; render(); }
  }
  else if (b.dataset.action === 'confirm-import') confirmImport();
  else if (b.dataset.action === 'cancel-import') { ui.plan = null; render(); }
  else if (b.dataset.action === 'edit-salary') { ui.editSalary = true; render(); root.querySelector('[name="salary"]')?.select(); }
  else if (b.dataset.action === 'cancel-salary') { ui.editSalary = false; render(); }
  else if (b.dataset.action === 'toggle-journal') { ui.showAllJournal = !ui.showAllJournal; render(); }
  else if (b.dataset.delExpense) run(() => removeExpense(Number(b.dataset.delExpense)), 'Dépense supprimée.');
  else if (b.dataset.delIncome) run(() => removeIncome(Number(b.dataset.delIncome)), 'Revenu supprimé.');
  else if (b.dataset.delRec) run(() => removeRecurring(Number(b.dataset.delRec)), 'Dépense fixe supprimée.');
  else if (b.dataset.confirmRec) {
    const r = dueRecurring(ui.data, ui.month).find((x) => x.key === b.dataset.confirmRec);
    if (r) run(() => addExpense({ date: r.date, label: r.label, category: r.category, amount: r.amount, origin: r.key }), `${r.label} ajouté.`);
  } else if (b.dataset.skipRec) {
    update((s) => { s.budgetSkips ||= {}; s.budgetSkips[b.dataset.skipRec] = true; });
    render();
  }
}

async function onSubmit(e) {
  const form = e.target.closest('form[data-form]');
  if (!form) return;
  e.preventDefault();
  const f = new FormData(form);
  const kind = form.dataset.form;
  if (kind === 'expense') {
    const amount = parseAmount(f.get('amount'));
    if (!(amount > 0)) { ui.error = 'Montant invalide.'; return render(); }
    const date = f.get('date') || todayKey();
    await run(() => addExpense({ date, label: String(f.get('label')).trim(), category: f.get('category'), amount }), `Dépense de ${eur2(amount)} ajoutée.`);
    root.querySelector('[data-form="expense"] [name="amount"]')?.focus();
  } else if (kind === 'income') {
    const amount = parseAmount(f.get('amount'));
    if (!(amount > 0)) return;
    const date = monthOf(todayKey()) === ui.month ? todayKey() : `${ui.month}-01`;
    run(() => addIncome({ date, label: String(f.get('label')).trim(), amount }), `${String(f.get('label')).trim()} : ${eur2(amount)} ajouté aux revenus.`);
  } else if (kind === 'salary') {
    const amount = parseAmount(f.get('salary'));
    if (amount >= 0) { ui.editSalary = false; ui.flash = 'salary'; run(() => setSalary(amount), `Salaire enregistré : ${eur2(amount)}`); }
  } else if (kind === 'recurring') {
    const amount = parseAmount(f.get('amount'));
    if (!(amount > 0)) return;
    run(() => addRecurring({ label: String(f.get('label')).trim(), category: f.get('category'), amount }), `${String(f.get('label')).trim()} ajoutée aux dépenses fixes.`);
  }
}

export function renderBudget(el) {
  el.innerHTML = '<div class="budget"></div>';
  root = el.firstElementChild;
  root.addEventListener('click', onClick);
  root.addEventListener('submit', onSubmit);
  root.addEventListener('change', onFile);
  render();
  refresh();
}

// Pour la tuile de l'accueil
export async function monthSummary() {
  const data = ui.data || await loadBudget();
  ui.data = data;
  return computeMonth(data, todayKey().slice(0, 7));
}
