import { renderHome, paintValley } from './views/home.js';
import { renderBudget } from './views/budget.js';
import { renderCuisine } from './views/cuisine.js';
import { applyAmbiance } from './ambiance.js';
import { connect, isConfigured, isConnected } from './google.js';

const ROUTES = { accueil: renderHome, budget: renderBudget, cuisine: renderCuisine };

function header() {
  const now = new Date();
  document.getElementById('today-label').textContent =
    now.toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' });
  const h = now.getHours();
  document.getElementById('greeting').textContent =
    h < 5 ? 'Bonne nuit' : h < 12 ? 'Bonjour' : h < 18 ? 'Bel après-midi' : 'Bonsoir';
}

function route() {
  const name = location.hash.replace('#/', '') || 'accueil';
  const render = ROUTES[name] || renderHome;
  const view = document.getElementById('view');
  view.classList.remove('view-enter'); void view.offsetWidth; view.classList.add('view-enter');
  render(view);
  document.querySelectorAll('.tabbar a').forEach((a) => {
    if (a.dataset.tab === name) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
  });
}

function authButton() {
  const btn = document.getElementById('auth-btn');
  const paint = () => {
    btn.innerHTML = isConnected() ? 'Connecté' : 'Connexion<span class="long"> Google</span>';
    btn.classList.toggle('is-connected', isConnected());
  };
  btn.addEventListener('click', async () => {
    if (!isConfigured()) { btn.textContent = 'Google pas encore configuré'; setTimeout(paint, 2500); return; }
    try { await connect(); } catch (e) { console.warn(e); }
    paint();
  });
  paint();
}

header();
applyAmbiance();
paintValley();
authButton();
window.addEventListener('hashchange', route);
route();

if ('serviceWorker' in navigator && location.protocol === 'https:') {
  navigator.serviceWorker.register('sw.js');
}
