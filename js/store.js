// Stockage local (cache hors-ligne). La synchronisation Drive se branchera dessus.
const KEY = 'vallee:v1';

const defaults = () => ({
  days: {},            // 'YYYY-MM-DD' -> { sleepMin, sleepScore, steps, habits: { id: true } }
  habits: [
    { id: 'eau-matin', label: "Boire de l'eau au réveil", kind: 'check' },
  ],
  updatedAt: 0,
});

let state = load();
const listeners = new Set();

function load() {
  try { return { ...defaults(), ...JSON.parse(localStorage.getItem(KEY) || '{}') }; }
  catch { return defaults(); }
}

export const todayKey = (d = new Date()) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

export function get() { return state; }

export function day(key = todayKey()) {
  return state.days[key] || { habits: {} };
}

export function update(mutator) {
  mutator(state);
  state.updatedAt = Date.now();
  localStorage.setItem(KEY, JSON.stringify(state));
  listeners.forEach((fn) => fn(state));
}

export function updateDay(mutator, key = todayKey()) {
  update((s) => {
    s.days[key] ||= { habits: {} };
    mutator(s.days[key]);
  });
}

export function subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); }
