// Hand-drawn SVG icon set (replaces emojis). icon(name) -> data URL, ico(name) -> <img> html.
const G = (id, a, b) => `<linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient>`;
const RG = (id, a, b) => `<radialGradient id="${id}" cx=".35" cy=".3" r=".8"><stop offset="0" stop-color="${a}"/><stop offset="1" stop-color="${b}"/></radialGradient>`;
const O = 'stroke="#2a1a0c" stroke-width="2.4" stroke-linejoin="round" stroke-linecap="round"';

const SVG = {
  // ---- resources ----
  f: `<defs>${RG('m', '#e8806a', '#9a2e22')}</defs>
    <path d="M14 50 l-6 4 a4 4 0 1 0 5 5 l4-6" fill="#f2ead8" ${O}/>
    <path d="M18 46 C10 30 22 8 42 10 C58 12 60 34 46 44 C38 50 26 52 18 46Z" fill="url(#m)" ${O}/>
    <path d="M28 18 C36 14 46 16 50 24" fill="none" stroke="#ffd2c0" stroke-width="3" stroke-linecap="round" opacity=".7"/>`,
  w: `<defs>${G('l', '#a8743e', '#6b4420')}${RG('r', '#f0cf98', '#b98a4e')}</defs>
    <rect x="8" y="34" width="40" height="16" rx="8" fill="url(#l)" ${O}/><ellipse cx="48" cy="42" rx="7" ry="8" fill="url(#r)" ${O}/>
    <rect x="14" y="16" width="40" height="16" rx="8" fill="url(#l)" ${O}/><ellipse cx="54" cy="24" rx="7" ry="8" fill="url(#r)" ${O}/>
    <circle cx="48" cy="42" r="3" fill="none" stroke="#8a5a2a" stroke-width="1.4"/><circle cx="54" cy="24" r="3" fill="none" stroke="#8a5a2a" stroke-width="1.4"/>`,
  g: `<defs>${G('c', '#fff1a0', '#d49a12')}</defs>
    ${[[18, 48], [34, 50], [26, 40], [42, 38], [32, 28]].map(([x, y]) => `<ellipse cx="${x}" cy="${y}" rx="13" ry="6" fill="#b8820e" ${O}/><ellipse cx="${x}" cy="${y - 3}" rx="13" ry="6" fill="url(#c)" ${O}/><path d="M${x - 5} ${y - 4} h10" stroke="#a87808" stroke-width="2"/>`).join('')}`,
  s: `<defs>${G('s', '#d9d9d9', '#7d7d7d')}</defs>
    <path d="M6 52 L14 30 L28 24 L36 34 L30 52Z" fill="url(#s)" ${O}/><path d="M26 52 L34 26 L48 18 L58 32 L56 52Z" fill="url(#s)" ${O}/>
    <path d="M34 26 L42 34 L48 18" fill="none" stroke="#f4f4f4" stroke-width="2" opacity=".7"/><path d="M14 30 L20 38 L28 24" fill="none" stroke="#f4f4f4" stroke-width="2" opacity=".6"/>`,
  pop: `<defs>${G('p', '#7fb4e8', '#2f5f9a')}</defs>
    <circle cx="22" cy="20" r="8" fill="#e8c4a0" ${O}/><path d="M8 54 C8 38 36 38 36 54Z" fill="url(#p)" ${O}/>
    <circle cx="42" cy="22" r="8" fill="#e8c4a0" ${O}/><path d="M28 56 C28 40 56 40 56 56Z" fill="#c8463a" ${O}/>`,
  glory: `<defs>${G('st', '#fff3a8', '#e0a010')}</defs>
    <path d="M32 6 L39 24 L58 24 L43 36 L49 55 L32 44 L15 55 L21 36 L6 24 L25 24Z" fill="url(#st)" ${O}/>
    <path d="M32 14 L36 26" stroke="#fff" stroke-width="2.5" opacity=".7" stroke-linecap="round"/>`,
  shield: `<defs>${G('sh', '#6fa0e8', '#1f4a8a')}</defs>
    <path d="M32 6 L54 14 C54 36 46 50 32 58 C18 50 10 36 10 14Z" fill="url(#sh)" ${O}/>
    <path d="M32 14 V50 M18 26 H46" stroke="#fff" stroke-width="5"/>`,
  hourglass: `<defs>${G('hg', '#ffe9a8', '#e0b040')}</defs>
    <rect x="14" y="6" width="36" height="6" rx="2" fill="#7a5530" ${O}/><rect x="14" y="52" width="36" height="6" rx="2" fill="#7a5530" ${O}/>
    <path d="M18 12 C18 26 30 28 32 32 C34 36 46 38 46 52 H18 C18 38 30 36 32 32 C34 28 46 26 46 12Z" fill="#e8f2f8" ${O}/>
    <path d="M24 46 L32 38 L40 46 L40 50 H24Z M26 18 H38 L32 26Z" fill="url(#hg)"/>`,
  trophy: `<defs>${G('t', '#fff1a0', '#c88a0a')}</defs>
    <path d="M18 10 H46 V24 C46 36 38 42 32 42 C26 42 18 36 18 24Z" fill="url(#t)" ${O}/>
    <path d="M18 14 H8 C8 26 14 30 20 30 M46 14 H56 C56 26 50 30 44 30" fill="none" ${O}/>
    <rect x="28" y="42" width="8" height="8" fill="#d8a020" ${O}/><rect x="18" y="50" width="28" height="7" rx="2" fill="#7a5530" ${O}/>`,
  help: `<path d="M12 10 H48 C54 10 54 18 48 18 V52 C48 58 40 58 40 52 H10 C4 52 4 44 10 44 H12Z" fill="#f1e4c3" ${O}/>
    <text x="30" y="42" font-family="Georgia,serif" font-weight="bold" font-size="28" text-anchor="middle" fill="#a8322a">?</text>`,
  sound: `<path d="M8 24 H18 L32 12 V52 L18 40 H8Z" fill="#e8c46a" ${O}/>
    <path d="M40 22 C46 28 46 36 40 42 M46 16 C56 26 56 38 46 48" fill="none" stroke="#e8c46a" stroke-width="4" stroke-linecap="round"/>`,
  mute: `<path d="M8 24 H18 L32 12 V52 L18 40 H8Z" fill="#8a7a60" ${O}/>
    <path d="M40 24 L54 40 M54 24 L40 40" stroke="#e05040" stroke-width="5" stroke-linecap="round"/>`,
  music: `<path d="M24 46 V14 L52 8 V40" fill="none" stroke="#e8c46a" stroke-width="4"/>
    <ellipse cx="18" cy="46" rx="8" ry="6" fill="#e8c46a" ${O}/><ellipse cx="46" cy="40" rx="8" ry="6" fill="#e8c46a" ${O}/>`,
  musicoff: `<path d="M24 46 V14 L52 8 V40" fill="none" stroke="#8a7a60" stroke-width="4"/>
    <ellipse cx="18" cy="46" rx="8" ry="6" fill="#8a7a60" ${O}/><ellipse cx="46" cy="40" rx="8" ry="6" fill="#8a7a60" ${O}/>
    <path d="M10 10 L56 56" stroke="#e05040" stroke-width="5" stroke-linecap="round"/>`,
  flag: `<path d="M14 6 V60" stroke="#6b4a2a" stroke-width="4" stroke-linecap="round"/>
    <path d="M16 10 C26 6 34 14 44 10 C50 8 54 10 56 12 V34 C46 30 38 38 28 34 C22 32 18 34 16 36Z" fill="#f6f2e8" ${O}/>`,
  chat: `<path d="M8 12 H56 V42 H28 L16 54 V42 H8Z" fill="#f1e4c3" ${O}/>
    <path d="M16 22 H48 M16 31 H40" stroke="#7a5530" stroke-width="3" stroke-linecap="round"/>`,
  full: `<path d="M8 22 V8 H22 M42 8 H56 V22 M56 42 V56 H42 M22 56 H8 V42" fill="none" stroke="#e8c46a" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/>`,
  rotate: `<path d="M32 18 L48 30 L32 42 L16 30Z" fill="#7fb04a" ${O}/>
    <path d="M10 22 A24 24 0 0 1 50 12" fill="none" stroke="#e8c46a" stroke-width="4.5" stroke-linecap="round"/>
    <path d="M44 4 L52 13 L41 16" fill="none" stroke="#e8c46a" stroke-width="4.5" stroke-linecap="round" stroke-linejoin="round"/>
    <path d="M54 42 A24 24 0 0 1 14 52" fill="none" stroke="#e8c46a" stroke-width="4.5" stroke-linecap="round"/>`,
  map: `<path d="M6 14 L22 8 L42 14 L58 8 V50 L42 56 L22 50 L6 56Z" fill="#e8dcb8" ${O}/>
    <path d="M22 8 V50 M42 14 V56" stroke="#2a1a0c" stroke-width="2" opacity=".5"/>
    <path d="M12 30 C18 24 26 36 34 28 S48 24 52 32" fill="none" stroke="#3a7fc0" stroke-width="3"/><circle cx="46" cy="22" r="4" fill="#c8463a"/>`,
  logout: `<rect x="8" y="8" width="28" height="48" rx="2" fill="#8a5a30" ${O}/><circle cx="30" cy="34" r="2.5" fill="#e8c46a"/>
    <path d="M38 32 H58 M50 24 L58 32 L50 40" fill="none" stroke="#e8c46a" stroke-width="4.5" stroke-linecap="round" stroke-linejoin="round"/>`,
  lock: `<defs>${G('lk', '#f0d070', '#b88a20')}</defs><path d="M20 28 V20 A12 12 0 0 1 44 20 V28" fill="none" stroke="#6a6a72" stroke-width="6"/>
    <rect x="14" y="28" width="36" height="28" rx="4" fill="url(#lk)" ${O}/><circle cx="32" cy="40" r="4" fill="#2a1a0c"/><path d="M32 42 V50" stroke="#2a1a0c" stroke-width="3"/>`,
  // ---- minimap layers ----
  ltree: `<path d="M32 4 L52 34 H40 L56 54 H8 L24 34 H12Z" fill="#3f8a3a" ${O}/><rect x="28" y="54" width="8" height="8" fill="#6b4a2a"/>`,
  lmine: `<path d="M6 54 L18 26 L32 18 L44 30 L40 54Z" fill="#9a9a9a" ${O}/><path d="M30 54 L40 32 L52 28 L60 54Z" fill="#e8c43a" ${O}/>`,
  lhouse: `<path d="M8 30 L32 10 L56 30 Z" fill="#c8463a" ${O}/><rect x="14" y="30" width="36" height="26" fill="#e8d8b0" ${O}/><rect x="27" y="40" width="10" height="16" fill="#6b4a2a"/>`,
  lunit: `<circle cx="32" cy="16" r="9" fill="#e8c4a0" ${O}/><path d="M14 58 C14 34 50 34 50 58Z" fill="#c8463a" ${O}/>`,
  // ---- upgrades ----
  axe: `<path d="M18 58 L44 14" stroke="#7a5230" stroke-width="6" stroke-linecap="round"/>
    <path d="M36 6 C50 8 58 18 56 30 L44 24 L40 14Z M40 14 L30 10 C22 16 22 26 28 32 L36 20Z" fill="#c8d0d8" ${O}/>`,
  pick: `<path d="M20 58 L40 22" stroke="#7a5230" stroke-width="6" stroke-linecap="round"/>
    <path d="M8 22 C20 6 46 4 58 18 C46 14 36 16 32 22 C28 18 18 16 8 22Z" fill="#b8c0c8" ${O}/>`,
  plough: `<path d="M10 20 L42 36" stroke="#7a5230" stroke-width="5" stroke-linecap="round"/><path d="M14 10 L22 22" stroke="#7a5230" stroke-width="4" stroke-linecap="round"/>
    <path d="M38 30 L58 44 L40 50 L30 40Z" fill="#c0c8d0" ${O}/><path d="M6 56 C20 50 40 58 58 54" fill="none" stroke="#8a6a3a" stroke-width="4" stroke-linecap="round"/>`,
  basket: `<path d="M10 28 H54 L48 56 H16Z" fill="#c8964a" ${O}/><path d="M18 28 C18 8 46 8 46 28" fill="none" stroke="#8a5a2a" stroke-width="4"/>
    <path d="M14 36 H50 M15 44 H49 M24 28 L22 56 M32 28 V56 M40 28 L42 56" stroke="#8a5a2a" stroke-width="2"/>`,
  kalamani: `<path d="M8 40 C8 30 22 28 30 30 C38 32 44 26 50 28 C58 30 58 44 52 48 H14 C8 48 8 44 8 40Z" fill="#a8743e" ${O}/>
    <path d="M14 34 L50 34 M20 30 L18 40 M28 30 L26 40 M36 30 L36 40 M44 30 L46 40" stroke="#5a3a1a" stroke-width="2"/>`,
  masonry: `<g ${O}>${[[6, 40], [24, 40], [42, 40], [14, 26], [32, 26], [22, 12]].map(([x, y]) => `<rect x="${x}" y="${y}" width="16" height="12" fill="#d8ccae"/>`).join('')}</g>
    <path d="M44 8 L58 22 L52 26 L40 14Z" fill="#9aa2aa" ${O}/>`,
  atk: `<path d="M48 6 L58 6 L58 16 L26 48 L16 38Z" fill="#dfe6ee" ${O}/><path d="M14 34 L30 50" stroke="#c8a040" stroke-width="5" stroke-linecap="round"/>
    <path d="M18 46 L8 56" stroke="#6b4a2a" stroke-width="6" stroke-linecap="round"/>`,
  arm: `<defs>${G('a', '#d0d6dc', '#7a828a')}</defs><path d="M18 8 H46 L56 20 L50 30 V56 H14 V30 L8 20Z" fill="url(#a)" ${O}/>
    <path d="M18 34 H46 M18 42 H46 M18 50 H46 M24 30 V56 M32 30 V56 M40 30 V56" stroke="#4a5058" stroke-width="1.5" opacity=".8"/>`,
  range: `<path d="M16 6 C44 14 44 50 16 58" fill="none" stroke="#7a5230" stroke-width="5" stroke-linecap="round"/>
    <path d="M16 6 V58" stroke="#e8e0d0" stroke-width="1.5"/><path d="M10 32 H56 M50 26 L58 32 L50 38" fill="none" stroke="#2a1a0c" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>`,
  spikes: `<rect x="6" y="30" width="52" height="26" fill="#cfc3a6" ${O}/><path d="M6 43 H58 M19 30 V43 M32 43 V56 M45 30 V43" stroke="#8a7e64" stroke-width="2"/>
    <path d="M10 30 L14 12 L18 30 M22 30 L26 8 L30 30 M34 30 L38 10 L42 30 M46 30 L50 12 L54 30" fill="#9aa0a8" stroke="#3a3a40" stroke-width="2" stroke-linejoin="round"/>`,
  longbow1: `<path d="M14 4 C46 12 46 52 14 60" fill="none" stroke="#7a5230" stroke-width="5" stroke-linecap="round"/><path d="M14 4 V60" stroke="#e8e0d0" stroke-width="1.5"/>
    <path d="M6 32 H60 M52 25 L61 32 L52 39" fill="none" stroke="#2a1a0c" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/><circle cx="50" cy="12" r="7" fill="#e8c46a" ${O}/><text x="50" y="16" font-size="11" font-weight="700" text-anchor="middle" fill="#2a1a0c">I</text>`,
  longbow2: `<path d="M14 4 C46 12 46 52 14 60" fill="none" stroke="#5a3a1a" stroke-width="6" stroke-linecap="round"/><path d="M14 4 V60" stroke="#e8e0d0" stroke-width="1.5"/>
    <path d="M6 32 H60 M52 25 L61 32 L52 39" fill="none" stroke="#2a1a0c" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/><circle cx="50" cy="12" r="7" fill="#e8c46a" ${O}/><text x="50" y="16" font-size="10" font-weight="700" text-anchor="middle" fill="#2a1a0c">II</text>`,
  rock: `<rect x="22" y="26" width="20" height="34" fill="#cfc3a6" ${O}/><path d="M18 28 L32 16 L46 28Z" fill="#6f7a80" ${O}/>
    <path d="M32 18 L54 6" stroke="#7a5230" stroke-width="4" stroke-linecap="round"/><circle cx="54" cy="8" r="7" fill="#8a8a8a" ${O}/><path d="M50 22 Q56 34 50 44" fill="none" stroke="#fff" stroke-width="2" stroke-dasharray="3 3"/>`,
  truce: `<path d="M10 40 C18 22 36 18 48 26 L58 20 L54 32 C50 44 30 50 14 46Z" fill="#fff" stroke="#2a1a0c" stroke-width="2.5" stroke-linejoin="round"/><path d="M28 32 L40 14 L44 30Z" fill="#e8e8f0" stroke="#2a1a0c" stroke-width="2" stroke-linejoin="round"/><circle cx="50" cy="27" r="1.8" fill="#2a1a0c"/><path d="M8 50 Q20 46 26 52" stroke="#4f7a35" stroke-width="3" fill="none"/>`,
  bolt: `<path d="M36 4 L14 36 H30 L24 60 L50 24 H34Z" fill="#ffe060" stroke="#2a1a0c" stroke-width="2.5" stroke-linejoin="round"/>`,
  reveal: `<circle cx="32" cy="32" r="26" fill="#2a3a4a" ${O}/><path d="M6 32 C16 16 48 16 58 32 C48 48 16 48 6 32Z" fill="#f4ead0" ${O}/><circle cx="32" cy="32" r="9" fill="#3a7fc0" ${O}/><circle cx="32" cy="32" r="4" fill="#111"/>`,
  fline: `${[10, 22, 34, 46].map(x => `<circle cx="${x + 4}" cy="22" r="5" fill="#c8463a"/>`).join('')}${[10, 22, 34, 46].map(x => `<circle cx="${x + 4}" cy="40" r="5" fill="#3a7fc0"/>`).join('')}`,
  fbox: `${[[14, 14], [32, 14], [50, 14], [14, 32], [50, 32], [14, 50], [32, 50], [50, 50]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="5" fill="#c8463a"/>`).join('')}<circle cx="32" cy="32" r="5" fill="#3a7fc0"/>`,
  fcol: `${[8, 22, 36, 50].map(y => `<circle cx="24" cy="${y + 4}" r="5" fill="${y > 30 ? '#3a7fc0' : '#c8463a'}"/><circle cx="40" cy="${y + 4}" r="5" fill="${y > 30 ? '#3a7fc0' : '#c8463a'}"/>`).join('')}`,
  fspread: `${[[10, 12], [32, 12], [54, 12], [21, 32], [43, 32], [10, 52], [32, 52], [54, 52]].map(([x, y], i) => `<circle cx="${x}" cy="${y}" r="4.5" fill="${i > 4 ? '#3a7fc0' : '#c8463a'}"/>`).join('')}`,
  prayer: `<rect x="24" y="22" width="16" height="34" rx="2" fill="#f2ead8" ${O}/><path d="M32 22 V16" stroke="#2a1a0c" stroke-width="2"/>
    <path d="M32 4 C40 12 38 18 32 18 C26 18 24 12 32 4Z" fill="#ffb030" ${O}/><circle cx="32" cy="12" r="14" fill="#ffd060" opacity=".25"/>`,
  balm: `<path d="M20 22 H44 L48 30 V54 H16 V30Z" fill="#7fb87a" ${O}/><rect x="22" y="10" width="20" height="12" rx="2" fill="#a07848" ${O}/>
    <path d="M32 34 V48 M25 41 H39" stroke="#fff" stroke-width="4" stroke-linecap="round"/>`,
};
Object.assign(SVG, {
  gift: `<defs>${G('gb', '#e05a4a', '#9a2a22')}</defs><rect x="8" y="26" width="48" height="32" rx="3" fill="url(#gb)" ${O}/><rect x="5" y="18" width="54" height="10" rx="2" fill="#c8463a" ${O}/>
    <path d="M32 18 V58" stroke="#f0cc50" stroke-width="7"/><path d="M32 18 C22 4 10 10 18 18 M32 18 C42 4 54 10 46 18" fill="none" stroke="#f0cc50" stroke-width="4" stroke-linecap="round"/>`,
  heart: `<defs>${RG('hr', '#ff8a7a', '#c0302a')}</defs><path d="M32 56 C8 40 4 26 12 16 C20 7 30 12 32 20 C34 12 44 7 52 16 C60 26 56 40 32 56Z" fill="url(#hr)" ${O}/>
    <path d="M18 20 C20 16 24 15 26 17" stroke="#fff" stroke-width="3" fill="none" stroke-linecap="round" opacity=".7"/>`,
  team: `<circle cx="20" cy="22" r="7" fill="#e8c4a0" ${O}/><circle cx="44" cy="22" r="7" fill="#e8c4a0" ${O}/><circle cx="32" cy="18" r="8" fill="#e8c4a0" ${O}/>
    <path d="M6 52 C6 38 30 38 30 52Z" fill="#2f6fd6" ${O}/><path d="M34 52 C34 38 58 38 58 52Z" fill="#2fae5a" ${O}/><path d="M18 56 C18 36 46 36 46 56Z" fill="#c8463a" ${O}/>`,
  market: `<path d="M32 8 V52" stroke="#7a5230" stroke-width="4"/><path d="M12 18 H52" stroke="#7a5230" stroke-width="4" stroke-linecap="round"/>
    <path d="M12 18 L4 38 H20Z M52 18 L44 38 H60Z" fill="#f0cc50" ${O}/><rect x="20" y="52" width="24" height="6" rx="2" fill="#7a5230" ${O}/>`,
  card: `<rect x="14" y="6" width="36" height="52" rx="5" fill="#f1e4c3" ${O}/><rect x="19" y="11" width="26" height="20" rx="2" fill="#8a5ad0"/>
    <path d="M32 14 L35 21 L42 21 L36 25 L38 31 L32 27 L26 31 L28 25 L22 21 L29 21Z" fill="#f0cc50"/><path d="M20 38 H44 M20 45 H40 M20 51 H36" stroke="#7a5530" stroke-width="2.5" stroke-linecap="round"/>`,
  chevdown: `<path d="M12 22 L32 42 L52 22" fill="none" stroke="#e8c46a" stroke-width="7" stroke-linecap="round" stroke-linejoin="round"/>`,
  chevup: `<path d="M12 42 L32 22 L52 42" fill="none" stroke="#e8c46a" stroke-width="7" stroke-linecap="round" stroke-linejoin="round"/>`,
  close: `<path d="M16 16 L48 48 M48 16 L16 48" stroke="#e8c46a" stroke-width="7" stroke-linecap="round"/>`,
  gear: `<circle cx="32" cy="32" r="12" fill="none" stroke="#e8c46a" stroke-width="7"/><g stroke="#e8c46a" stroke-width="7" stroke-linecap="round">${[0, 45, 90, 135, 180, 225, 270, 315].map(a => { const r = a * Math.PI / 180; return `<path d="M${32 + Math.cos(r) * 18} ${32 + Math.sin(r) * 18} L${32 + Math.cos(r) * 25} ${32 + Math.sin(r) * 25}"/>`; }).join('')}</g>`,
});
Object.assign(SVG, {
  wx_clear: `<circle cx="32" cy="32" r="12" fill="#f4c542"/><g stroke="#f4c542" stroke-width="5" stroke-linecap="round">${[0, 45, 90, 135, 180, 225, 270, 315].map(a => { const r = a * Math.PI / 180; return `<path d="M${32 + Math.cos(r) * 18} ${32 + Math.sin(r) * 18} L${32 + Math.cos(r) * 26} ${32 + Math.sin(r) * 26}"/>`; }).join('')}</g>`,
  wx_rain: `<path d="M16 34 a10 10 0 0 1 4 -19 a13 13 0 0 1 24 2 a9 9 0 0 1 4 17 z" fill="#c6d2de"/><g stroke="#6fb0ff" stroke-width="4" stroke-linecap="round"><path d="M20 42 l-3 9"/><path d="M32 42 l-3 9"/><path d="M44 42 l-3 9"/><path d="M26 52 l-2 6"/><path d="M38 52 l-2 6"/></g>`,
  wx_snow: `<g stroke="#e8f2ff" stroke-width="4.5" stroke-linecap="round">${[0, 60, 120].map(a => { const r = a * Math.PI / 180, c = Math.cos(r) * 22, d = Math.sin(r) * 22; return `<path d="M${32 - c} ${32 - d} L${32 + c} ${32 + d}"/>`; }).join('')}</g><circle cx="32" cy="32" r="5" fill="#9fc6ff"/>`,
  wx_wind: `<g fill="none" stroke="#dfe8ee" stroke-width="5" stroke-linecap="round"><path d="M8 24 H40 a7 7 0 1 0 -7 -7"/><path d="M8 34 H50 a7 7 0 1 1 -7 7"/><path d="M8 44 H28"/></g>`,
  road: `<path d="M8 56 L26 8 H38 L56 56 Z" fill="#b8996a"/><g fill="#8f7854"><circle cx="30" cy="20" r="3"/><circle cx="36" cy="34" r="3.5"/><circle cx="26" cy="44" r="4"/></g>`,
  bridge: `<rect x="2" y="40" width="60" height="18" fill="#3a7cb8"/><path d="M4 40 Q32 14 60 40" fill="none" stroke="#9a6a3c" stroke-width="8"/><path d="M4 30 Q32 6 60 30" fill="none" stroke="#5a3a1e" stroke-width="3"/>`,
  post: `<g stroke="#6e4a2a" stroke-width="5"><path d="M18 60 L24 22"/><path d="M46 60 L40 22"/><path d="M20 46 L44 32 M44 46 L20 32"/></g><rect x="16" y="16" width="32" height="8" fill="#a87648"/><path d="M12 18 L32 4 L52 18 Z" fill="#6a4a2a"/>`,
  well: `<ellipse cx="32" cy="50" rx="18" ry="7" fill="#a89c84"/><rect x="14" y="38" width="36" height="12" fill="#c9bea6"/><ellipse cx="32" cy="38" rx="18" ry="7" fill="#2a4a6a"/><g stroke="#5a3a1e" stroke-width="4"><path d="M16 38 V14 M48 38 V14"/></g><path d="M10 16 L32 4 L54 16 Z" fill="#9a4a2a"/>`,
  campfire: `<g stroke="#6e4a2a" stroke-width="6" stroke-linecap="round"><path d="M14 56 L50 44"/><path d="M14 44 L50 56"/></g><path d="M32 48 C18 40 24 24 30 12 C34 22 44 26 40 38 C46 34 46 28 46 26 C52 38 46 50 32 48 Z" fill="#ff8a2a"/><path d="M32 48 C26 44 28 34 32 28 C36 36 40 40 32 48 Z" fill="#ffe070"/>`,
  sign: `<path d="M30 60 V6" stroke="#5a3a1e" stroke-width="6"/><path d="M33 12 H52 L58 19 L52 26 H33 Z" fill="#b8884e"/><path d="M27 32 H12 L6 39 L12 46 H27 Z" fill="#a07040"/>`,
});
// 1.4 defences, support buildings and counters
Object.assign(SVG, {
  palisade: `<g fill="#8a5a30" stroke="#5a3a1e" stroke-width="2">${[8, 20, 32, 44].map(x => `<path d="M${x} 58 V20 L${x + 6} 10 L${x + 12} 20 V58 Z"/>`).join('')}</g><path d="M6 34 H58" stroke="#4a3020" stroke-width="3"/>`,
  bastion: `<path d="M10 58 V22 H54 V58 Z" fill="#cfc3a4" stroke="#8a7e62" stroke-width="2"/><path d="M10 22 V12 H18 V22 M24 22 V12 H32 V22 M38 22 V12 H46 V22 M50 22 V12 H54" fill="#cfc3a4" stroke="#8a7e62" stroke-width="2"/><path d="M30 32 V44 M22 36 V46 M38 36 V46" stroke="#2a2420" stroke-width="3"/>`,
  moat: `<path d="M4 40 Q32 26 60 40 Q32 54 4 40 Z" fill="#4a7a92" stroke="#5a3a1e" stroke-width="3"/><path d="M14 36 L18 24 M26 32 L30 20 M38 32 L42 20 M50 36 L54 24" stroke="#6a4424" stroke-width="3"/><path d="M28 34 H40 V46 H28 Z" fill="#a87a48"/>`,
  catplat: `<path d="M6 58 H58 V48 H6 Z" fill="#b8ab8e"/><path d="M16 48 L26 26 L36 48 M30 48 L40 28 L50 48" stroke="#5a3a1e" stroke-width="3" fill="none"/><path d="M8 40 L56 8" stroke="#7a5230" stroke-width="4"/><rect x="4" y="36" width="10" height="10" fill="#4a4a4a"/><circle cx="56" cy="12" r="5" fill="#8a8276"/>`,
  bell: `<path d="M12 58 L16 12 M52 58 L48 12" stroke="#5a3a1e" stroke-width="4"/><path d="M8 14 L32 4 L56 14 Z" fill="#8a4a2a"/><path d="M20 44 Q32 8 44 44 Z" fill="#d8a838"/><rect x="18" y="42" width="28" height="4" fill="#9a7a20"/><circle cx="32" cy="50" r="3" fill="#5a4a20"/>`,
  infirmary: `<path d="M8 56 V26 L32 10 L56 26 V56 Z" fill="#efe8d8" stroke="#9a8e74" stroke-width="2"/><rect x="25" y="26" width="14" height="24" fill="#d02a2a"/><rect x="20" y="31" width="24" height="14" fill="#d02a2a"/>`,
  marani: `<path d="M6 56 V30 L32 16 L58 30 V56 Z" fill="#c8bca0" stroke="#8a7e62" stroke-width="2"/><path d="M24 56 V40 Q32 32 40 40 V56 Z" fill="#4a3020"/><path d="M16 24 Q32 10 48 24" stroke="#4f7a35" stroke-width="3" fill="none"/>${[22, 28, 34, 40].map(x => `<circle cx="${x}" cy="24" r="3" fill="#5b2a6e"/>`).join('')}`,
  catapult: `<path d="M8 46 H56 V40 H8 Z" fill="#6b4a2a"/><circle cx="16" cy="50" r="6" fill="#3a2614"/><circle cx="48" cy="50" r="6" fill="#3a2614"/><path d="M24 40 L32 20 L40 40" stroke="#5a3a1e" stroke-width="3" fill="none"/><path d="M14 30 L54 10" stroke="#7a5230" stroke-width="4"/><circle cx="54" cy="10" r="5" fill="#8a8276"/>`,
  sapper: `<circle cx="28" cy="16" r="7" fill="#e2b68c"/><path d="M20 14 A8 8 0 0 1 36 14 Z" fill="#6a6a70"/><path d="M18 26 H38 V48 H18 Z" fill="#7a5a38"/><path d="M22 48 V60 M34 48 V60" stroke="#3a2a1e" stroke-width="4"/><path d="M42 50 L52 16" stroke="#6a4424" stroke-width="3"/><path d="M42 18 Q52 8 62 18" stroke="#8a8a90" stroke-width="4" fill="none"/>`,
  burnarrows: `<path d="M10 54 L48 16" stroke="#5a3a1e" stroke-width="4"/><path d="M48 16 L40 18 L46 24 Z" fill="#8a8a90"/><path d="M50 14 Q60 4 54 -2 Q58 10 46 10 Q52 4 50 14 Z" fill="#ff7020"/><path d="M8 50 L16 58 M12 46 L20 54" stroke="#c8a050" stroke-width="3"/><path d="M46 12 Q56 8 52 2" stroke="#ffd040" stroke-width="3" fill="none"/>`,
});
SVG.atk1 = SVG.atk2 = SVG.atk3 = SVG.atk;
SVG.banners = SVG.flag; SVG.mapshare = SVG.map; SVG.royalsteel = SVG.atk; SVG.irrigation = SVG.plough; SVG.wheelbarrow = SVG.basket;
SVG.arm1 = SVG.arm2 = SVG.arm3 = SVG.arm;
SVG.rsguard = SVG.arm; // 2.5.1 სამეფო გვარდია

const cache = new Map();
export function icon(name) {
  let u = cache.get(name);
  if (!u) {
    const body = SVG[name] || SVG.help;
    u = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">${body}</svg>`);
    cache.set(name, u);
  }
  return u;
}
export const ico = (name, cls = 'ico') => `<img class="${cls}" src="${icon(name)}" alt="">`;
// small roman numerals for tiered upgrades
export const TIER = { atk1: 'I', atk2: 'II', atk3: 'III', arm1: 'I', arm2: 'II', arm3: 'III' };
