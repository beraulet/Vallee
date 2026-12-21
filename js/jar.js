// Bocal du budget (illustration) : le tas de pièces monte ou descend avec le reste à vivre.
// ratio = reste à vivre / revenus du mois (0 à 1).
export function jarHtml(ratio, { label = '' } = {}) {
  const r = Math.max(0, Math.min(1, Number(ratio) || 0));
  return `
  <div class="jar" ${label ? `role="img" aria-label="${label}"` : 'aria-hidden="true"'}>
    <img class="jar-glass" src="assets/vignettes/bocal-vide.webp" alt="">
    <div class="jar-inside"><img class="jar-coins" src="assets/vignettes/bocal-pieces.webp" alt="" style="--empty:${((1 - r) * 100).toFixed(1)}%"></div>
  </div>`;
}
