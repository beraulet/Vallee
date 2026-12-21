// L'ambiance du dashboard suit la nuit passée.
// clair = bonne nuit, doux = nuit moyenne, brume = nuit courte (réconfortant, allégé).
import { day } from './store.js?v=202612211659';

const LABELS = {
  clair: 'Ciel clair',
  doux: 'Lumière douce',
  brume: 'Brume tranquille',
};

export function ambianceFor({ sleepMin, sleepScore } = {}) {
  if (sleepMin == null && sleepScore == null) return 'clair';
  if (sleepMin == null) return sleepScore >= 80 ? 'clair' : sleepScore < 60 ? 'brume' : 'doux';
  const h = sleepMin / 60;
  if (sleepScore == null) return h >= 7 ? 'clair' : h < 6 ? 'brume' : 'doux';
  if (h < 6 || sleepScore < 60) return 'brume';
  if (h >= 7 && sleepScore >= 80) return 'clair';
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
