import { clamp, eo, seg, hash } from '/core/lib.js';
import { renderWorld } from './ui.js';
import * as LN from './lenso.js';
import * as FM from './film.js';

const Q = new URLSearchParams(location.search);
const NOSUBS = Q.has('nosubs');

const worldEl = document.getElementById('world');
const sprEl = document.getElementById('spr');
const hudEl = document.getElementById('hud');
const mbg = document.getElementById('mbg');
const mbw = document.getElementById('mbw');

const userWords = await (await fetch('voices/user_words.json')).json();

FM.build(userWords);

window.DUR = FM.DUR;
window.EV = FM.EV.slice().sort((a, b) => a.t - b.t);
window.SUBS = FM.SUBS;
window.T = FM.T;

const W_PX = 1080;
const H_PX = 1920;
const tf = ([cx, cy, z]) => `translate(${W_PX / 2}px,${H_PX / 2}px) scale(${z}) translate(${-cx}px,${-cy}px)`;

function cursorSvg(x, y, sc, op, z) {
  const s = (1.75 * sc) / z;
  return `<svg style="position:absolute;left:${x - 2 * s}px;top:${y - 2 * s}px;opacity:${op};filter:drop-shadow(0 ${2 / z}px ${4 / z}px rgba(0,0,0,.45))" width="${22 * s}" height="${30 * s}" viewBox="0 0 22 30"><path d="M2 2 L2 24 L7.5 18.5 L11 27 L15 25.2 L11.6 17 L19 17 Z" fill="#FFFFFF" stroke="#0B1120" stroke-width="2" stroke-linejoin="round"/></svg>`;
}

function renderSprites(F, t, A, z) {
  const T = FM.T;
  let h = '';
  const c = F.actor.eval(t, A);
  if (c) {
    h += LN.sprite(c);
    for (const j of F.actor.jumps) {
      if (t >= j.t1 && t < j.t1 + 0.4) {
        const L = F.actor.eval(j.t1 + 0.001, A);
        if (L) h += LN.dust(L.x, L.y, seg(t, j.t1, j.t1 + 0.4), Math.max(3, L.px * 0.7), 6, j.t1 * 10);
      }
    }
    const top = c.y - c.px * 14;
    if (t >= 1.0 && t < T.chaosFreeze) {
      h += LN.QMARK(c.x - 14, top - 44, 4.5, 0.95);
    }
    if (t >= T.tenang && t < T.tenang + 0.9) {
      const k = seg(t, T.tenang, T.tenang + 0.9);
      h += LN.BANG(c.x + 28, top - 36, 4.5, 1 - k * k);
    }
    if (t >= T.sekejap && t < T.sekejap + 0.9) {
      const k = seg(t, T.sekejap, T.sekejap + 0.9);
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        h += LN.SPARK(c.x + Math.cos(a) * (35 + k * 65), c.y - 40 + Math.sin(a) * (30 + k * 55), 4.5, i % 2 ? '#22D3EE' : '#A78BFA', 1 - k);
      }
    }
    if (t >= T.check1 && t < T.check1 + 0.7) {
      h += LN.CHECK(c.x + 30, top - 28, 4.5, 1 - seg(t, T.check1 + 0.4, T.check1 + 0.7));
    }
    if (t >= T.check2 && t < T.check2 + 0.7) {
      h += LN.CHECK(c.x + 30, top - 28, 4.5, 1 - seg(t, T.check2 + 0.4, T.check2 + 0.7));
    }
    if (t >= T.waReply && t < T.waReply + 1.2) {
      h += LN.CAMERA(c.x - 16, top - 44, 5, 1 - seg(t, T.waReply + 0.9, T.waReply + 1.2));
    }
  }

  const cu = F.cursor.eval(t, A);
  if (cu && cu.op > 0) {
    if (cu.sp > 900) {
      for (let i = 1; i <= 4; i++) {
        const g = F.cursor.eval(t - i * 0.012, A);
        if (g) h += cursorSvg(g.x, g.y, 1, (cu.op * 0.18 * (5 - i)) / 4, z);
      }
    }
    if (cu.ring > 0) {
      h += `<div class="ring" style="left:${cu.x - 28 * cu.ring - 4}px;top:${cu.y - 28 * cu.ring - 4}px;width:${56 * cu.ring + 8}px;height:${56 * cu.ring + 8}px;opacity:${(1 - cu.ring) * 0.85};border-width:${3.5 / z}px"></div>`;
    }
    h += cursorSvg(cu.x, cu.y, cu.sc, cu.op, z);
  }
  return h;
}

function drawWipe(W) {
  const S = 90, cols = 12, rows = 22, p = W.p;
  const pal = ['#7B4FE0', '#6338C7', '#0EA5E9'];
  let s = '<div class="wipe">';
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const d = (c / cols) * 0.35 + ((rows - r) / rows) * 0.35 + hash(c * 13.1 + r * 7.7) * 0.12;
      const a = clamp((p / 0.42 - d) / 0.18);
      const b = clamp(((p - 0.54) / 0.42 - d) / 0.18);
      const k = a * (1 - b);
      if (k <= 0) continue;
      const sz = S * k;
      s += `<b style="left:${c * S + (S - sz) / 2}px;top:${r * S + (S - sz) / 2}px;width:${sz + 1}px;height:${sz + 1}px;background:${pal[Math.floor(hash(c * 3.7 + r * 11.3) * 3)]}"></b>`;
    }
  }
  const lo = clamp(Math.min((p - 0.25) / 0.12, (0.82 - p) / 0.1));
  if (lo > 0) {
    s += `<div class="wlabel" style="opacity:${lo};transform:translateY(calc(-50% + ${(1 - lo) * 18}px))"><div class="no">${W.no}</div><div class="nm">${W.nm}</div></div>`;
  }
  return s + '</div>';
}

function renderHud(F, t, A, z, cx, cy) {
  const H = F.hud;
  let h = '';
  const scr = (p) => ({ x: (p.x - cx) * z + W_PX / 2, y: (p.y - cy) * z + H_PX / 2 });

  if (H.spot) {
    const p = A(H.spot.key, 0.5, 0.5);
    if (p) {
      const s = scr(p);
      const rx = p.w * z * 0.65 + 40;
      const ry = p.h * z * 0.72 + 40;
      h += `<div class="spot" style="opacity:${H.spot.op};background:radial-gradient(ellipse ${rx}px ${ry}px at ${s.x}px ${s.y}px, transparent 62%, rgba(5,6,14,0.72) 100%)"></div>`;
    }
  }
  if (H.flash > 0) h += `<div class="flash" style="opacity:${H.flash}"></div>`;
  if (H.chap && !H.wipe) h += `<div class="chap" style="opacity:${H.chap.op}"><b>${H.chap.no}</b><span>${H.chap.nm}</span></div>`;
  if (H.tapHud && !H.wipe) h += `<div class="tap-hud" style="opacity:${H.tapHud.op}">${H.tapHud.label}</div>`;
  if (H.cap && !NOSUBS) h += `<div class="cap" style="opacity:${H.cap.op};transform:translate(-50%,${H.cap.y}px)">${H.cap.text.replace(/\{([^}]*)\}/g, '<em>$1</em>')}</div>`;
  if (H.wipe) h += drawWipe(H.wipe);
  if (t < 0.35) h += `<div class="fade" style="opacity:${1 - eo(t / 0.35)}"></div>`;
  if (t > FM.DUR - 0.5) h += `<div class="fade" style="opacity:${seg(t, FM.DUR - 0.5, FM.DUR)}"></div>`;
  hudEl.innerHTML = h;
}

function makeAnchorLookup(cx, cy, z) {
  const cache = {};
  return (key, fx = 0.5, fy = 0) => {
    const el = cache[key] !== undefined ? cache[key] : (cache[key] = worldEl.querySelector(`[data-a="${key}"]`));
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return {
      x: (r.left + r.width * fx - W_PX / 2) / z + cx,
      y: (r.top + r.height * fy - H_PX / 2) / z + cy,
      w: r.width / z,
      h: r.height / z,
    };
  };
}

function render(t) {
  const F = FM.frame(t);
  const [cx, cy, z] = F.cam;

  worldEl.innerHTML = renderWorld(F.state);
  worldEl.style.transform = tf(F.cam);
  sprEl.style.transform = tf(F.cam);

  const [px, py] = FM.camAt(t - 1 / 30);
  const vx = (cx - px) * z;
  const vy = (cy - py) * z;
  const bx = Math.min(28, Math.max(0, Math.abs(vx) - 24) * 0.28);
  const by = Math.min(28, Math.max(0, Math.abs(vy) - 24) * 0.28);
  mbg.setAttribute('stdDeviation', `${bx.toFixed(2)} ${by.toFixed(2)}`);
  mbw.style.filter = bx > 0.6 || by > 0.6 ? 'url(#mb)' : '';

  const A = makeAnchorLookup(cx, cy, z);
  sprEl.innerHTML = renderSprites(F, t, A, z);
  renderHud(F, t, A, z, cx, cy);
}

window.render = render;

window.TEXTS = (t) => {
  render(t);
  const items = [];
  const checkIds = [
    ['chaos-title', false, null],
    ['brand-hd', false, null],
    ['result-banner', false, 'Ditemukan 59 foto di seluruh sesi ini'],
    ['badge-exif', false, null],
    ['badge-motor', false, null],
    ['badge-warna', false, null],
    ['badge-jaket', false, null],
    ['confirm-wa', true, null],
    ['end-slogan', false, null],
    ['end-url', false, null],
  ];
  for (const [id, pass, fixedText] of checkIds) {
    const el = worldEl.querySelector(`[data-a="${id}"]`);
    if (!el) continue;
    const r = el.getBoundingClientRect();
    if (r.width <= 0 || r.height <= 0) continue;
    const txt = fixedText || el.innerText.replace(/\s+/g, ' ').trim();
    if (!txt) continue;
    if (r.right < 0 || r.left > W_PX || r.bottom < 0 || r.top > H_PX) continue;
    items.push({
      id,
      text: txt,
      x0: Math.round(r.left),
      y0: Math.round(r.top),
      x1: Math.round(r.right),
      y1: Math.round(r.bottom),
      pass,
    });
  }
  return items;
};

await document.fonts.load('600 32px Inter');
await document.fonts.load('800 46px Jakarta');
await document.fonts.load('700 24px Mono');

// Preload images so first render is instant and deterministic
await Promise.all([
  'assets/carifoto-logo.jpg',
  'assets/whatsapp.png',
  'assets/photos/aerox_1.png',
  'assets/photos/aerox_2.png',
  'assets/photos/aerox_3.png',
  'assets/photos/aerox_4.png',
  'assets/photos/aerox_2_modal.png',
].map((src) => new Promise((res) => {
  const img = new Image();
  img.onload = img.onerror = res;
  img.src = src;
})));

render(+(Q.get('t') || 0));
window.READY = true;
