// Lenso: CariFoto's 16×14 pixel-art magnifying-lens mascot.
// Born from the CariFoto cyan ring + camera lens mark, rendered on a strict square pixel grid.
export const RIM = '#F8FAFC';      // bright white lens ring
export const RIM_D = '#CBD5E1';    // shaded ring edge
export const CYAN = '#22D3EE';     // electric cyan visor / handle
export const CYAN_D = '#0284C7';   // deep sky shadow
export const VISOR = '#0B1D3A';    // dark lens interior
export const EYE = '#F8FAFC';      // bright expressive pixel eyes on dark lens
export const GLINT = '#67E8F9';    // top-left lens glint
export const BOOT = '#7B4FE0';     // CariFoto brand violet accents on boots/crest

// Returns [[c, r, colorKey]] on a 16×14 grid (body rows 0..11, boots rows 12..13)
export function grid({ eyes = 'n', arms = 'down', legs = 'stand' } = {}) {
  const P = new Map();
  const put = (c, r, v) => P.set(`${c},${r}`, v);

  // Tiny cyan crest / camera shutter on top (rows 0..1)
  put(6, 0, 'c'); put(7, 0, 'c'); put(8, 0, 'c'); put(9, 0, 'c');
  put(5, 1, 'w'); put(6, 1, 'w'); put(7, 1, 'w'); put(8, 1, 'w'); put(9, 1, 'w'); put(10, 1, 'w');

  // Circular pixel lens frame (rows 2..11, cols 3..12)
  const rimRows = {
    2:  [4, 5, 6, 7, 8, 9, 10, 11],
    3:  [3, 4, 11, 12],
    4:  [3, 12],
    5:  [3, 12],
    6:  [3, 12],
    7:  [3, 12],
    8:  [3, 12],
    9:  [3, 4, 11, 12],
    10: [4, 5, 6, 7, 8, 9, 10, 11],
    11: [5, 6, 7, 8, 9, 10],
  };

  // Fill dark visor interior rows 3..9
  for (let r = 3; r <= 9; r++) {
    const c0 = (r === 3 || r === 9) ? 5 : 4;
    const c1 = (r === 3 || r === 9) ? 10 : 11;
    for (let c = c0; c <= c1; c++) put(c, r, 'v');
  }
  // Subtle cyan inner ring glow on bottom/right of lens
  for (const [c, r] of [[4,8],[5,9],[6,9],[11,8],[10,9]]) put(c, r, 'd');

  // Draw crisp white outer ring
  for (const [rStr, cols] of Object.entries(rimRows)) {
    const r = Number(rStr);
    for (const c of cols) put(c, r, r >= 10 ? 's' : 'w');
  }
  // Tiny diagonal cyan magnifying-lens tail/scarf at bottom-right (cols 12..13, rows 10..11)
  put(12, 10, 'c'); put(13, 11, 'c');

  // Arms (cols 1..2 on left, 13..14 on right)
  if (arms === 'up') {
    for (const r of [2, 3, 4, 5]) { put(1, r, 'c'); put(2, r, 'w'); put(13, r, 'w'); put(14, r, 'c'); }
  } else if (arms === 'wave') {
    put(1, 7, 'c'); put(2, 6, 'w'); put(2, 7, 'w');
    for (const r of [2, 3, 4]) { put(13, r, 'w'); put(14, r, 'c'); }
    put(14, 1, 'g');
  } else if (arms === 'point') {
    put(1, 7, 'c'); put(2, 6, 'w');
    put(13, 6, 'w'); put(14, 6, 'c'); put(15, 6, 'g');
  } else if (arms !== 'tuck') {
    for (const r of [6, 7]) { put(1, r, 'c'); put(2, r, 'w'); put(13, r, 'w'); put(14, r, 'c'); }
  }

  // Legs / boots (rows 12..13)
  const L = {
    stand: [[5, 2], [6, 2], [9, 2], [10, 2]],
    walkA: [[5, 2], [6, 1], [9, 2], [10, 1]],
    walkB: [[5, 1], [6, 2], [9, 1], [10, 2]],
    tuck:  [[5, 1], [6, 1], [9, 1], [10, 1]],
    none:  [],
  }[legs] || [];
  for (const [c, h] of L) {
    for (let r = 12; r < 12 + h; r++) put(c, r, r === 13 ? 'b' : 'c');
  }

  // Expressive pixel eyes inside visor (rows 4..8, cols 4..11)
  const E = {
    n:     [[5,5],[6,5],[5,6],[6,6],[9,5],[10,5],[9,6],[10,6]],
    r:     [[6,5],[6,6],[10,5],[10,6],[7,5],[7,6],[11,5],[11,6]],
    l:     [[4,5],[4,6],[8,5],[8,6],[5,5],[5,6],[9,5],[9,6]],
    u:     [[5,4],[6,4],[5,5],[6,5],[9,4],[10,4],[9,5],[10,5]],
    d:     [[5,6],[6,6],[5,7],[6,7],[9,6],[10,6],[9,7],[10,7]],
    blink: [[5,6],[6,6],[9,6],[10,6]],
    happy: [[5,6],[6,5],[7,6],[9,6],[10,5],[11,6]],
    wide:  [[5,4],[6,4],[5,5],[6,5],[5,6],[6,6],[9,4],[10,4],[9,5],[10,5],[9,6],[10,6]],
    shut:  [[5,6],[6,6],[7,6],[9,6],[10,6],[11,6]],
  }[eyes] || [];
  for (const [c, r] of E) put(c, r, 'e');
  if (eyes === 'n' || eyes === 'wide' || eyes === 'u') {
    put(5, 5, 'g'); put(9, 5, 'g');
  }

  return [...P].map(([k, v]) => {
    const [c, r] = k.split(',').map(Number);
    return [c, r, v];
  });
}

const PAL = {
  w: RIM,
  s: RIM_D,
  c: CYAN,
  d: CYAN_D,
  v: VISOR,
  e: EYE,
  g: GLINT,
  b: BOOT,
};

// x,y = midpoint under the feet (world coords); px = pixel side length
export function sprite({ x, y, px = 6, flip = false, sq = 0, rot = 0, op = 1, shadow = 0, ...pose }) {
  const G = grid(pose);
  let s = '';
  for (let [c, r, v] of G) {
    if (flip) c = 15 - c;
    s += `<rect x="${c}" y="${r}" width="1.04" height="1.04" fill="${PAL[v]}"/>`;
  }
  const sy = 1 - sq;
  const sx = 1 + sq * 0.65;
  const w = 16 * px * sx;
  const h = 14 * px * sy;
  const sh = shadow > 0
    ? `<div style="position:absolute;left:${x - 6 * px}px;top:${y - px * 0.35}px;width:${12 * px}px;height:${px * 0.9}px;border-radius:50%;background:rgba(0,0,0,${0.32 * shadow});filter:blur(2px)"></div>`
    : '';
  return sh + `<svg class="px" viewBox="0 0 16 14" width="${w}" height="${h}" style="left:${x - w / 2}px;top:${y - h}px;opacity:${op};transform:rotate(${rot}rad);transform-origin:50% 60%;filter:drop-shadow(0 0 ${Math.round(px * 1.4)}px rgba(34,211,238,0.45))" shape-rendering="crispEdges">${s}</svg>`;
}

export function pixart(rows, { x, y, px = 5, pal, op = 1 }) {
  let s = '';
  rows.forEach((row, r) => [...row].forEach((ch, c) => {
    if (pal[ch]) s += `<rect x="${c}" y="${r}" width="1.04" height="1.04" fill="${pal[ch]}"/>`;
  }));
  const W = rows[0].length, H = rows.length;
  return `<svg class="px" viewBox="0 0 ${W} ${H}" width="${W * px}" height="${H * px}" style="left:${x}px;top:${y}px;opacity:${op}" shape-rendering="crispEdges">${s}</svg>`;
}

export const QMARK = (x, y, px = 5, op = 1) => pixart([
  '.cccc.',
  'cc..cc',
  '....cc',
  '...cc.',
  '..cc..',
  '......',
  '..cc..',
], { x, y, px, op, pal: { c: '#FBBF24' } });

export const BANG = (x, y, px = 5, op = 1) => pixart([
  '.cc.',
  'cwwc',
  'cwwc',
  'cwwc',
  '.cc.',
  '....',
  '.cc.',
], { x, y, px, op, pal: { c: CYAN, w: '#FFFFFF' } });

export const SPARK = (x, y, px = 5, col = CYAN, op = 1) => pixart([
  '..y..',
  '..y..',
  'yy.yy',
  '..y..',
  '..y..',
], { x: x - 2.5 * px, y: y - 2.5 * px, px, op, pal: { y: col } });

export const CHECK = (x, y, px = 5, op = 1) => pixart([
  '.....g',
  '....gg',
  'g..gg.',
  'gggg..',
  '.gg...',
], { x, y, px, op, pal: { g: '#25D366' } });

export const CAMERA = (x, y, px = 5, op = 1) => pixart([
  '..ccc..',
  '.wwwww.',
  'wvvcvvw',
  'wvcccvw',
  'wvvcvvw',
  '.wwwww.',
], { x, y, px, op, pal: { w: '#F8FAFC', c: CYAN, v: VISOR } });

export function dust(x, y, t, px = 4.5, n = 6, seed = 1) {
  if (t <= 0 || t >= 1) return '';
  let s = '';
  for (let i = 0; i < n; i++) {
    const side = i % 2 ? 1 : -1;
    const k = (i >> 1) + 1;
    const e = 1 - Math.pow(1 - t, 2);
    const dx = side * (16 + k * 14 + ((seed * 7 + i * 13) % 8)) * e;
    const dy = -(7 + k * 5) * Math.sin(Math.PI * t * 0.9);
    const sz = px * (1 - t * 0.7);
    s += `<div style="position:absolute;left:${x + dx - sz / 2}px;top:${y + dy - sz}px;width:${sz}px;height:${sz}px;background:#A78BFA;opacity:${1 - t}"></div>`;
  }
  return s;
}

export function speedlines(x, y, dir, t, px = 5) {
  if (t <= 0 || t >= 1) return '';
  let s = '';
  for (let i = 0; i < 4; i++) {
    const len = (3 + (i % 2) * 3) * px;
    const off = ((i * 23 + 11) % 60) - 30;
    s += `<div style="position:absolute;left:${x - dir * (38 + i * 11) - (dir > 0 ? len : 0)}px;top:${y - 42 + off}px;width:${len}px;height:${px}px;background:${CYAN};opacity:${(1 - t) * 0.75}"></div>`;
  }
  return s;
}
