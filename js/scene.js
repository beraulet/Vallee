// Scène peinte (images dans assets/) + animations douces calées sur l'illustration.
// Si une image manque, passer son drapeau à false : la vallée dessinée en code (valley.js) reprend la main.
export const ASSETS = {
  paysage: true,
  paysageMobile: true,
  nuages: true,
  vignettes: { sommeil: true, habitudes: true, pas: true, agenda: true, taches: true, 'chaudron-plein': true, 'chaudron-vide': true },
};

// Repères dans l'image, en % de sa largeur / hauteur. Fenêtres : [x, y, largeur, hauteur] depuis le centre.
const SPOTS = {
  desktop: {
    chimney: [24.4, 18],
    lanterns: [[22.4, 38.6], [26, 38.2]],
    windows: [[20.35, 39.4, 1.2, 4], [27.2, 38.3, 0.85, 3.1], [13.4, 29.8, 1, 2.5]],
  },
  mobile: {
    chimney: [26, 28.3],
    lanterns: [[23.6, 37.3], [27.8, 37.1]],
    windows: [[21.2, 37.8, 1.2, 1.5], [29.1, 37.2, 0.8, 1.35], [13.7, 33.5, 1, 1.2]],
  },
};

// Nuages : image, hauteur (% du ciel), largeur (% de l'image), durée d'une traversée, avance de départ (s)
const CLOUDS = [
  [4, 8, 17, 300, 100], [1, 38, 9, 380, 60], [5, 22, 14, 330, 255], [2, 4, 10, 420, 200], [3, 46, 12, 350, 320],
];
const FIREFLIES = 18;

export const hasPainted = () => ASSETS.paysage;
export const isMobileScene = (aspect) => aspect < 0.9 && ASSETS.paysageMobile;

export function renderPainted({ moment, aspect }) {
  const mobile = isMobileScene(aspect);
  const base = `assets/scene/${mobile ? 'paysage-mobile' : 'paysage'}`;
  const spots = SPOTS[mobile ? 'mobile' : 'desktop'];
  const evening = moment === 'nuit' || moment === 'soir';
  const at = (x, y) => `left:${x}%; top:${y}%`;
  const mask = (name) => `-webkit-mask-image:url('${base}-${name}.webp'); mask-image:url('${base}-${name}.webp')`;

  const clouds = !ASSETS.nuages ? '' : CLOUDS.map(([n, y, w, dur, lead]) =>
    `<span class="cloud" style="top:${y}%; animation-duration:${dur}s; animation-delay:-${lead}s"><img src="assets/scene/nuage-${n}.webp" alt="" style="width:${mobile ? w * 2 : w}%"></span>`).join('');
  const smoke = Array.from({ length: 5 }, (_, i) =>
    `<span class="smoke" style="${at(...spots.chimney)}; animation-delay:${i * 1.6}s"></span>`).join('');
  const lights = !evening ? '' : [
    ...spots.windows.map(([x, y, w, h]) => `<span class="window-glow" style="${at(x, y)}; width:${w}%; height:${h}%"></span>`),
    ...spots.lanterns.map(([x, y], i) => `<span class="lantern-glow" style="${at(x, y)}; animation-delay:-${i * 1.3}s"></span>`),
  ].join('');
  const fireflies = !evening ? '' : Array.from({ length: FIREFLIES }, (_, i) =>
    `<span class="firefly" style="${at(8 + ((i * 37) % 84), 36 + ((i * 23) % (mobile ? 22 : 30)))}; animation-delay:${(i * 0.7) % 6}s; animation-duration:${6 + (i % 5)}s"></span>`).join('');

  return `
    <div class="painted ${mobile ? 'painted--mobile' : ''}" data-moment="${moment}">
      <div class="painted-frame">
        <img class="painted-img" src="${base}.webp" alt="" decoding="async">
        <div class="river" style="${mask('riviere')}"><span></span></div>
        <div class="sky" style="${mask('ciel')}"><div class="sky-band">${clouds}</div></div>
        <div class="painted-light"></div>
        ${smoke}
        ${lights}
        ${fireflies}
      </div>
    </div>`;
}

// Le soir, plus il y a d'habitudes faites, plus les lucioles sortent (0 à 1).
export function lightFireflies(root, growth) {
  const n = 4 + Math.round((FIREFLIES - 4) * growth);
  root.querySelectorAll('.firefly').forEach((el, i) => { el.hidden = i >= n; });
}

// Vignette d'une tuile (attribut), ou rien si l'image n'existe pas
export const vignette = (name) => (ASSETS.vignettes[name] ? `data-vignette="${name}"` : '');

// URL absolue : dans une variable CSS, un chemin relatif serait cherché à côté de la feuille de style
export function applyVignettes(root) {
  root.querySelectorAll('[data-vignette]').forEach((el) => {
    el.style.setProperty('--vignette', `url("${new URL(`assets/vignettes/${el.dataset.vignette}.webp`, document.baseURI)}")`);
  });
}
