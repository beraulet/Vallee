// Le livre de la semaine : s'ouvre par-dessus la vallée et se referme (Échap, ✕ ou clic à côté).
import { get, update, todayKey } from './store.js?v=202612260843';
import { weekStory, weekTitle, hasWeek, latestWeek, addDays, fromKey } from './weekly.js?v=202612260843';
import { seasonOf } from './valley.js?v=202612260843';
import { syncHistory } from './health.js?v=202612260843';
import { loadBudget } from './budget-sheet.js?v=202612260843';
import { isConnected } from './google.js?v=202612260843';
import { jarHtml } from './jar.js?v=202612260843';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const WEEKS_BACK = 12;

// Semaine à lire, posée sur l'accueil tant que le livre n'a pas été ouvert
export function unreadWeek() {
  const monday = latestWeek();
  const key = todayKey(monday);
  return !get().weeksRead?.[key] && hasWeek(get(), monday) ? key : null;
}

export const bookLabel = (key) => weekTitle(fromKey(key));

export function pastWeeks() {
  const last = latestWeek();
  return Array.from({ length: WEEKS_BACK }, (_, i) => addDays(last, -7 * i)).filter((d) => hasWeek(get(), d)).map((d) => todayKey(d));
}

// Montre et budget, sans faire attendre plus de 5 s si le réseau traîne
async function gather() {
  const wait = new Promise((r) => { setTimeout(r, 5000); });
  let expenses = null;
  await Promise.race([wait, Promise.allSettled([
    syncHistory(),
    isConnected() ? loadBudget().then((b) => { expenses = b.expenses; }) : null,
  ])]);
  return expenses;
}

const icon = (name) => (name === 'bocal' ? jarHtml(0.6) : `<img src="assets/vignettes/${name}.webp" alt="">`);

function pages(key, expenses) {
  const monday = fromKey(key);
  const s = weekStory(get(), monday, { expenses });
  const weeks = pastWeeks();
  const older = weeks.find((k) => k < key);
  const newer = weeks.filter((k) => k > key).pop();
  return `
    <div class="book-page">
      <img class="book-plate" src="assets/saisons/${seasonOf(addDays(monday, 6))}.webp" alt="">
      <h2 class="book-title" id="book-title">${s.title}</h2>
      ${s.story.map((p) => `<p>${esc(p)}</p>`).join('')}
    </div>
    <div class="book-page">
      <h3 class="book-sub">Ce que la vallée a remarqué</h3>
      ${s.findings.map((f) => `<div class="book-find"><span>${icon(f.icon)}</span><p>${esc(f.lead)} <strong>${esc(f.strong)}</strong>${esc(f.tail)}</p></div>`).join('')
        || '<p class="tile-meta">Pas encore assez de jours notés pour faire un lien. Ça viendra.</p>'}
      <p class="book-next"><strong>Pour la semaine suivante :</strong> ${esc(s.next)}</p>
      <div class="book-nav">
        ${older ? `<button class="link-btn" data-week="${older}">Semaine d'avant</button>` : '<span></span>'}
        ${newer ? `<button class="link-btn" data-week="${newer}">Semaine d'après</button>` : ''}
      </div>
    </div>`;
}

export async function openBook(key, { onClose } = {}) {
  if (document.querySelector('.book')) return;
  const dlg = document.createElement('dialog');
  dlg.className = 'book';
  dlg.setAttribute('aria-labelledby', 'book-title');
  dlg.innerHTML = `<button class="book-close" type="button" aria-label="Refermer le livre">✕</button>
    <div class="book-spread"><p class="book-wait" id="book-title">La plume écrit ta semaine…</p></div>`;
  document.body.append(dlg);
  const spread = dlg.querySelector('.book-spread');
  let expenses = null;
  const show = (k) => {
    spread.innerHTML = pages(k, expenses);
    dlg.scrollTop = 0;
    if (!get().weeksRead?.[k]) update((s) => { s.weeksRead = { ...s.weeksRead, [k]: true }; });
  };
  dlg.addEventListener('click', (e) => {
    const b = e.target.closest('[data-week]');
    if (b) { show(b.dataset.week); dlg.querySelector('.book-close').focus(); }
    else if (e.target === dlg || e.target.closest('.book-close')) dlg.close();
  });
  dlg.addEventListener('close', () => { dlg.remove(); onClose?.(); });
  dlg.showModal();
  expenses = await gather();
  if (dlg.open) show(key);
}
