// Bocal du budget : il est d'autant plus rempli de pièces que le reste à vivre tient.
// ratio = reste à vivre / revenus du mois (0 à 1).

export function jarSvg(ratio, { label = '' } = {}) {
  const r = Math.max(0, Math.min(1, Number(ratio) || 0));
  const rows = Math.round(r * 9); // 9 rangées de pièces max
  const coins = [];
  for (let i = 0; i < rows; i++) {
    const y = 78 - i * 6.2;
    const n = i % 2 ? 3 : 4;
    for (let j = 0; j < n; j++) {
      const x = (i % 2 ? 22 : 17) + j * 10.5 + ((i * 7 + j * 3) % 3) - 1;
      const tone = (i + j) % 3;
      coins.push(`<ellipse cx="${x}" cy="${y}" rx="5.2" ry="2.6" class="coin coin-${tone}" style="animation-delay:${(i * 0.06).toFixed(2)}s"/>`);
    }
  }
  return `
  <svg class="jar" viewBox="0 0 64 92" role="img" aria-label="${label}">
    <defs><clipPath id="jar-in"><path d="M14 22h36v4c4 3 6 7 6 12v40a8 8 0 0 1-8 8H16a8 8 0 0 1-8-8V38c0-5 2-9 6-12Z"/></clipPath></defs>
    <path d="M14 22h36v4c4 3 6 7 6 12v40a8 8 0 0 1-8 8H16a8 8 0 0 1-8-8V38c0-5 2-9 6-12Z" class="jar-glass"/>
    <g clip-path="url(#jar-in)">${coins.join('')}</g>
    <rect x="12" y="13" width="40" height="10" rx="3" class="jar-lid"/>
    <path d="M14 36v34" class="jar-shine"/>
  </svg>`;
}
