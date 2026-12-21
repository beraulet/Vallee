import { renderValley, seasonOf } from '../valley.js';
import { get, day, updateDay } from '../store.js';
import { applyAmbiance } from '../ambiance.js';

const SEASON_LABEL = { hiver: 'Hiver', printemps: 'Printemps', ete: 'Été', automne: 'Automne' };

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmtSleep = (m) => (m == null ? '–' : `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')}`);

function growth() {
  const { habits } = get();
  const d = day();
  if (!habits.length) return 0;
  return habits.filter((h) => d.habits?.[h.id]).length / habits.length;
}

let resizeBound = false;
export function paintValley() {
  if (!resizeBound) { resizeBound = true; addEventListener('resize', () => paintValley()); }
  const bg = document.getElementById('valley-bg');
  if (bg) bg.innerHTML = renderValley({ growth: growth(), season: seasonOf(), aspect: innerWidth / innerHeight });
}

export function renderHome(root) {
  const { habits } = get();
  const d = day();
  const season = seasonOf();
  const done = habits.filter((h) => d.habits?.[h.id]).length;

  paintValley();
  root.innerHTML = `
  <div class="hero">
    <span class="chip">${SEASON_LABEL[season]} dans la vallée</span>
    <span class="chip">${done}/${habits.length} habitude${habits.length > 1 ? 's' : ''}</span>
  </div>
  <section class="bento">
    <article class="tile" data-tint="mist" style="--w:4; --h:2; --w-md:3">
      <div class="tile-head"><h2 class="tile-title">Sommeil</h2><span class="tile-meta">cette nuit</span></div>
      <p class="tile-big">${fmtSleep(d.sleepMin)}</p>
      <p class="tile-sub">Score ${d.sleepScore ?? '–'}</p>
      <form class="sleep-form" style="display:flex; gap:6px; margin-top:auto">
        <input name="h" type="number" min="0" max="14" step="0.25" placeholder="heures" aria-label="Heures de sommeil" value="${d.sleepMin != null ? (d.sleepMin / 60).toFixed(2).replace(/\.?0+$/, '') : ''}" class="field">
        <input name="s" type="number" min="0" max="100" placeholder="score" aria-label="Score de sommeil" value="${d.sleepScore ?? ''}" class="field">
        <button class="btn-soft" type="submit">OK</button>
      </form>
    </article>

    <article class="tile" data-tint="honey" style="--w:5; --h:2; --w-md:3">
      <div class="tile-head"><h2 class="tile-title">Habitudes</h2><span class="tile-meta">aujourd'hui</span></div>
      <div class="list habits">
        ${habits.map((h) => `
          <button class="habit" type="button" data-habit="${esc(h.id)}" aria-pressed="${Boolean(d.habits?.[h.id])}">
            <span class="check" aria-hidden="true"></span><span>${esc(h.label)}</span>
          </button>`).join('')}
      </div>
    </article>

    <article class="tile" data-tint="sage" style="--w:3; --h:2" data-half>
      <div class="tile-head"><h2 class="tile-title">Pas</h2></div>
      <p class="tile-big">${d.steps != null ? d.steps.toLocaleString('fr-FR') : '–'}</p>
      <p class="tile-empty">Synchronisé avec ta montre à l'étape 2</p>
    </article>

    <article class="tile" data-tint="jade" style="--w:6; --h:2; --w-md:6">
      <div class="tile-head"><h2 class="tile-title">Agenda</h2><span class="tile-meta">Google Agenda</span></div>
      <p class="tile-empty">Tes événements du jour apparaîtront ici.</p>
    </article>

    <article class="tile" data-tint="blossom" style="--w:6; --h:2; --w-md:6">
      <div class="tile-head"><h2 class="tile-title">Tâches</h2><span class="tile-meta">Google Tasks</span></div>
      <p class="tile-empty">Tes tâches apparaîtront ici.</p>
    </article>

    <article class="tile" data-tint="persimmon" data-secondary style="--w:6; --h:2; --w-md:3">
      <div class="tile-head"><h2 class="tile-title">Budget du mois</h2><a class="tile-meta" href="#/budget">ouvrir</a></div>
      <p class="tile-empty">Reste à vivre, dépenses et écarts (étape 3).</p>
    </article>

    <article class="tile" data-tint="plum" data-secondary style="--w:6; --h:2; --w-md:3">
      <div class="tile-head"><h2 class="tile-title">Au menu</h2><a class="tile-meta" href="#/cuisine">ouvrir</a></div>
      <p class="tile-empty">Le plat prévu ce soir (étape 4).</p>
    </article>
  </section>`;

  root.querySelectorAll('[data-habit]').forEach((btn) => btn.addEventListener('click', () => {
    const id = btn.dataset.habit;
    updateDay((dd) => { dd.habits ||= {}; dd.habits[id] = !dd.habits[id]; });
    renderHome(root);
  }));

  root.querySelector('.sleep-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const f = new FormData(e.target);
    const h = parseFloat(f.get('h')), s = parseInt(f.get('s'), 10);
    updateDay((dd) => {
      dd.sleepMin = Number.isFinite(h) ? Math.round(h * 60) : undefined;
      dd.sleepScore = Number.isFinite(s) ? s : undefined;
    });
    applyAmbiance();
    renderHome(root);
  });
}
