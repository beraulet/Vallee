// Chaudron du repas (illustration) : plein et fumant si un repas est prévu aujourd'hui, vide sinon.
export function potHtml(full) {
  return `
  <div class="pot">
    <img src="assets/vignettes/chaudron-${full ? 'plein' : 'vide'}.webp" alt="">
    ${full ? '<span class="steam"></span><span class="steam"></span><span class="steam"></span>' : ''}
  </div>`;
}
