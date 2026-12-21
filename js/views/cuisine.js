import { vignette, applyVignettes } from '../scene.js?v=202612212046';

const DAYS = ['Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam', 'Dim'];

export function renderCuisine(root) {
  root.innerHTML = `
  <section class="bento">
    <article class="tile" data-tint="plum" style="--w:12; --h:2">
      <div class="tile-head"><h2 class="tile-title">Semaine</h2></div>
      <div style="display:grid; grid-template-columns:repeat(7,minmax(0,1fr)); gap:clamp(4px,1vw,8px)">
        ${DAYS.map((d) => `<div style="padding:10px 2px; border-radius:14px; background:var(--surface-solid); border:1px solid var(--surface-line); text-align:center"><p class="tile-meta">${d}</p><p class="tile-sub">–</p></div>`).join('')}
      </div>
    </article>
    <article class="tile" data-tint="honey" style="--w:8; --h:3; --w-md:6">
      <div class="tile-head"><h2 class="tile-title">Recettes</h2></div>
      <p class="tile-empty">Envoie une note, un lien ou une capture à Claude pour ajouter une recette.</p>
    </article>
    <article class="tile" data-tint="persimmon" ${vignette('cuisine')} style="--w:4; --h:3; --w-md:6">
      <div class="tile-head"><h2 class="tile-title">En cuisine</h2></div>
      <p class="tile-empty">Chronos et quantités en grand (étape 4).</p>
    </article>
  </section>`;
  applyVignettes(root);
}
