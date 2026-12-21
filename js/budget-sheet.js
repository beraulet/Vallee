// Budget stocké dans un Google Sheet « Vallée – Budget » créé par l'app dans ton Drive.
// Onglets : Dépenses, Revenus, Catégories, Récurrentes, Réglages.
import { api } from './google.js?v=202612211659';
import { get, update } from './store.js?v=202612211659';

const SHEETS = 'https://sheets.googleapis.com/v4/spreadsheets';
const TITLE = 'Vallée – Budget';

const TABS = {
  depenses:   { title: 'Dépenses',    head: ['Date', 'Libellé', 'Catégorie', 'Montant', 'Origine'] },
  revenus:    { title: 'Revenus',     head: ['Date', 'Libellé', 'Montant'] },
  categories: { title: 'Catégories',  head: ['Catégorie', 'Priorité', 'Objectif mensuel'] },
  recurrentes:{ title: 'Récurrentes', head: ['Libellé', 'Catégorie', 'Montant', 'Jour du mois'] },
  reglages:   { title: 'Réglages',    head: ['Clé', 'Valeur'] },
};

// Catégories de départ (sans montants : les objectifs se règlent dans l'app ou via l'import)
const DEFAULT_CATEGORIES = [
  ['Loyer', 4], ['Electricité', 4], ['Courses Alimentaires', 4], ['Impôts', 4], ['Prêt (Intérêts)', 4],
  ['Prêt (Assurance)', 4], ['Banque', 4], ['Repas centre', 4], ['Lessive', 4], ['Internet', 3], ['Mobile', 3],
  ['Abonnements', 1], ['Trajets', 2], ['Cadeaux', 2], ['Soins', 2], ['Bar', 1], ['Restaurant', 1],
  ['Vetements', 1], ['Electroménager', 1], ['Sortie', 1], ['Voyage', 1], ['Autres', 1], ['Dépense Exceptionnelle', 1],
];

/* ---------- Dates : Sheets renvoie des numéros de série (jours depuis le 30/12/1899) ---------- */
const EPOCH = Date.UTC(1899, 11, 30);
export const serialToKey = (n) => {
  if (typeof n === 'string') return n.slice(0, 10);
  const d = new Date(EPOCH + Math.round(n) * 86400000);
  return d.toISOString().slice(0, 10);
};
export const monthOf = (key) => key.slice(0, 7);

/* ---------- Fichier ---------- */

let sheetIds = null; // titre d'onglet -> sheetId (pour supprimer une ligne)

async function findSpreadsheet() {
  const known = get().budgetSheetId;
  if (known) return known;
  const q = encodeURIComponent(`name='${TITLE}' and mimeType='application/vnd.google-apps.spreadsheet' and trashed=false`);
  const r = await api(`https://www.googleapis.com/drive/v3/files?q=${q}&fields=files(id)&orderBy=createdTime`);
  const id = r.files?.[0]?.id;
  if (id) update((s) => { s.budgetSheetId = id; });
  return id || null;
}

async function createSpreadsheet() {
  const r = await api(SHEETS, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      properties: { title: TITLE, locale: 'fr_FR' },
      sheets: Object.values(TABS).map((t) => ({
        properties: { title: t.title, gridProperties: { frozenRowCount: 1 } },
      })),
    }),
  });
  const id = r.spreadsheetId;
  await api(`${SHEETS}/${id}/values:batchUpdate`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      valueInputOption: 'USER_ENTERED',
      data: [
        ...Object.values(TABS).map((t) => ({ range: `'${t.title}'!A1`, values: [t.head] })),
        { range: `'${TABS.categories.title}'!A2`, values: DEFAULT_CATEGORIES.map(([c, p]) => [c, p, 0]) },
        { range: `'${TABS.reglages.title}'!A2`, values: [['Salaire', 0]] },
      ],
    }),
  });
  update((s) => { s.budgetSheetId = id; });
  return id;
}

export async function ensureSpreadsheet() {
  return (await findSpreadsheet()) || createSpreadsheet();
}

export const spreadsheetUrl = () => (get().budgetSheetId ? `https://docs.google.com/spreadsheets/d/${get().budgetSheetId}/edit` : null);

/* ---------- Lecture ---------- */

export async function loadBudget() {
  const id = await ensureSpreadsheet();
  const ranges = Object.values(TABS).map((t) => `ranges=${encodeURIComponent(`'${t.title}'!A2:E`)}`).join('&');
  let r;
  try {
    r = await api(`${SHEETS}/${id}/values:batchGet?${ranges}&valueRenderOption=UNFORMATTED_VALUE&dateTimeRenderOption=SERIAL_NUMBER`);
  } catch (e) {
    // Fichier supprimé ou inaccessible : on en recrée un
    if (e.status === 404) { update((s) => { delete s.budgetSheetId; }); return loadBudget(); }
    throw e;
  }
  const [dep, rev, cat, rec, reg] = r.valueRanges.map((v) => v.values || []);
  const num = (v) => (typeof v === 'number' ? v : parseFloat(String(v ?? '').replace(',', '.')) || 0);

  return {
    id,
    expenses: dep.map((row, i) => ({
      row: i + 2, date: row[0] != null && row[0] !== '' ? serialToKey(row[0]) : null,
      label: String(row[1] ?? ''), category: String(row[2] ?? 'Autres') || 'Autres', amount: num(row[3]), origin: String(row[4] ?? ''),
    })).filter((e) => e.date && e.amount),
    incomes: rev.map((row, i) => ({
      row: i + 2, date: row[0] != null && row[0] !== '' ? serialToKey(row[0]) : null, label: String(row[1] ?? ''), amount: num(row[2]),
    })).filter((e) => e.date && e.amount),
    categories: cat.filter((row) => row[0]).map((row) => ({ name: String(row[0]), priority: num(row[1]) || 1, target: num(row[2]) })),
    recurring: rec.filter((row) => row[0]).map((row, i) => ({
      row: i + 2, label: String(row[0]), category: String(row[1] ?? 'Autres'), amount: num(row[2]), day: Math.min(28, Math.max(1, num(row[3]) || 1)),
    })),
    settings: Object.fromEntries(reg.filter((row) => row[0]).map((row) => [String(row[0]), row[1]])),
  };
}

/* ---------- Écriture ---------- */

async function append(tab, rows) {
  const id = await ensureSpreadsheet();
  return api(`${SHEETS}/${id}/values/${encodeURIComponent(`'${TABS[tab].title}'!A1`)}:append?valueInputOption=USER_ENTERED&insertDataOption=INSERT_ROWS`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ values: rows }),
  });
}

async function setValues(range, values) {
  const id = await ensureSpreadsheet();
  return api(`${SHEETS}/${id}/values/${encodeURIComponent(range)}?valueInputOption=USER_ENTERED`, {
    method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ values }),
  });
}

async function deleteRow(tab, row) {
  const id = await ensureSpreadsheet();
  if (!sheetIds) {
    const meta = await api(`${SHEETS}/${id}?fields=sheets.properties(sheetId,title)`);
    sheetIds = Object.fromEntries(meta.sheets.map((s) => [s.properties.title, s.properties.sheetId]));
  }
  return api(`${SHEETS}/${id}:batchUpdate`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ requests: [{ deleteDimension: { range: { sheetId: sheetIds[TABS[tab].title], dimension: 'ROWS', startIndex: row - 1, endIndex: row } } }] }),
  });
}

// Montants écrits avec un point décimal : le Sheet est en locale fr, on passe donc par des nombres JSON
export const addExpense = ({ date, label, category, amount, origin = '' }) =>
  append('depenses', [[date, label, category, Number(amount), origin]]);
export const addIncome = ({ date, label, amount }) => append('revenus', [[date, label, Number(amount)]]);
export const removeExpense = (row) => deleteRow('depenses', row);
export const removeIncome = (row) => deleteRow('revenus', row);
export const addRecurring = ({ label, category, amount, day }) => append('recurrentes', [[label, category, Number(amount), Number(day)]]);
export const removeRecurring = (row) => deleteRow('recurrentes', row);

export async function setSalary(amount) {
  const b = await loadBudget();
  const keys = Object.keys(b.settings);
  const idx = keys.indexOf('Salaire');
  const row = idx >= 0 ? idx + 2 : keys.length + 2;
  return setValues(`'${TABS.reglages.title}'!A${row}:B${row}`, [['Salaire', Number(amount)]]);
}

export async function setTarget(categories, name, target) {
  const idx = categories.findIndex((c) => c.name === name);
  if (idx < 0) return append('categories', [[name, 1, Number(target)]]);
  return setValues(`'${TABS.categories.title}'!C${idx + 2}`, [[Number(target)]]);
}

export const addCategory = (name, priority = 1, target = 0) => append('categories', [[name, priority, Number(target)]]);

/* ---------- Import de l'ancien fichier Excel ---------- */

export async function importWorkbook(file, current) {
  const XLSX = await import('https://cdn.sheetjs.com/xlsx-0.20.3/package/xlsx.mjs');
  const wb = XLSX.read(await file.arrayBuffer(), { cellDates: true });
  const sheetLike = (re) => wb.SheetNames.find((n) => re.test(n.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()));

  const journalName = sheetLike(/journal|depense/);
  if (!journalName) throw new Error("Je ne trouve pas d'onglet « Journal des dépenses » dans ce fichier.");
  const rows = XLSX.utils.sheet_to_json(wb.Sheets[journalName], { header: 1, raw: true }).slice(1);

  const toKey = (v) => {
    if (v instanceof Date) return `${v.getFullYear()}-${String(v.getMonth() + 1).padStart(2, '0')}-${String(v.getDate()).padStart(2, '0')}`;
    if (typeof v === 'number') return serialToKey(v);
    return null;
  };
  // Colonnes repérées par leur titre
  const head = XLSX.utils.sheet_to_json(wb.Sheets[journalName], { header: 1 })[0].map((h) => String(h || '').toLowerCase());
  const col = (re, fallback) => { const i = head.findIndex((h) => re.test(h)); return i >= 0 ? i : fallback; };
  const cDate = col(/date/, 0), cLabel = col(/libel/, 2), cCat = col(/cat/, 3), cAmt = col(/montant/, 4);

  let items = rows
    .map((r) => ({ date: toKey(r[cDate]), label: String(r[cLabel] ?? '').trim(), category: String(r[cCat] ?? '').trim() || 'Autres', amount: Number(r[cAmt]) }))
    .filter((e) => e.date && e.amount);

  // Fautes de frappe sur l'année : on ramène à l'année la plus fréquente
  const years = {}; items.forEach((e) => { const y = e.date.slice(0, 4); years[y] = (years[y] || 0) + 1; });
  const mainYear = Object.entries(years).sort((a, b) => b[1] - a[1])[0]?.[0];
  let fixed = 0;
  items = items.map((e) => { if (e.date.slice(0, 4) !== mainYear) { fixed++; return { ...e, date: mainYear + e.date.slice(4) }; } return e; });

  // Évite les doublons si l'import est relancé
  const seen = new Set(current.expenses.map((e) => `${e.date}|${e.label}|${e.amount}`));
  const fresh = items.filter((e) => !seen.has(`${e.date}|${e.label}|${e.amount}`));
  if (fresh.length) await append('depenses', fresh.map((e) => [e.date, e.label, e.category, e.amount, 'import']));

  // Objectifs par catégorie (onglet Config)
  const configName = sheetLike(/config/);
  let targets = 0;
  if (configName) {
    const cfg = XLSX.utils.sheet_to_json(wb.Sheets[configName], { header: 1, raw: true }).slice(1).filter((r) => r[0]);
    const known = new Map(current.categories.map((c, i) => [c.name, i]));
    const updates = [], extra = [];
    for (const [name, prio, target] of cfg) {
      const n = String(name).trim();
      if (known.has(n)) updates.push({ range: `'${TABS.categories.title}'!B${known.get(n) + 2}:C${known.get(n) + 2}`, values: [[Number(prio) || 1, Number(target) || 0]] });
      else extra.push([n, Number(prio) || 1, Number(target) || 0]);
      targets++;
    }
    const id = await ensureSpreadsheet();
    if (updates.length) await api(`${SHEETS}/${id}/values:batchUpdate`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ valueInputOption: 'USER_ENTERED', data: updates }),
    });
    if (extra.length) await append('categories', extra);
  }

  // Catégories utilisées mais inconnues
  const allCats = new Set([...current.categories.map((c) => c.name)]);
  const missing = [...new Set(fresh.map((e) => e.category))].filter((c) => !allCats.has(c));
  if (missing.length) await append('categories', missing.map((c) => [c, 1, 0]));

  // Salaire (onglet Dashboard : valeur sous « Salaire »)
  let salary = null;
  const dashName = sheetLike(/dashboard|tableau de bord/);
  if (dashName) {
    const grid = XLSX.utils.sheet_to_json(wb.Sheets[dashName], { header: 1, raw: true });
    grid.forEach((r, i) => r.forEach((v, j) => {
      if (String(v).trim().toLowerCase() === 'salaire' && typeof grid[i + 1]?.[j] === 'number') salary = grid[i + 1][j];
    }));
    if (salary && !Number(current.settings.Salaire)) await setSalary(salary);
  }

  return { imported: fresh.length, skipped: items.length - fresh.length, fixedYears: fixed, mainYear, targets, newCategories: missing, salary };
}
