// Budget stocké dans un Google Sheet « Vallée – Budget » créé par l'app dans ton Drive.
// Onglets : Dépenses, Revenus, Catégories, Récurrentes, Réglages.
import { api } from './google.js?v=202612301017';
import { get, update } from './store.js?v=202612301017';

const SHEETS = 'https://sheets.googleapis.com/v4/spreadsheets';
const TITLE = 'Vallée – Budget';

const TABS = {
  depenses:   { title: 'Dépenses',    head: ['Date', 'Libellé', 'Catégorie', 'Montant', 'Origine'] },
  revenus:    { title: 'Revenus',     head: ['Date', 'Libellé', 'Montant'] },
  categories: { title: 'Catégories',  head: ['Catégorie', 'Priorité', 'Objectif mensuel'] },
  recurrentes:{ title: 'Récurrentes', head: ['Libellé', 'Catégorie', 'Montant'] },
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
      row: i + 2, label: String(row[0]), category: String(row[1] ?? 'Autres'), amount: num(row[2]),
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
export const addExpenses = (list) =>
  append('depenses', list.map((e) => [e.date, e.label, e.category, Number(e.amount), e.origin || '']));
export const addIncome = ({ date, label, amount }) => append('revenus', [[date, label, Number(amount)]]);
export const removeExpense = (row) => deleteRow('depenses', row);
export const removeIncome = (row) => deleteRow('revenus', row);
export const addRecurring = ({ label, category, amount }) => append('recurrentes', [[label, category, Number(amount)]]);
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

// Plusieurs objectifs en une seule requête (catégories déjà présentes dans le Sheet)
export async function setTargets(categories, targets) {
  const id = await ensureSpreadsheet();
  return api(`${SHEETS}/${id}/values:batchUpdate`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      valueInputOption: 'USER_ENTERED',
      data: targets.map((t) => ({
        range: `'${TABS.categories.title}'!C${categories.findIndex((c) => c.name === t.name) + 2}`, values: [[Number(t.target)]],
      })),
    }),
  });
}

export const addCategory = (name, priority = 1, target = 0) => append('categories', [[name, priority, Number(target)]]);
