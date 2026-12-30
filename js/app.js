import { renderHome, refreshHome } from './views/home.js?v=202612301151';
import { renderJournee, refreshDay } from './views/journee.js?v=202612301151';
import { renderBudget } from './views/budget.js?v=202612301151';
import { renderAlmanach } from './views/almanach.js?v=202612301151';
import { renderCuisine } from './views/cuisine.js?v=202612301151';
import { connect, isConfigured, isConnected, wasConnected, onAuthChange } from './google.js?v=202612301151';
import { pull, startAutoSave, onSyncStatus } from './drive.js?v=202612301151';
import { subscribe } from './store.js?v=202612301151';

const ROUTES = { accueil: renderHome, journee: renderJournee, almanach: renderAlmanach, budget: renderBudget, cuisine: renderCuisine };
const currentRoute = () => location.hash.replace('#/', '') || 'accueil';

function header() {
  const now = new Date();
  document.getElementById('today-label').textContent =
    now.toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' });
  const h = now.getHours();
  document.getElementById('greeting').textContent =
    h < 5 ? 'Bonne nuit' : h < 12 ? 'Bonjour' : h < 18 ? 'Bel après-midi' : 'Bonsoir';
}

function route() {
  const name = currentRoute();
  const render = ROUTES[name] || renderHome;
  const view = document.getElementById('view');
  view.classList.remove('view-enter'); void view.offsetWidth; view.classList.add('view-enter');
  render(view);
  document.querySelectorAll('.tabbar a').forEach((a) => {
    if (a.dataset.tab === name) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
  });
}

const SYNC_LABEL = { syncing: 'Synchro…', saving: 'Enregistrement…', saved: 'Synchronisé', error: 'Synchro en pause', idle: '' };

function authButton() {
  const btn = document.getElementById('auth-btn');
  let sync = 'idle';
  const paint = () => {
    if (isConnected()) btn.innerHTML = `<span class="sync-dot ${sync}"></span>${SYNC_LABEL[sync] || 'Connecté'}`;
    else btn.innerHTML = wasConnected() ? 'Reconnecter<span class="long"> Google</span>' : 'Connexion<span class="long"> Google</span>';
    btn.classList.toggle('is-connected', isConnected());
  };
  btn.addEventListener('click', async () => {
    if (!isConfigured()) return;
    if (isConnected()) { pull(); refreshHome(); refreshDay(); return; }
    try { await connect(); } catch (e) {
      console.warn(e);
      const why = e?.type || e?.error || e?.message || String(e);
      btn.textContent = `Échec : ${why}`;
      setTimeout(paint, 8000);
    }
  });
  onAuthChange(async (ok) => {
    paint();
    if (ok) { await pull(); refreshHome(); refreshDay(); }
  });
  onSyncStatus((s) => { sync = s; paint(); });
  paint();
}

header();
authButton();
startAutoSave();

// Données remplacées par une version plus récente du Drive : on redessine
subscribe((_, { replaced } = {}) => { if (replaced) route(); });

window.addEventListener('hashchange', () => { route(); scrollTo(0, 0); });
route();
if (isConnected()) pull();

if ('serviceWorker' in navigator && location.protocol === 'https:') {
  navigator.serviceWorker.register('sw.js');
}
