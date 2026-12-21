// L'ambiance du dashboard suit la nuit passée.
// clair = bonne nuit, doux = nuit moyenne, brume = nuit courte (réconfortant, allégé).
import { day } from './store.js';

const LABELS = {
  clair: 'Ciel clair',
  doux: 'Lumière douce',
  brume: 'Brume tranquille',
};

export function ambianceFor({ sleepMin, sleepScore } = {}) {
  if (sleepMin == null && sleepScore == null) return 'clair';
  const h = (sleepMin ?? 450) / 60;
  const s = sleepScore ?? 75;
  if (h < 6 || s < 60) return 'brume';
  if (h >= 7 && s >= 80) return 'clair';
  return 'doux';
}

export function applyAmbiance() {
  const forced = new URLSearchParams(location.search).get('ambiance');
  const a = LABELS[forced] ? forced : ambianceFor(day());
  document.documentElement.dataset.ambiance = a;
  const pill = document.getElementById('ambiance-pill');
  if (pill) pill.textContent = LABELS[a];
  return a;
}
