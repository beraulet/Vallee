// Vallée vivante : scène SVG générée en code.
// state = { growth: 0..1 (habitudes), season: 'hiver'|'printemps'|'ete'|'automne', ambiance }

const SEASON_TREES = {
  hiver:     ['#d9c9c0', '#c9b8b0', '#e6dcd2'],
  printemps: ['#ecb6b0', '#f0c7c0', '#e3a6a2'],
  ete:       ['#9fbe8f', '#86ad7c', '#b4cc9e'],
  automne:   ['#e59d63', '#d98c72', '#e9b56f'],
};

export function momentOf(date = new Date()) {
  const h = date.getHours() + date.getMinutes() / 60;
  if (h >= 6 && h < 11) return 'matin';
  if (h >= 11 && h < 17.5) return 'jour';
  if (h >= 17.5 && h < 21.5) return 'soir';
  return 'nuit';
}

// Position de l'astre selon le moment
const SUN = { matin: [500, 140, 150], jour: [640, 135, 170], soir: [1030, 215, 160], nuit: [930, 150, 60] };

export function seasonOf(date = new Date()) {
  const m = date.getMonth();
  if (m <= 1 || m === 11) return 'hiver';
  if (m <= 4) return 'printemps';
  if (m <= 7) return 'ete';
  return 'automne';
}

// Petit générateur pseudo-aléatoire stable (la scène ne « saute » pas à chaque rendu)
function rng(seed) {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
}

function tree(x, y, s, colors, r) {
  const blobs = Array.from({ length: 6 }, (_, i) => {
    const a = (i / 6) * Math.PI * 2 + r() * .5;
    const cx = x + Math.cos(a) * 16 * s, cy = y - 38 * s + Math.sin(a) * 12 * s;
    return `<circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="${(13 + r() * 6) * s}" fill="${colors[i % colors.length]}"/>`;
  }).join('');
  return `<g class="tree">
    <path d="M${x} ${y} q ${-2 * s} ${-18 * s} ${2 * s} ${-34 * s}" stroke="#7a5a48" stroke-width="${3.2 * s}" fill="none" stroke-linecap="round"/>
    <g opacity=".95">${blobs}</g>
    <circle cx="${x}" cy="${y - 40 * s}" r="${12 * s}" fill="${colors[0]}"/>
  </g>`;
}

function plot(x, y, grown, r) {
  // Parcelle isométrique + pousses selon la croissance
  const w = 70, h = 34;
  const soil = `<path d="M${x} ${y} l ${w / 2} ${-h / 2} l ${w / 2} ${h / 2} l ${-w / 2} ${h / 2} Z" fill="#b48a6e" stroke="#9c7660" stroke-width="1"/>`;
  let sprouts = '';
  if (grown > 0) {
    for (let i = 0; i < 6; i++) {
      const u = (i % 3 + .5) / 3, v = (Math.floor(i / 3) + .5) / 2;
      const px = x + (u + v) * w / 2, py = y - (u - v) * h / 2;
      const sz = 3 + grown * 5 + r() * 1.5;
      const col = grown > .75 && i % 2 ? '#e59d63' : '#7f9c73';
      sprouts += `<ellipse cx="${px.toFixed(1)}" cy="${(py - sz / 2).toFixed(1)}" rx="${sz}" ry="${sz * .7}" fill="${col}"/>`;
    }
  }
  return soil + sprouts;
}

export function renderValley({ growth = 0, season = seasonOf(), moment = momentOf(), seed = 7, aspect = 1200 / 900 } = {}) {
  // Cadrage : on garde toute la hauteur (ciel compris) et on centre sur la ferme en portrait.
  // Paysage en haut de l'écran, prairie qui se prolonge derrière les tuiles.
  const H = 900, W = Math.min(1200, Math.max(480, H * aspect));
  const x0 = W >= 1200 ? 0 : Math.max(0, Math.min(1200 - W, 330 - W / 2));
  const r = rng(seed);
  const leaves = SEASON_TREES[season];
  const plots = 8;
  const plotsSvg = Array.from({ length: plots }, (_, i) => {
    const col = i % 4, row = Math.floor(i / 4);
    const x = 300 + col * 62 + row * 36, y = 420 + row * 22 - col * 4;
    const g = Math.max(0, Math.min(1, growth * plots - i));
    return plot(x, y, g, r);
  }).join('');

  const snow = season === 'hiver'
    ? `<g fill="#fff" opacity=".75">${Array.from({ length: 70 }, () => `<circle cx="${(r() * 1200).toFixed(0)}" cy="${(r() * 560 - 260).toFixed(0)}" r="${(1 + r() * 2).toFixed(1)}"/>`).join('')}</g>`
    : '';

  return `
<svg viewBox="${x0.toFixed(0)} 100 ${W.toFixed(0)} ${H}" preserveAspectRatio="xMidYMin slice" role="img" aria-label="La vallée, qui pousse au rythme de tes habitudes"
     style="filter: saturate(var(--scene-saturation)) brightness(var(--scene-brightness)); transition: filter var(--slow) var(--ease);">
  <defs>
    <linearGradient id="v-sky" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="var(--sky-top)"/><stop offset="1" stop-color="var(--sky-bottom)"/>
    </linearGradient>
    <linearGradient id="v-mount-far" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#c9c6c4"/><stop offset="1" stop-color="#e9e3d6" stop-opacity=".2"/>
    </linearGradient>
    <linearGradient id="v-mount-mid" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#e2a87a"/><stop offset=".35" stop-color="#9cc0a4"/><stop offset="1" stop-color="#5f9a8a"/>
    </linearGradient>
    <linearGradient id="v-mount-mid2" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#7fb3a6"/><stop offset="1" stop-color="#4f857a"/>
    </linearGradient>
    <linearGradient id="v-meadow" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#b9cf9b"/><stop offset="1" stop-color="#93b57f"/>
    </linearGradient>
    <linearGradient id="v-river" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0" stop-color="#bfe0e0"/><stop offset="1" stop-color="#86bcc6"/>
    </linearGradient>
    <linearGradient id="v-mist" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#fbf5ec" stop-opacity="0"/><stop offset=".55" stop-color="#fbf5ec" stop-opacity=".9"/><stop offset="1" stop-color="#fbf5ec" stop-opacity="0"/>
    </linearGradient>
    <filter id="v-wash" x="-5%" y="-5%" width="110%" height="110%">
      <feTurbulence type="fractalNoise" baseFrequency=".012 .04" numOctaves="2" seed="3"/>
      <feDisplacementMap in="SourceGraphic" scale="6"/>
    </filter>
    <radialGradient id="v-sun"><stop offset="0" stop-color="var(--sun-color, #fff6d8)"/><stop offset="1" stop-color="var(--sun-color, #fff6d8)" stop-opacity="0"/></radialGradient>
  </defs>

  <rect y="-280" width="1200" height="800" fill="url(#v-sky)"/>
  ${(() => {
    const [sx, sy, sr] = SUN[moment];
    if (moment === 'nuit') {
      const stars = Array.from({ length: 26 }, () => `<circle cx="${(r() * 1200).toFixed(0)}" cy="${(105 + r() * 150).toFixed(0)}" r="${(0.8 + r() * 1.4).toFixed(1)}" fill="#fffdf6" opacity="${(0.5 + r() * 0.5).toFixed(2)}"/>`).join('');
      return `<g>${stars}</g>
        <circle cx="${sx}" cy="${sy}" r="${sr * 2.4}" fill="url(#v-sun)" opacity=".7"/>
        <circle cx="${sx}" cy="${sy}" r="22" fill="#fbf7ee"/><circle cx="${sx + 9}" cy="${sy - 5}" r="19" fill="var(--sky-top)"/>`;
    }
    return `<circle cx="${sx}" cy="${sy}" r="${sr}" fill="url(#v-sun)" style="opacity: var(--sun-opacity); transition: opacity var(--slow);"/>
      <circle cx="${sx}" cy="${sy}" r="20" fill="var(--sun-color)" style="opacity: calc(var(--sun-opacity) * .9)"/>`;
  })()}

  <!-- Montagnes lointaines, lavis -->
  <g filter="url(#v-wash)" opacity=".7">
    <path d="M0 260 Q 80 120 160 200 Q 230 90 320 210 Q 380 170 440 240 L 440 330 L 0 330 Z" fill="url(#v-mount-far)"/>
    <path d="M760 250 Q 860 140 940 230 Q 1010 160 1080 220 Q 1140 180 1200 230 L 1200 330 L 760 330 Z" fill="url(#v-mount-far)"/>
  </g>

  <!-- Pics peints -->
  <g filter="url(#v-wash)">
    <path d="M600 320 Q 610 150 660 130 Q 700 120 720 200 Q 735 260 760 320 Z" fill="url(#v-mount-mid)"/>
    <path d="M740 330 Q 760 190 810 170 Q 850 165 870 240 Q 885 290 900 330 Z" fill="url(#v-mount-mid)" opacity=".92"/>
    <path d="M1060 340 Q 1080 230 1130 215 Q 1180 210 1200 260 L 1200 340 Z" fill="url(#v-mount-mid)" opacity=".9"/>
    <path d="M520 340 Q 560 250 610 260 Q 650 270 680 340 Z" fill="url(#v-mount-mid2)"/>
  </g>

  <!-- Cascade -->
  <path d="M745 215 Q 760 260 770 320 L 800 320 Q 785 260 775 212 Z" fill="#e8f3f1" opacity=".9"/>

  <!-- Prairie -->
  <path d="M0 330 Q 300 290 620 320 Q 900 345 1200 310 L 1200 1100 L 0 1100 Z" fill="url(#v-meadow)"/>
  <rect x="0" y="500" width="1200" height="600" fill="#93b57f"/>
  <path d="M0 380 Q 250 350 520 372 Q 800 395 1200 360 L 1200 1100 L 0 1100 Z" fill="#a9c690" opacity=".55"/>

  <!-- Rivière -->
  <path d="M790 320 Q 830 360 900 370 Q 1010 385 1060 430 Q 1100 470 1200 470 L 1200 1000 L 1150 1000 Q 1120 700 1110 520 Q 1050 470 990 440 Q 900 405 840 390 Q 790 370 760 330 Z" fill="url(#v-river)"/>
  <ellipse cx="1000" cy="420" rx="55" ry="16" fill="#9fbf8a"/>

  <!-- Maison : toit à bords relevés -->
  <g transform="translate(120 230)">
    <path d="M18 132 L 18 78 L 172 78 L 172 132 Z" fill="#ead8b8"/>
    <path d="M18 78 L 172 78 L 172 88 L 18 88 Z" fill="#000" opacity=".08"/>
    <path d="M6 132 L 184 132 L 200 150 L 22 150 Z" fill="#c9a682"/>
    <path d="M-22 84 Q 2 80 22 34 L 168 34 Q 188 80 212 84 Q 95 72 -22 84 Z" fill="var(--roof-blue)"/>
    <path d="M22 34 L 168 34 L 160 26 L 30 26 Z" fill="#5c7a9e"/>
    <path d="M-22 84 Q 95 72 212 84" fill="none" stroke="#56739a" stroke-width="3" stroke-linecap="round"/>
    <path d="M40 46 L 150 46 M 34 60 L 158 60" stroke="#ffffff" stroke-opacity=".18" stroke-width="2"/>
    <rect x="42" y="92" width="38" height="28" rx="2" fill="#a7c2c9" opacity=".85"/>
    <path d="M61 92 v 28 M 42 106 h 38" stroke="#ead8b8" stroke-width="2"/>
    <rect x="112" y="92" width="28" height="40" rx="2" fill="#b0866b"/>
    <circle cx="160" cy="96" r="6" fill="var(--terracotta)"/>
    <path d="M160 102 v 8" stroke="var(--terracotta)" stroke-width="1.5"/>
  </g>
  <!-- Clôture -->
  <g stroke="#a07c62" stroke-width="3" stroke-linecap="round">
    ${Array.from({ length: 8 }, (_, i) => `<path d="M${560 + i * 18} ${448 - i * 6} v -18"/>`).join('')}
    <path d="M560 438 L 686 396" /><path d="M560 446 L 686 404"/>
  </g>

  <!-- Arbres de saison -->
  ${tree(70, 330, 1.25, leaves, r)}
  ${tree(330, 300, 1.05, leaves, r)}
  ${tree(560, 350, .9, leaves, r)}
  ${tree(470, 330, .8, leaves, r)}
  ${tree(40, 460, 1.4, leaves, r)}
  ${tree(880, 480, 1.1, leaves, r)}
  ${tree(1110, 380, 1.15, SEASON_TREES.printemps, r)}

  <!-- Parcelles (habitudes) -->
  <g>${plotsSvg}</g>

  <!-- Brume (sommeil) -->
  <rect x="0" y="180" width="1200" height="220" fill="url(#v-mist)" style="opacity: var(--mist-opacity); transition: opacity var(--slow);"/>
  ${snow}
</svg>`;
}
