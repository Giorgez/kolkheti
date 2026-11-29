// Illustrated tiles for the main menu (larger and more detailed than the small toolbar icons).
// Each picture is an SVG drawn on a 64×64 board with soft gradients and a little shading.
const G = (id, a, b) => `<linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient>`;
const R = (id, a, b) => `<radialGradient id="${id}" cx=".35" cy=".3" r=".8"><stop offset="0" stop-color="${a}"/><stop offset="1" stop-color="${b}"/></radialGradient>`;
const shadow = (cx = 32, cy = 58, rx = 20) => `<ellipse cx="${cx}" cy="${cy}" rx="${rx}" ry="3.5" fill="rgba(0,0,0,.28)"/>`;

const ART = {
  home: `<defs>${G('a', '#e8eef4', '#8a9aaa')}${G('c', '#d84a3a', '#8a2a1e')}</defs>${shadow()}
    <path d="M10 34 L32 14 L54 34" fill="none" stroke="url(#c)" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/>
    <path d="M18 32 V52 H46 V32" fill="url(#a)" stroke="#3a4a5a" stroke-width="2"/><rect x="28" y="40" width="9" height="12" fill="#5a3a1e"/>`,
  matches: `<defs>${G('a', '#e8eef4', '#8a9aaa')}${G('b', '#ffe08a', '#c9962a')}${G('c', '#d84a3a', '#8a2a1e')}</defs>${shadow()}
    <path d="M30 8 V46" stroke="#5a3a1e" stroke-width="3"/><path d="M31 9 L50 14 L31 21 Z" fill="url(#c)" stroke="#5a1a14" stroke-width="1.2"/>
    <path d="M10 50 L40 20 L44 24 L14 54 Z" fill="url(#a)" stroke="#3a4a5a" stroke-width="1.5"/><path d="M8 46 L18 56" stroke="url(#b)" stroke-width="4" stroke-linecap="round"/>
    <path d="M54 50 L24 20 L20 24 L50 54 Z" fill="url(#a)" stroke="#3a4a5a" stroke-width="1.5"/><path d="M56 46 L46 56" stroke="url(#b)" stroke-width="4" stroke-linecap="round"/>
    <circle cx="32" cy="37" r="4" fill="url(#b)" stroke="#9a6a18" stroke-width="1"/>`,
  gift: `<defs>${G('a', '#e2463a', '#9a1e18')}${G('b', '#ffe08a', '#c9962a')}</defs>${shadow()}
    <rect x="12" y="28" width="40" height="28" rx="3" fill="url(#a)"/><rect x="9" y="20" width="46" height="11" rx="3" fill="#c22c22"/>
    <rect x="28" y="20" width="8" height="36" fill="url(#b)"/><rect x="9" y="23" width="46" height="5" fill="url(#b)" opacity=".9"/>
    <path d="M32 20 C22 6 10 12 18 20 Z M32 20 C42 6 54 12 46 20 Z" fill="url(#b)" stroke="#9a6a18" stroke-width="1.2"/>
    <rect x="14" y="31" width="5" height="22" fill="rgba(255,255,255,.18)"/>`,
  team: `<defs>${G('a', '#5a8ad8', '#22407a')}${G('b', '#e05a4a', '#8a221a')}</defs>${shadow()}
    <path d="M10 14 h22 v18 c0 12 -11 20 -11 20 c0 0 -11 -8 -11 -20 z" fill="url(#a)" stroke="#16264a" stroke-width="2"/>
    <path d="M32 14 h22 v18 c0 12 -11 20 -11 20 c0 0 -11 -8 -11 -20 z" fill="url(#b)" stroke="#4a1410" stroke-width="2"/>
    <path d="M21 20 v20 M14 28 h14" stroke="#fff" stroke-width="3"/><path d="M43 20 v20 M36 28 h14" stroke="#fff" stroke-width="3"/>
    <circle cx="32" cy="12" r="5" fill="#ffd870" stroke="#9a6a18" stroke-width="1.5"/>`,
  shop: `<defs>${G('a', '#f3e1b0', '#c9a86a')}${G('b', '#d84a3a', '#8a2a1e')}</defs>${shadow()}
    <rect x="10" y="30" width="44" height="24" rx="2" fill="url(#a)" stroke="#6a4424" stroke-width="2"/>
    <path d="M6 30 L12 14 H52 L58 30 Z" fill="url(#b)"/><path d="M12 14 L10 30 M22 14 L20 30 M32 14 V30 M42 14 L44 30 M52 14 L54 30" stroke="#f4e6c4" stroke-width="3" opacity=".85"/>
    <circle cx="22" cy="42" r="5" fill="#e8b830" stroke="#8a6418"/><circle cx="34" cy="44" r="4" fill="#b8423a"/><rect x="40" y="38" width="9" height="9" fill="#8a5a2a"/>`,
  map: `<defs>${G('a', '#f6ead0', '#d9c08c')}</defs>${shadow()}
    <path d="M8 16 L22 10 L42 16 L56 10 V48 L42 54 L22 48 L8 54 Z" fill="url(#a)" stroke="#7a5530" stroke-width="2"/>
    <path d="M22 10 V48 M42 16 V54" stroke="#b89a6a" stroke-width="1.5"/>
    <path d="M12 40 C18 30 26 34 30 26 C34 20 44 22 50 16" fill="none" stroke="#c22c22" stroke-width="2.5" stroke-dasharray="4 3"/>
    <path d="M47 13 l6 6 M53 13 l-6 6" stroke="#c22c22" stroke-width="2.5"/><path d="M14 22 l4 -6 l4 6 z M26 20 l3 -5 l3 5 z" fill="#8a7a6a"/>`,
  board: `<defs>${G('a', '#ffe48a', '#c9902a')}</defs>${shadow()}
    <path d="M18 10 H46 V24 C46 34 40 40 32 40 C24 40 18 34 18 24 Z" fill="url(#a)" stroke="#8a6418" stroke-width="2"/>
    <path d="M18 14 H10 C10 24 14 28 19 28 M46 14 H54 C54 24 50 28 45 28" fill="none" stroke="#c9902a" stroke-width="3"/>
    <rect x="29" y="40" width="6" height="8" fill="#c9902a"/><rect x="20" y="48" width="24" height="7" rx="1.5" fill="#6a4424"/>
    <path d="M32 16 l2.4 5 5.4 .6 -4 3.7 1.1 5.3 -4.9 -2.7 -4.9 2.7 1.1 -5.3 -4 -3.7 5.4 -.6 z" fill="#fff6d0"/>`,
  log: `<defs>${G('a', '#f6ead0', '#d9c08c')}</defs>${shadow()}
    <rect x="14" y="10" width="36" height="44" rx="3" fill="url(#a)" stroke="#7a5530" stroke-width="2"/>
    <ellipse cx="32" cy="10" rx="20" ry="4" fill="#c9a870" stroke="#7a5530" stroke-width="2"/><ellipse cx="32" cy="54" rx="20" ry="4" fill="#c9a870" stroke="#7a5530" stroke-width="2"/>
    <path d="M20 20 H44 M20 27 H40 M20 34 H44 M20 41 H36" stroke="#6a4a2a" stroke-width="2.4" stroke-linecap="round"/>
    <circle cx="46" cy="44" r="8" fill="#c22c22" stroke="#6a1410" stroke-width="1.5"/><path d="M46 39 v6 M46 48 v1" stroke="#fff" stroke-width="2.5" stroke-linecap="round"/>`,
  help: `<defs>${R('a', '#ffe7a0', '#c9902a')}</defs>${shadow()}
    <path d="M10 14 C20 10 28 12 32 16 C36 12 44 10 54 14 V50 C44 46 36 48 32 52 C28 48 20 46 10 50 Z" fill="#f6ead0" stroke="#7a5530" stroke-width="2"/>
    <path d="M32 16 V52" stroke="#7a5530" stroke-width="1.5"/>
    <circle cx="44" cy="22" r="11" fill="url(#a)" stroke="#8a6418" stroke-width="1.5"/><path d="M40 19 C40 14 48 14 48 19 C48 23 44 22 44 26" fill="none" stroke="#5a3a12" stroke-width="2.6" stroke-linecap="round"/><circle cx="44" cy="30" r="1.6" fill="#5a3a12"/>
    <path d="M15 22 H27 M15 28 H27 M15 34 H25" stroke="#a88a5a" stroke-width="1.8"/>`,
  keys: `<defs>${G('a', '#f4ecd8', '#c8b894')}</defs>${shadow()}
    <rect x="6" y="18" width="52" height="30" rx="4" fill="#4a3a2a" stroke="#2a1e12" stroke-width="2"/>
    ${[0, 1, 2, 3, 4].map(i => `<rect x="${10 + i * 9.4}" y="22" width="7.5" height="7" rx="1.5" fill="url(#a)"/>`).join('')}
    ${[0, 1, 2, 3].map(i => `<rect x="${14 + i * 9.4}" y="31" width="7.5" height="7" rx="1.5" fill="url(#a)"/>`).join('')}
    <rect x="18" y="40" width="28" height="5" rx="1.5" fill="url(#a)"/><text x="13.7" y="28.4" font-size="5.5" font-family="sans-serif" font-weight="700" fill="#5a3a12">1</text><text x="23.1" y="28.4" font-size="5.5" font-family="sans-serif" font-weight="700" fill="#5a3a12">2</text>`,
  rotate: `<defs>${G('a', '#9ad06a', '#4a8a2a')}</defs>${shadow()}
    <path d="M10 40 L32 28 L54 40 L32 52 Z" fill="url(#a)" stroke="#2a5a1a" stroke-width="2"/>
    <path d="M14 22 A20 12 0 0 1 50 22" fill="none" stroke="#e8c46a" stroke-width="4" stroke-linecap="round"/><path d="M50 22 l-8 -3 l3 8 z" fill="#e8c46a"/>
    <rect x="28" y="30" width="8" height="8" fill="#e8dcbf"/><path d="M27 30 L32 25 L37 30 Z" fill="#b8423a"/>`,
  gfx: `<defs>${G('a', '#3a5a8a', '#1a2a44')}</defs>${shadow()}
    <rect x="8" y="12" width="48" height="32" rx="3" fill="#2a2a2e" stroke="#111" stroke-width="2"/><rect x="11" y="15" width="42" height="26" fill="url(#a)"/>
    <path d="M11 41 L24 28 L32 34 L42 24 L53 34 V41 Z" fill="#5a9a4a"/><circle cx="20" cy="22" r="3.5" fill="#ffe070"/>
    <rect x="28" y="44" width="8" height="6" fill="#2a2a2e"/><rect x="20" y="50" width="24" height="4" rx="1" fill="#2a2a2e"/>`,
  music: `<defs>${G('a', '#c98a4a', '#7a4a1e')}</defs>${shadow()}
    <ellipse cx="24" cy="40" rx="14" ry="12" fill="url(#a)" stroke="#4a2a10" stroke-width="2"/><circle cx="24" cy="40" r="4" fill="#3a1e0a"/>
    <path d="M32 32 L52 10" stroke="#5a3418" stroke-width="5" stroke-linecap="round"/><rect x="48" y="6" width="9" height="7" rx="1.5" fill="#4a2a10" transform="rotate(-48 52 10)"/>
    <path d="M18 36 L50 12 M20 39 L51 14 M22 42 L52 16" stroke="#f4e6c4" stroke-width=".8"/>`,
  sound: `<defs>${G('a', '#ffe48a', '#c9902a')}</defs>${shadow()}
    <path d="M8 26 H18 L30 14 V50 L18 38 H8 Z" fill="url(#a)" stroke="#8a6418" stroke-width="2"/>
    <path d="M38 24 C42 28 42 36 38 40 M44 18 C51 25 51 39 44 46" fill="none" stroke="#e8c46a" stroke-width="3.5" stroke-linecap="round"/>`,
  full: `${shadow()}<rect x="10" y="12" width="44" height="36" rx="3" fill="#2a3a4a" stroke="#111" stroke-width="2"/>
    <path d="M16 26 V18 H24 M40 18 H48 V26 M48 34 V42 H40 M24 42 H16 V34" fill="none" stroke="#e8c46a" stroke-width="4" stroke-linecap="round"/>`,
  donate: `<defs>${R('a', '#ff8a7a', '#b01e1e')}</defs>${shadow()}
    <path d="M32 54 C14 40 6 30 10 20 C14 10 26 10 32 20 C38 10 50 10 54 20 C58 30 50 40 32 54 Z" fill="url(#a)" stroke="#6a0e0e" stroke-width="2"/>
    <path d="M18 20 C20 16 24 16 26 18" stroke="rgba(255,255,255,.7)" stroke-width="3" fill="none" stroke-linecap="round"/>`,
  chat: `<defs>${G('a', '#f6ead0', '#d9c08c')}</defs>${shadow()}
    <path d="M8 14 H46 V38 H22 L12 48 V38 H8 Z" fill="url(#a)" stroke="#7a5530" stroke-width="2"/>
    <path d="M30 26 H56 V46 H52 V54 L44 46 H30 Z" fill="#8ab4e0" stroke="#2a4a6a" stroke-width="2"/>
    <path d="M14 22 H38 M14 29 H32" stroke="#7a5530" stroke-width="2.4" stroke-linecap="round"/>`,
  surrender: `${shadow(26)}<path d="M18 56 V8" stroke="#5a3a1e" stroke-width="4" stroke-linecap="round"/>
    <path d="M20 10 C30 6 38 16 50 10 V34 C38 40 30 30 20 34 Z" fill="#f6f2e8" stroke="#8a8478" stroke-width="2"/>`,
  admin: `<defs>${G('a', '#ffe48a', '#c9902a')}</defs>${shadow()}
    <path d="M10 22 L18 34 L32 14 L46 34 L54 22 L50 46 H14 Z" fill="url(#a)" stroke="#8a6418" stroke-width="2"/>
    <rect x="14" y="46" width="36" height="7" rx="1.5" fill="#c9902a" stroke="#8a6418" stroke-width="1.5"/>
    <circle cx="32" cy="36" r="4" fill="#c22c22"/><circle cx="21" cy="40" r="2.6" fill="#2a6ad8"/><circle cx="43" cy="40" r="2.6" fill="#2a9a4a"/>`,
  ideas: `<defs>${R('a', '#fff6c0', '#e8b830')}</defs>${shadow()}
    <path d="M14 18 H50 V44 H30 L20 54 V44 H14 Z" fill="#f6ead0" stroke="#7a5530" stroke-width="2"/>
    <circle cx="32" cy="28" r="9" fill="url(#a)" stroke="#9a6a18" stroke-width="1.5"/><rect x="28" y="36" width="8" height="5" rx="1" fill="#8a8a8a"/>
    <path d="M32 12 V8 M44 16 l3 -3 M20 16 l-3 -3" stroke="#e8b830" stroke-width="2.5" stroke-linecap="round"/>`,
  logout: `<defs>${G('a', '#9a6a3c', '#5a3a1e')}</defs>${shadow()}
    <rect x="10" y="8" width="28" height="48" rx="2" fill="url(#a)" stroke="#3a2210" stroke-width="2"/><circle cx="32" cy="34" r="2" fill="#e8c46a"/>
    <path d="M40 32 H58 M50 24 L58 32 L50 40" fill="none" stroke="#e8c46a" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>`,
};

const cache = new Map();
export function menuArt(name) {
  let u = cache.get(name);
  if (!u) { u = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">${ART[name] || ''}</svg>`); cache.set(name, u); }
  return u;
}
