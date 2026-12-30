// Données de l'app : cache local (hors-ligne) + synchronisation dans ton Google Drive.
const KEY = 'vallee:v1';

const defaults = () => ({
  days: {},            // 'YYYY-MM-DD' -> { sleepMin, sleepScore, steps, habits: { id: true } }
  habits: [
    { id: 'eau-matin', label: "Boire de l'eau au réveil" },
  ],
  meals: {},           // 'YYYY-MM-DD' -> plat prévu
  plans: {},           // 'YYYY-MM-DD' -> créneaux de l'onglet Journée (blocs à heure fixe et flottants)
  updatedAt: 0,
});

let state = load();
const listeners = new Set();

function load() {
  try { return { ...defaults(), ...JSON.parse(localStorage.getItem(KEY) || '{}') }; }
  catch { return defaults(); }
}

function persist() { localStorage.setItem(KEY, JSON.stringify(state)); }

export const todayKey = (d = new Date()) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

export function get() { return state; }

export function day(key = todayKey()) {
  return state.days[key] || { habits: {} };
}

// silent : vient d'une source externe (montre), ne compte pas comme une modif à pousser en priorité
export function update(mutator, { silent = false } = {}) {
  mutator(state);
  if (!silent) state.updatedAt = Date.now();
  persist();
  listeners.forEach((fn) => fn(state, { silent }));
}

export function updateDay(mutator, key = todayKey(), opts) {
  update((s) => {
    s.days[key] ||= { habits: {} };
    s.days[key].habits ||= {};
    mutator(s.days[key]);
  }, opts);
}

// Remplace tout l'état (données plus récentes venues du Drive)
export function replace(next) {
  state = { ...defaults(), ...next };
  persist();
  listeners.forEach((fn) => fn(state, { silent: true, replaced: true }));
}

export function subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); }
