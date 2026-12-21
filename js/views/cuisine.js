import { vignette, applyVignettes } from '../scene.js?v=202612212111';
import { get, update, todayKey } from '../store.js?v=202612212111';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// Les 7 jours de la semaine en cours, à partir du lundi
function weekDays() {
  const now = new Date();
  const monday = now.getDate() - ((now.getDay() + 6) % 7);
  return Array.from({ length: 7 }, (_, i) => new Date(now.getFullYear(), now.getMonth(), monday + i));
}

const potName = () => (get().meals[todayKey()] ? 'chaudron-plein' : 'chaudron-vide');

export function renderCuisine(root) {
  const { meals } = get();
  const today = todayKey();
  root.innerHTML = `
  <section class="bento">
    <article class="tile" data-tint="plum" style="--w:12; --h:2">
      <div class="tile-head"><h2 class="tile-title">Semaine</h2><span class="tile-meta">note un plat, le chaudron se remplit</span></div>
      <div class="week">
        ${weekDays().map((d) => {
          const key = todayKey(d);
          return `<label class="meal-day ${key === today ? 'is-today' : ''}">
            <span class="tile-meta">${d.toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric' })}</span>
            <textarea rows="2" maxlength="80" placeholder="Repas…" data-meal="${key}">${esc(meals[key])}</textarea>
          </label>`;
        }).join('')}
      </div>
    </article>
    <article class="tile" data-tint="honey" style="--w:8; --h:3; --w-md:6">
      <div class="tile-head"><h2 class="tile-title">Recettes</h2></div>
      <p class="tile-empty">Envoie une note, un lien ou une capture à Claude pour ajouter une recette.</p>
    </article>
    <article class="tile" data-tint="persimmon" ${vignette(potName())} style="--w:4; --h:3; --w-md:6">
      <div class="tile-head"><h2 class="tile-title">En cuisine</h2></div>
      <p class="tile-empty">Chronos et quantités en grand (étape 4).</p>
    </article>
  </section>`;
  applyVignettes(root);

  root.querySelector('.week').addEventListener('change', (e) => {
    const key = e.target.dataset.meal;
    const text = e.target.value.trim();
    update((s) => { if (text) s.meals[key] = text; else delete s.meals[key]; });
    root.querySelector('[data-vignette]').dataset.vignette = potName();
    applyVignettes(root);
  });
}
