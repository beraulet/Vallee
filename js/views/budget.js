import { isConnected } from '../google.js?v=202612211659';
import { get, update, todayKey } from '../store.js?v=202612211659';
import {
  loadBudget, addExpense, removeExpense, addIncome, removeIncome, addRecurring, removeRecurring,
  setSalary, setTarget, importWorkbook, spreadsheetUrl, monthOf,
} from '../budget-sheet.js?v=202612211659';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const eur = (n, d = 0) => (Number(n) || 0).toLocaleString('fr-FR', { style: 'currency', currency: 'EUR', minimumFractionDigits: d, maximumFractionDigits: d });
const eur2 = (n) => eur(n, 2);
const monthLabel = (m) => new Date(`${m}-01T12:00:00`).toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' });
const shiftMonth = (m, k) => { const d = new Date(`${m}-01T12:00:00`); d.setMonth(d.getMonth() + k); return todayKey(d).slice(0, 7); };
const dayLabel = (k) => new Date(`${k}T12:00:00`).toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric', month: 'short' });

// État de la vue
const ui = { month: todayKey().slice(0, 7), data: null, error: null, busy: false, editTargets: false, notice: null, showAllJournal: false };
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

// Récurrentes du mois dont le jour est passé et pas encore confirmées / ignorées
function dueRecurring(data, month) {
  const today = todayKey();
  const skips = get().budgetSkips || {};
  return data.recurring.filter((r) => {
    const key = `rec:${r.label}:${month}`;
    const dueDate = `${month}-${String(r.day).padStart(2, '0')}`;
    return dueDate <= today && !skips[key] && !data.expenses.some((e) => e.origin === key);
  }).map((r) => ({ ...r, key: `rec:${r.label}:${month}`, date: `${month}-${String(r.day).padStart(2, '0')}` }));
}

/* ---------- Rendu ---------- */

function statTiles(m) {
  const pct = m.budget ? Math.min(100, (m.spent / m.budget) * 100) : 0;
  const over = m.budget && m.spent > m.budget;
  return `
    <article class="tile" data-tint="persimmon" style="--w:4; --h:2; --w-md:3">
      <div class="tile-head"><h2 class="tile-title">Reste à vivre</h2><span class="tile-meta">${esc(monthLabel(ui.month))}</span></div>
      <p class="tile-big">${eur(m.reste)}</p>
      <p class="tile-sub">${m.rate != null ? `${Math.round(m.rate * 100)} % des revenus non dépensés` : 'Renseigne ton salaire pour le calculer'}</p>
    </article>
    <article class="tile" data-tint="sage" data-half style="--w:4; --h:2; --w-md:3">
      <div class="tile-head"><h2 class="tile-title">Dépensé</h2><span class="tile-meta">${m.exp.length} dépense${m.exp.length > 1 ? 's' : ''}</span></div>
      <p class="tile-big">${eur(m.spent)}</p>
      <div class="tile-foot">
        <div class="gauge ${over ? 'over' : ''}" title="${eur(m.spent)} sur ${eur(m.budget)} prévus"><span style="--v:${pct}%"></span></div>
        <p class="tile-sub">${m.budget ? `${over ? '▲ ' : ''}sur ${eur(m.budget)} prévus` : 'Aucun objectif défini'}</p>
      </div>
    </article>
    <article class="tile" data-tint="honey" data-half style="--w:4; --h:2; --w-md:6">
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
    <article class="tile tile--first-mobile" data-tint="blossom" style="--w:5; --h:3; --w-md:6">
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
    <article class="tile" data-tint="honey" style="--w:7; --h:2; --w-md:6">
      <div class="tile-head"><h2 class="tile-title">À confirmer ce mois-ci</h2><span class="tile-meta">dépenses récurrentes</span></div>
      <ul class="list">${due.map((r) => `
        <li><span class="ellipsis">${esc(r.label)} <span class="tile-meta">· ${esc(r.category)} · le ${r.day}</span></span>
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
    <article class="tile" data-tint="jade" style="--w:7; --h:5; --w-md:6">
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
    <article class="tile" data-tint="mist" style="--w:5; --h:5; --w-md:6">
      <div class="tile-head"><h2 class="tile-title">Journal</h2><span class="tile-meta">${esc(monthLabel(ui.month))}</span></div>
      ${items ? `<ul class="list journal">${items}</ul>` : '<p class="tile-empty">Aucune dépense ce mois-ci.</p>'}
      ${sorted.length > 12 ? `<button class="link-btn" data-action="toggle-journal">${ui.showAllJournal ? 'Réduire' : `Tout voir (${sorted.length})`}</button>` : ''}
    </article>`;
}

function incomesTile(m) {
  return `
    <article class="tile" data-tint="honey" style="--w:6; --h:3; --w-md:6">
      <div class="tile-head"><h2 class="tile-title">Revenus du mois</h2></div>
      <form class="row-form" data-form="salary">
        <label class="tile-sub" style="flex:none">Salaire mensuel</label>
        <input name="salary" class="field" inputmode="decimal" value="${m.salary || ''}" placeholder="0" aria-label="Salaire mensuel">
        <button class="btn-soft" type="submit">OK</button>
      </form>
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
    <article class="tile" data-tint="plum" style="--w:6; --h:3; --w-md:6">
      <div class="tile-head"><h2 class="tile-title">Dépenses récurrentes</h2><span class="tile-meta">proposées chaque mois</span></div>
      ${data.recurring.length ? `<ul class="list">${data.recurring.map((r) => `
        <li><span class="ellipsis">${esc(r.label)} <span class="tile-meta">· le ${r.day} · ${esc(r.category)}</span></span><strong>${eur2(r.amount)}</strong>
        <button class="icon-btn" data-del-rec="${r.row}" aria-label="Supprimer ${esc(r.label)}">✕</button></li>`).join('')}</ul>`
        : '<p class="tile-sub">Loyer, box, mobile, prêt… Ajoute-les une fois, l\'app te les proposera chaque mois.</p>'}
      <form class="stack-form tile-foot" data-form="recurring">
        <div class="row-form">
          <input name="label" class="field" placeholder="Libellé" maxlength="60" required aria-label="Libellé">
          <input name="amount" class="field" inputmode="decimal" placeholder="€" required aria-label="Montant" style="max-width:80px">
          <input name="day" class="field" type="number" min="1" max="28" placeholder="jour" required aria-label="Jour du mois" style="max-width:70px">
        </div>
        <div class="row-form">
          <select name="category" class="field" aria-label="Catégorie">${names.map((n) => `<option>${esc(n)}</option>`).join('')}</select>
          <button class="btn-soft" type="submit">Ajouter</button>
        </div>
      </form>
    </article>`;
}

function importTile(data) {
  const empty = !data.expenses.length;
  return `
    <article class="tile" data-tint="sage" style="--w:${empty ? 12 : 6}; --h:2; --w-md:6" ${empty ? '' : 'data-secondary'}>
      <div class="tile-head"><h2 class="tile-title">${empty ? 'Reprendre ton ancien budget' : 'Importer un fichier'}</h2>
        ${spreadsheetUrl() ? `<a class="tile-meta" href="${esc(spreadsheetUrl())}" target="_blank" rel="noopener">ouvrir le Google Sheet</a>` : ''}</div>
      <p class="tile-sub">Choisis ton fichier Excel (journal des dépenses + config). Les doublons sont ignorés si tu relances l'import.</p>
      <label class="btn-soft file-btn tile-foot">Choisir le fichier .xlsx<input type="file" accept=".xlsx,.xls" data-import hidden></label>
    </article>`;
}

function render() {
  if (!root || !root.isConnected) return;
  const nav = `
    <div class="month-nav">
      <button class="icon-btn" data-month="-1" aria-label="Mois précédent">‹</button>
      <h2 class="month-title">${esc(monthLabel(ui.month))}</h2>
      <button class="icon-btn" data-month="1" aria-label="Mois suivant">›</button>
      ${ui.busy ? '<span class="tile-meta">mise à jour…</span>' : ''}
    </div>
    ${ui.notice ? `<p class="notice">${esc(ui.notice)}</p>` : ''}
    ${ui.error ? `<p class="tile-error">${esc(ui.error)}</p>` : ''}`;

  if (!isConnected()) {
    root.innerHTML = `<div class="hero hero--small"></div><section class="bento"><article class="tile" style="--w:12; --h:2">
      <div class="tile-head"><h2 class="tile-title">Budget</h2></div>
      <p class="tile-empty">Connecte-toi à Google (en haut à droite) : ton budget est rangé dans un Google Sheet de ton Drive.</p></article></section>`;
    return;
  }
  if (!ui.data) {
    root.innerHTML = `<div class="hero hero--small">${nav}</div><section class="bento"><article class="tile" style="--w:12; --h:2"><p class="tile-empty">Chargement du budget…</p></article></section>`;
    return;
  }
  const m = computeMonth(ui.data, ui.month);
  root.innerHTML = `
    <div class="hero hero--small">${nav}</div>
    <section class="bento">
      ${statTiles(m)}
      ${dueTile(ui.data)}
      ${quickAddTile(ui.data)}
      ${categoriesTile(m)}
      ${journalTile(m)}
      ${incomesTile(m)}
      ${recurringTile(ui.data)}
      ${importTile(ui.data)}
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

async function run(action, notice) {
  ui.busy = true; ui.notice = null; render();
  try { await action(); ui.notice = notice || null; await refresh(); }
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
  else if (b.dataset.action === 'toggle-journal') { ui.showAllJournal = !ui.showAllJournal; render(); }
  else if (b.dataset.delExpense) run(() => removeExpense(Number(b.dataset.delExpense)), 'Dépense supprimée.');
  else if (b.dataset.delIncome) run(() => removeIncome(Number(b.dataset.delIncome)));
  else if (b.dataset.delRec) run(() => removeRecurring(Number(b.dataset.delRec)));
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
    run(() => addIncome({ date, label: String(f.get('label')).trim(), amount }));
  } else if (kind === 'salary') {
    const amount = parseAmount(f.get('salary'));
    if (amount >= 0) run(() => setSalary(amount), 'Salaire enregistré.');
  } else if (kind === 'recurring') {
    const amount = parseAmount(f.get('amount'));
    if (!(amount > 0)) return;
    run(() => addRecurring({ label: String(f.get('label')).trim(), category: f.get('category'), amount, day: Number(f.get('day')) }));
  }
}

async function onChange(e) {
  const input = e.target.closest('[data-import]');
  if (!input?.files?.[0]) return;
  ui.busy = true; ui.notice = null; ui.error = null; render();
  try {
    const r = await importWorkbook(input.files[0], ui.data);
    ui.notice = `Import terminé : ${r.imported} dépense${r.imported > 1 ? 's' : ''} ajoutée${r.imported > 1 ? 's' : ''}`
      + (r.skipped ? `, ${r.skipped} déjà présente${r.skipped > 1 ? 's' : ''}` : '')
      + (r.fixedYears ? `, ${r.fixedYears} date${r.fixedYears > 1 ? 's' : ''} corrigée${r.fixedYears > 1 ? 's' : ''} en ${r.mainYear}` : '')
      + (r.targets ? `, ${r.targets} objectifs repris` : '')
      + (r.salary ? `, salaire repris` : '') + '.';
    const months = [...new Set(ui.data.expenses.map((x) => monthOf(x.date)))];
    await refresh();
    const last = ui.data.expenses.map((x) => monthOf(x.date)).sort().pop();
    if (!months.length && last) { ui.month = last; render(); }
  } catch (err) {
    ui.busy = false; ui.error = err.message?.includes('onglet') ? err.message : "L'import n'a pas abouti. Vérifie que c'est bien ton fichier Excel de budget.";
    console.warn(err); render();
  }
}

export function renderBudget(el) {
  el.innerHTML = '<div class="budget"></div>';
  root = el.firstElementChild;
  root.addEventListener('click', onClick);
  root.addEventListener('submit', onSubmit);
  root.addEventListener('change', onChange);
  ui.notice = null;
  render();
  refresh();
}

// Pour la tuile de l'accueil
export async function monthSummary() {
  const data = ui.data || await loadBudget();
  ui.data = data;
  return computeMonth(data, todayKey().slice(0, 7));
}
