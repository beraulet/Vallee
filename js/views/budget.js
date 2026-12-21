export function renderBudget(root) {
  root.innerHTML = `
  <section class="bento">
    <article class="tile" data-tint="persimmon" style="--w:4; --h:2" data-half>
      <div class="tile-head"><h2 class="tile-title">Reste à vivre</h2><span class="tile-meta">ce mois</span></div>
      <p class="tile-big">–</p>
    </article>
    <article class="tile" data-tint="sage" style="--w:4; --h:2" data-half>
      <div class="tile-head"><h2 class="tile-title">Dépensé</h2></div>
      <p class="tile-big">–</p>
    </article>
    <article class="tile" data-tint="honey" style="--w:4; --h:2; --w-md:6">
      <div class="tile-head"><h2 class="tile-title">Revenus</h2></div>
      <p class="tile-sub">Salaire fixe et aides saisies à la main</p>
    </article>
    <article class="tile" data-tint="jade" style="--w:7; --h:4; --w-md:6">
      <div class="tile-head"><h2 class="tile-title">Budget par catégorie</h2></div>
      <p class="tile-empty">Budget, réel et écart pour chacune de tes catégories.</p>
    </article>
    <article class="tile" data-tint="blossom" style="--w:5; --h:4; --w-md:6">
      <div class="tile-head"><h2 class="tile-title">Journal des dépenses</h2></div>
      <p class="tile-empty">Ajout rapide d'une dépense, et dépenses récurrentes à confirmer.</p>
    </article>
  </section>`;
}
