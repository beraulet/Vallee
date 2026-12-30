// Reprise d'un ancien fichier budget (.xlsx) : un onglet journal (Date, Libellé, Catégorie, Montant)
// et, s'il existe, un onglet de config (Catégorie, Objectif). Rien n'est écrit ici : on prépare un aperçu.
import { readXlsx } from './xlsx.js?v=202612301019';
import { serialToKey, monthOf } from './budget-sheet.js?v=202612301019';

export const IMPORT_PREFIX = 'import:';
const NO_LABEL = 'Sans libellé';
const FALLBACK = 'Autres';

const clean = (v) => String(v ?? '').replace(/\s+/g, ' ').trim();
const norm = (v) => clean(v).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');

// Trouve la ligne d'en-tête et la position des colonnes voulues (préfixes sans accents)
function findTable(sheets, wanted) {
  for (const s of sheets) {
    for (let i = 0; i < Math.min(10, s.rows.length); i++) {
      const heads = Array.from(s.rows[i], norm);
      const cols = Object.fromEntries(Object.entries(wanted).map(([k, prefix]) => [k, heads.findIndex((h) => h.startsWith(prefix))]));
      if (Object.values(cols).every((c) => c >= 0)) return { rows: s.rows, start: i + 1, cols };
    }
  }
  return null;
}

const mostCommon = (list) => {
  const n = new Map();
  list.forEach((v) => n.set(v, (n.get(v) || 0) + 1));
  return [...n].sort((a, b) => b[1] - a[1])[0]?.[0];
};

export async function prepareImport(file, categories) {
  const sheets = await readXlsx(file);
  const journal = findTable(sheets, { date: 'date', label: 'lib', category: 'cat', amount: 'montant' });
  if (!journal) throw new Error('no-journal');

  const expenses = [];
  let ignored = 0;
  journal.rows.slice(journal.start).forEach((r, i) => {
    const { date, label, category, amount } = journal.cols;
    const hasAmount = typeof r[amount] === 'number' && r[amount] !== 0;
    if (!hasAmount || typeof r[date] !== 'number') {
      if (hasAmount || typeof r[date] === 'number' || clean(r[label])) ignored++;
      return;
    }
    expenses.push({ row: journal.start + i + 1, date: serialToKey(Math.floor(r[date])), label: clean(r[label]), category: clean(r[category]), amount: r[amount] });
  });
  if (!expenses.length) throw new Error('no-journal');

  const known = new Map(categories.map((c) => [norm(c.name), c.name]));
  const year = mostCommon(expenses.map((e) => e.date.slice(0, 4)));
  // Catégorie habituelle de chaque libellé, pour ranger une ligne dont la catégorie n'existe pas
  const usual = new Map();
  expenses.forEach((e) => {
    const cat = known.get(norm(e.category));
    if (cat && e.label) usual.set(norm(e.label), [...(usual.get(norm(e.label)) || []), cat]);
  });

  const fixes = [];
  expenses.forEach((e) => {
    e.origin = `${IMPORT_PREFIX}${e.row}`;
    const notes = [];
    if (e.date.slice(0, 4) !== year) {
      notes.push(`année ${e.date.slice(0, 4)} corrigée en ${year}`);
      e.date = `${year}${e.date.slice(4)}`;
    }
    if (!e.label) { e.label = NO_LABEL; notes.push('libellé vide'); }
    const cat = known.get(norm(e.category));
    if (cat) e.category = cat;
    else {
      const next = mostCommon(usual.get(norm(e.category)) || []) || e.category || FALLBACK;
      if (next !== e.category) notes.push(e.category ? `catégorie « ${e.category} » rangée dans « ${next} »` : `catégorie vide, rangée dans « ${next} »`);
      e.category = next;
    }
    if (notes.length) fixes.push({ ...e, notes });
  });

  const config = findTable(sheets, { name: 'cat', target: 'objectif' });
  const targets = (config ? config.rows.slice(config.start) : [])
    .map((r) => ({ name: known.get(norm(r[config.cols.name])), target: r[config.cols.target] }))
    .filter((t) => t.name && typeof t.target === 'number' && t.target > 0);

  const months = {};
  expenses.forEach((e) => {
    const m = months[monthOf(e.date)] ||= { count: 0, total: 0 };
    m.count++; m.total += e.amount;
  });
  return { expenses, fixes, targets, ignored, months: Object.entries(months).sort(([a], [b]) => a.localeCompare(b)) };
}

// Ce qui reste à écrire : lignes jamais importées, objectifs encore vides dans l'app
export function pendingImport(plan, data) {
  const done = new Set(data.expenses.map((e) => e.origin));
  const empty = new Set(data.categories.filter((c) => !c.target).map((c) => c.name));
  return { expenses: plan.expenses.filter((e) => !done.has(e.origin)), targets: plan.targets.filter((t) => empty.has(t.name)) };
}
