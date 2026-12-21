// Scène peinte (images fournies) + animations douces. Tant que les images ne sont pas là,
// l'app garde la vallée dessinée en code (valley.js).

// Passe à true chaque image ajoutée dans assets/
export const ASSETS = {
  paysage: false,        // assets/scene/paysage.png
  paysageMobile: false,  // assets/scene/paysage-mobile.png
  nuages: false,         // assets/scene/nuages.png
  vignettes: { sommeil: false, habitudes: false, pas: false, agenda: false, taches: false, budget: false, cuisine: false },
};

// Repères dans l'image (en % de la largeur / hauteur), à ajuster une fois les images reçues
export const SPOTS = {
  desktop: { chimney: [22, 14], lanterns: [[26, 30], [29, 30]], river: [[55, 38, 45, 10]] },
  mobile:  { chimney: [30, 10], lanterns: [[36, 22]], river: [[40, 28, 60, 8]] },
};

export const hasPainted = () => ASSETS.paysage;

export function renderPainted({ moment, aspect }) {
  const mobile = aspect < 0.9 && ASSETS.paysageMobile;
  const src = mobile ? 'assets/scene/paysage-mobile.png' : 'assets/scene/paysage.png';
  const spots = SPOTS[mobile ? 'mobile' : 'desktop'];
  const night = moment === 'nuit' || moment === 'soir';

  const smoke = Array.from({ length: 5 }, (_, i) =>
    `<span class="smoke" style="left:${spots.chimney[0]}%; top:${spots.chimney[1]}%; animation-delay:${i * 1.6}s"></span>`).join('');
  const lanterns = spots.lanterns.map(([x, y]) => `<span class="lantern-glow" style="left:${x}%; top:${y}%"></span>`).join('');
  const fireflies = night
    ? Array.from({ length: 16 }, (_, i) => `<span class="firefly" style="left:${8 + ((i * 37) % 84)}%; top:${30 + ((i * 23) % 40)}%; animation-delay:${(i * 0.7) % 6}s; animation-duration:${6 + (i % 5)}s"></span>`).join('')
    : '';
  const shimmer = spots.river.map(([x, y, w, h]) => `<span class="water-shimmer" style="left:${x}%; top:${y}%; width:${w}%; height:${h}%"></span>`).join('');

  return `
    <div class="painted" data-moment="${moment}">
      <div class="painted-frame" style="--img: url('${src}'); aspect-ratio: ${mobile ? '2 / 3' : '3 / 2'}">
        <img class="painted-img" src="${src}" alt="" decoding="async">
        ${shimmer}
        ${smoke}
        ${lanterns}
        ${fireflies}
      </div>
      ${ASSETS.nuages ? '<div class="clouds"></div>' : ''}
      <div class="painted-light"></div>
    </div>`;
}

// Vignette d'une tuile (style inline), ou rien si l'image n'existe pas encore
export const vignette = (name) => (ASSETS.vignettes[name] ? `data-vignette="${name}"` : '');

// Les URL des vignettes sont posées en JS pour être relatives à la page (et non à la feuille CSS)
export function applyVignettes(root) {
  root.querySelectorAll('[data-vignette]').forEach((el) => {
    el.style.setProperty('--vignette', `url("assets/vignettes/${el.dataset.vignette}.png")`);
  });
}
