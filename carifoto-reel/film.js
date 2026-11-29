// CariFoto 9:16 Reels Promo — Locked strictly to user's own voiceover timestamps (assets/user_voice.wav)
import { clamp, lerp, seg, ss, eio, eo, ei, back, hash } from '/core/lib.js';
import { CAPS, buildSubs } from './vo_times.js';

export const BPM = 120;
export const B = 60 / BPM;
export const DUR = 90.0;

let SEGS = [];
export const T = {};
export const EV = [];
export let SUBS = [];

const ev = (t, type, o = {}) => EV.push({ t: +t.toFixed(3), type, ...o });
const nrm = (s) => s.toLowerCase().replace(/[^a-z0-9@]/g, '');

// Find word timestamp directly inside user_words.json segments
export const W = (segIdx, word, n = 0) => {
  const ws = (SEGS[segIdx] && SEGS[segIdx].words) || [];
  let k = 0;
  for (const [w, a] of ws) {
    if (nrm(w) === nrm(word) && k++ === n) return Math.max(0, a);
  }
  throw new Error(`word "${word}" (#${n}) not in seg[${segIdx}]`);
};

const EASE = {
  eio,
  ss,
  eo,
  whip: (x) => {
    x = clamp(x);
    return x < 0.5 ? 16 * x ** 5 : 1 - (-2 * x + 2) ** 5 / 2;
  },
};

const CAM0 = [540, 960, 1.05];
let MOVES = [];
const cam = (t0, d, to, e = 'eio') => MOVES.push({ t0, d, to, e });

export function camAt(t) {
  let v = [CAM0[0], CAM0[1], Math.log(CAM0[2])];
  for (const m of MOVES) {
    if (t <= m.t0) break;
    const p = EASE[m.e]((t - m.t0) / m.d);
    v = [lerp(v[0], m.to[0], p), lerp(v[1], m.to[1], p), lerp(v[2], Math.log(m.to[2]), p)];
  }
  const drift = t >= T.wipeEnd + 0.4 ? 0 : 1;
  return [
    v[0] + drift * Math.sin(t * 0.7) * 1.1,
    v[1] + drift * Math.sin(t * 0.53 + 1.0) * 0.9,
    Math.max(1.0, Math.exp(v[2])),
  ];
}

// ───────── Mascot Actor (Lenso)
class Actor {
  constructor(px = 5.8) {
    this.px = px;
    this.segs = [];
    this.jumps = [];
  }
  add(s) { this.segs.push(s); return this; }
  stand(t0, t1, at, o = {}) { return this.add({ k: 'stand', t0, t1, at, ...o }); }
  walk(t0, t1, from, to, o = {}) {
    for (let t = t0 + 0.06; t < t1; t += 0.11) ev(t, 'step', { v: 0.45 });
    return this.add({ k: 'walk', t0, t1, from, to, ...o });
  }
  jump(t0, t1, from, to, h = 110, o = {}) {
    this.jumps.push({ t0, t1 });
    ev(Math.max(0, t0 - 0.02), 'jump', { d: t1 - t0 });
    ev(t1, 'land', { v: o.big ? 1.0 : 0.6 });
    return this.add({ k: 'jump', t0, t1, from, to, h, ...o });
  }
  hide(t0, t1) { return this.add({ k: 'hide', t0, t1 }); }
  seg(t) {
    let s = null;
    for (const x of this.segs) {
      if (x.t0 <= t && t < x.t1) return x;
      if (x.t0 <= t) s = x;
    }
    return s;
  }
  eval(t, A) {
    const s = this.seg(t);
    if (!s || s.k === 'hide') return null;
    const px = s.px || this.px;
    let pos, legs = 'stand', flip = s.flip || false, sq = 0, rot = 0, arms = 'down', eyes = 'n';
    const P = (f) => (typeof f === 'function' ? f(A, t) : f);

    if (s.k === 'stand') pos = P(s.at);
    if (s.k === 'walk') {
      const a = P(s.from), b = P(s.to);
      if (!a || !b) return null;
      const p = (s.ease || ss)(seg(t, s.t0, s.t1));
      pos = { x: lerp(a.x, b.x, p), y: lerp(a.y, b.y, p) };
      legs = Math.floor(t * 9) % 2 ? 'walkA' : 'walkB';
      flip = b.x < a.x;
    }
    if (s.k === 'jump') {
      const a = P(s.from), b = P(s.to);
      if (!a || !b) return null;
      const p = seg(t, s.t0, s.t1);
      const ap = Math.min(a.y, b.y) - s.h;
      const x = lerp(a.x, b.x, p);
      const cy = 2 * ap - (a.y + b.y) / 2;
      const y = (1 - p) ** 2 * a.y + 2 * (1 - p) * p * cy + p * p * b.y;
      pos = { x, y };
      legs = 'tuck';
      flip = b.x < a.x - 2 ? true : b.x > a.x + 2 ? false : flip;
      sq = p < 0.5 ? -0.22 * (1 - p * 2) : -0.12 * (p * 2 - 1);
      if (s.flipRot) rot = p * Math.PI * 2 * (b.x < a.x ? -1 : 1);
      arms = 'up';
    }
    if (!pos) return null;

    for (const j of this.jumps) {
      if (t >= j.t0 - 0.14 && t < j.t0) sq = Math.max(sq, 0.28 * ss(seg(t, j.t0 - 0.14, j.t0)));
      if (t >= j.t1 && t < j.t1 + 0.22) {
        const k = seg(t, j.t1, j.t1 + 0.22);
        sq = 0.34 * (1 - k) * Math.cos(k * 7);
      }
    }
    if (s.k === 'stand' && !s.still) {
      const bp = ((t % B) + B) % B;
      if (bp < 0.12) sq += 0.065 * Math.sin((bp / 0.12) * Math.PI);
    }
    const bl = Math.floor(t / 2.8);
    const bt = t - bl * 2.8 - hash(bl * 3.7 + this.px) * 1.8;
    if (bt > 0 && bt < 0.1) eyes = 'blink';
    if (s.eyes) {
      const e = typeof s.eyes === 'function' ? s.eyes(t, A) : s.eyes;
      if (e && !(eyes === 'blink' && (e === 'n' || e === 'l' || e === 'r'))) eyes = e;
    }
    if (s.arms) arms = typeof s.arms === 'function' ? s.arms(t) : s.arms;
    if (s.legs) legs = s.legs;
    if (s.sq) sq += s.sq(t);

    const x = Math.round(pos.x / (px / 2)) * (px / 2);
    return {
      x,
      y: pos.y,
      px,
      flip,
      sq,
      rot,
      legs,
      arms,
      eyes,
      op: s.op ? s.op(t) : 1,
      shadow: s.k === 'jump' ? 0 : 1,
    };
  }
}

// ───────── Cursor
class Cursor {
  constructor() { this.pts = []; this.clicks = []; }
  at(t, pos, o = {}) { this.pts.push({ t, pos, ...o }); return this; }
  click(t, double = false) {
    this.clicks.push(t);
    ev(t, 'click');
    if (double) { this.clicks.push(t + 0.16); ev(t + 0.16, 'click'); }
    return this;
  }
  eval(t, A) {
    if (!this.pts.length || t < this.pts[0].t) return null;
    const P = (f) => (typeof f === 'function' ? f(A) : f);
    let a = this.pts[0], b = this.pts[this.pts.length - 1];
    for (let i = 0; i < this.pts.length - 1; i++) {
      if (t >= this.pts[i].t && t <= this.pts[i + 1].t) { a = this.pts[i]; b = this.pts[i + 1]; break; }
    }
    if (t >= this.pts[this.pts.length - 1].t) a = b = this.pts[this.pts.length - 1];
    const pa = P(a.pos), pb = P(b.pos);
    if (!pa || !pb) return null;
    const d = Math.max(0.001, b.t - a.t);
    const u = ss(clamp((t - a.t) / d));
    const x = lerp(pa.x, pb.x, u), y = lerp(pa.y, pb.y, u);
    const dt = 0.016, u2 = ss(clamp((t - dt - a.t) / d));
    const sp = Math.hypot(x - lerp(pa.x, pb.x, u2), y - lerp(pa.y, pb.y, u2)) / dt;

    let sc = 1, ring = 0;
    for (const ct of this.clicks) {
      if (t >= ct - 0.06 && t < ct + 0.12) sc = 1 - 0.22 * Math.sin(seg(t, ct - 0.06, ct + 0.12) * Math.PI);
      if (t >= ct && t < ct + 0.45) ring = seg(t, ct, ct + 0.45);
    }
    const op = b.hide ? 0 : (a.op ?? 1);
    return { x, y, sc, ring, sp, op };
  }
}

let LENSO, CUR;
let WIPES = [];

export function build(userWords) {
  SEGS = userWords;
  EV.length = 0;
  MOVES = [];

  // Exact action timings derived directly from user_words.json!
  T.chaosFreeze = 7.75;                         // right after "fotografernya?" (7.62) during laugh/breath
  T.tenang      = W(1, 'Tenang,');              // 8.78
  T.carifoto    = W(1, 'cari');                 // 12.52
  T.wipe1       = 17.65;                        // between ".tikapp." (17.60) and "Cara" (18.16)
  T.bukaSitus   = W(2, 'buka');                 // 20.30
  T.ciwidey     = W(3, 'chewy');                // 25.74
  T.tanggal     = W(3, 'tanggal');              // 28.30
  T.cariSesi    = W(4, 'Nanti,') + 0.45;        // 29.49
  T.cardsIn     = W(4, 'semua');                // 30.18
  T.wipe2       = 35.35;                        // between "muncul." (35.38) and "Tinggal" (35.98)
  T.tapBuka     = W(5, 'klik');                 // 36.48
  T.tapCariFoto = W(5, 'cari');                 // 39.46
  T.openSelect  = W(6, 'jenis');                // 43.58
  T.pickAerox   = W(7, 'eroks,');               // 46.18
  T.submitCari  = W(7, 'tekan') + 0.25;         // 47.55
  T.sekejap     = W(8, 'sekejap,') - 0.30;      // 49.06 ("Dalam sekejap!")
  T.tapPhoto    = W(8, 'terkumpul') + 0.15;     // 52.47
  T.detailIn    = 53.05;
  T.litMotor    = W(9, 'detail');               // 53.96
  T.litWarna    = W(9, 'warna');                // 54.38
  T.litJaket    = W(9, 'warna', 1);             // 55.42
  T.litExif     = W(9, 'jam');                  // 56.44
  T.panWaBtn    = W(10, 'kirim');               // 60.20
  T.closeModal  = 61.55;
  T.tapPilih    = W(11, 'pilih');               // 64.96
  T.check1      = W(12, 'centang');             // 67.18
  T.check2      = W(12, 'terbaikmu,');          // 68.02
  T.tapKirimWa  = W(12, 'kirim');               // 69.20
  T.dialogOpen  = 70.35;
  T.tapBukaWa   = W(13, 'diarahkan');           // 71.98
  T.wipe3       = 72.10;                        // wipes directly into WhatsApp on "chat WhatsApp"
  T.waIn        = 72.75;
  T.waSend      = W(15, 'kirim');               // 77.42
  T.waReply     = W(15, 'HD');                  // 79.12
  T.wipeEnd     = 81.10;                        // right after "dikirimkan." (80.90)
  T.endCard     = 81.45;
  T.sloganShow  = 85.75;                        // right after ".tikapp." (86.20), holds 4.25s to 90.00!

  // ───────── Sound Events
  for (let i = 0; i < 6; i++) ev(0.45 + i * 0.45, 'pop', { p: i });
  ev(T.chaosFreeze, 'freeze');
  ev(T.tenang, 'hit');
  ev(T.tenang + 0.05, 'morph');
  ev(T.carifoto, 'sparkle');
  ev(T.wipe1, 'wipe');
  ev(T.bukaSitus, 'whoosh', { d: 0.35 });
  ev(T.ciwidey, 'pop');
  ev(T.tanggal, 'pop');
  ev(T.cariSesi, 'click');
  ev(T.cardsIn + 0.15, 'tick');
  ev(T.cardsIn + 0.45, 'tick');
  ev(T.cardsIn + 0.75, 'tick');
  ev(T.wipe2, 'wipe');
  ev(T.tapBuka, 'pane');
  ev(T.tapCariFoto, 'pop');
  ev(T.openSelect, 'pop');
  ev(T.pickAerox, 'tick');
  ev(T.submitCari, 'riser');
  ev(T.sekejap, 'reveal');
  ev(T.tapPhoto, 'shutter');
  ev(T.litWarna, 'chime', { i: 0 });
  ev(T.litJaket, 'chime', { i: 1 });
  ev(T.litExif, 'chime', { i: 2 });
  ev(T.tapPilih, 'pop');
  ev(T.check1, 'check', { i: 0 });
  ev(T.check2, 'check', { i: 1 });
  ev(T.tapKirimWa, 'pop');
  ev(T.wipe3, 'wipe');
  ev(T.waSend, 'send');
  ev(T.waReply, 'hd');
  ev(T.wipeEnd, 'wipe');
  ev(T.sloganShow, 'final');

  // ───────── Camera Choreography (1080×1920, zoom >= 1.0 always)
  cam(0.0, 0.8, [540, 820, 1.05], 'eo');
  cam(T.chaosFreeze, 0.75, [540, 800, 1.22], 'eio');
  cam(T.tenang, 0.65, [540, 860, 1.02], 'eo');
  cam(18.5, 0.9, [540, 740, 1.12], 'eio');
  cam(T.ciwidey - 0.7, 0.6, [555, 620, 1.16], 'eio');
  cam(T.tanggal - 0.7, 0.6, [525, 700, 1.16], 'eio');
  cam(T.cardsIn - 0.4, 0.8, [540, 930, 1.06], 'eio');
  cam(T.tapBuka - 0.3, 0.55, [510, 440, 1.18], 'whip');
  cam(T.tapCariFoto - 0.2, 0.6, [540, 560, 1.16], 'eio');
  cam(T.openSelect - 0.4, 0.5, [540, 820, 1.15], 'eio');
  cam(T.sekejap - 0.2, 0.65, [540, 880, 1.05], 'eo');
  cam(T.tapPhoto, 0.75, [540, 960, 1.03], 'eio');
  cam(T.panWaBtn - 0.5, 0.6, [540, 1080, 1.06], 'eio');
  cam(T.closeModal, 0.6, [485, 420, 1.18], 'whip');
  cam(T.check1 - 0.6, 0.65, [540, 900, 1.06], 'eio');
  cam(T.tapKirimWa - 0.3, 0.5, [510, 420, 1.16], 'eio');
  cam(T.dialogOpen, 0.5, [540, 840, 1.12], 'eio');
  cam(T.waIn, 0.6, [540, 1070, 1.04], 'eio');
  cam(T.waSend - 0.2, 0.6, [540, 1010, 1.04], 'eio');
  cam(T.wipeEnd, 0.6, [540, 960, 1.0], 'eo');

  // ───────── Mascot Lenso Choreography
  LENSO = new Actor(5.8);
  const anc = (key, fx = 0.5, fy = 0, dx = 0, dy = 0, fallback = { x: 540, y: 760 }) => (A) => {
    const p = A(key, fx, fy);
    return p ? { x: p.x + dx, y: p.y + dy } : fallback;
  };

  LENSO
    .stand(0.0, T.chaosFreeze, anc('search-empty', 0.85, 0, 0, 0, { x: 750, y: 760 }), {
      eyes: (t) => (Math.floor(t * 2.2) % 2 ? 'l' : 'r'),
      arms: 'down',
    })
    .stand(T.chaosFreeze, T.tenang, anc('ring-portal', 0.5, 0, 0, 0, { x: 540, y: 780 }), {
      eyes: 'wide',
      arms: 'tuck',
      op: (t) => clamp(seg(t, T.tenang - 0.15, T.tenang)),
    })
    .jump(T.tenang, T.tenang + 0.55, { x: 540, y: 760 }, anc('order-pill', 0.5, 0, 0, 0, { x: 760, y: 295 }), 130, { big: true, flipRot: true })
    .stand(T.tenang + 0.55, T.wipe1, anc('order-pill', 0.5, 0, 0, 0, { x: 760, y: 295 }), {
      eyes: 'happy',
      arms: (t) => (t < T.carifoto + 1.5 ? 'wave' : 'down'),
    })
    .hide(T.wipe1, T.wipe1 + 0.65)
    .stand(T.wipe1 + 0.65, T.ciwidey - 0.9, anc('filter-card', 0.84, 0, 0, 0, { x: 760, y: 425 }), {
      eyes: (t) => (t > 21.5 ? 'd' : 'n'),
      arms: 'down',
    })
    .jump(T.ciwidey - 0.9, T.ciwidey - 0.35, anc('filter-card', 0.84, 0, 0, 0, { x: 760, y: 425 }), anc('loc-ciwidey', 0.5, 0, 0, 0, { x: 650, y: 505 }), 100)
    .stand(T.ciwidey - 0.35, T.tanggal - 0.8, anc('loc-ciwidey', 0.5, 0, 0, 0, { x: 650, y: 505 }), { eyes: 'd', arms: 'point' })
    .jump(T.tanggal - 0.8, T.tanggal - 0.25, anc('loc-ciwidey', 0.5, 0, 0, 0, { x: 650, y: 505 }), anc('date-0', 0.5, 0, 0, 0, { x: 260, y: 635 }), 95)
    .stand(T.tanggal - 0.25, T.cardsIn - 0.2, anc('date-0', 0.5, 0, 0, 0, { x: 260, y: 635 }), { eyes: 'd', arms: 'down' })
    .jump(T.cardsIn - 0.2, T.cardsIn + 0.35, anc('date-0', 0.5, 0, 0, 0, { x: 260, y: 635 }), anc('sess-anh', 0.56, 0, 0, 0, { x: 540, y: 840 }), 120)
    .stand(T.cardsIn + 0.35, T.wipe2, anc('sess-anh', 0.56, 0, 0, 0, { x: 540, y: 840 }), { eyes: 'happy', arms: 'up' })
    .hide(T.wipe2, T.wipe2 + 0.65)
    .stand(T.wipe2 + 0.65, T.tapCariFoto, anc('btn-cari-foto', 0.5, 0, 0, 0, { x: 520, y: 245 }), { eyes: 'd', arms: 'down' })
    .stand(T.tapCariFoto, T.openSelect, anc('filter-drawer', 0.88, 0, 0, 0, { x: 820, y: 315 }), { eyes: 'd', arms: 'point' })
    .stand(T.openSelect, T.submitCari + 0.25, anc('picker-box', 0.82, 0, 0, 0, { x: 740, y: 550 }), { eyes: 'd', arms: 'down' })
    .jump(T.submitCari + 0.25, T.sekejap, anc('picker-box', 0.82, 0, 0, 0, { x: 740, y: 550 }), anc('result-banner', 0.85, 0, 0, 0, { x: 760, y: 325 }), 110, { big: true })
    .stand(T.sekejap, T.tapPhoto, anc('result-banner', 0.85, 0, 0, 0, { x: 760, y: 325 }), { eyes: 'wide', arms: 'up' })
    .jump(T.tapPhoto, T.detailIn + 0.2, anc('result-banner', 0.85, 0, 0, 0, { x: 760, y: 325 }), anc('detail-card', 0.16, 0, 0, 0, { x: 240, y: 970 }), 95)
    .stand(T.detailIn + 0.2, T.litWarna, anc('detail-card', 0.16, 0, 0, 0, { x: 240, y: 970 }), { eyes: 'd', arms: 'point' })
    .walk(T.litWarna, T.litJaket, anc('detail-card', 0.16, 0, 0, 0, { x: 240, y: 970 }), anc('detail-card', 0.52, 0, 0, 0, { x: 540, y: 970 }))
    .stand(T.litJaket, T.litExif, anc('detail-card', 0.52, 0, 0, 0, { x: 540, y: 970 }), { eyes: 'd', arms: 'point' })
    .walk(T.litExif, T.panWaBtn, anc('detail-card', 0.52, 0, 0, 0, { x: 540, y: 970 }), anc('badge-exif', 0.5, 0, 0, 0, { x: 780, y: 985 }))
    .stand(T.panWaBtn, T.closeModal, anc('badge-exif', 0.5, 0, 0, 0, { x: 780, y: 985 }), { eyes: 'd', arms: 'point' })
    .jump(T.closeModal, T.closeModal + 0.55, anc('badge-exif', 0.5, 0, 0, 0, { x: 780, y: 985 }), anc('btn-pilih-banyak', 0.5, 0, 0, 0, { x: 310, y: 245 }), 120)
    .stand(T.closeModal + 0.55, T.check1, anc('btn-pilih-banyak', 0.5, 0, 0, 0, { x: 310, y: 245 }), { eyes: 'd', arms: 'point' })
    .jump(T.check1, T.check1 + 0.45, anc('btn-pilih-banyak', 0.5, 0, 0, 0, { x: 310, y: 245 }), anc('photo-0', 0.3, 0, 0, 0, { x: 260, y: 580 }), 95)
    .jump(T.check2 - 0.1, T.check2 + 0.35, anc('photo-0', 0.3, 0, 0, 0, { x: 260, y: 580 }), anc('photo-1', 0.3, 0, 0, 0, { x: 660, y: 580 }), 95)
    .stand(T.check2 + 0.35, T.wipe3, anc('photo-1', 0.3, 0, 0, 0, { x: 660, y: 580 }), { eyes: 'happy', arms: 'up' })
    .hide(T.wipe3, T.wipe3 + 0.65)
    .stand(T.wipe3 + 0.65, T.waSend, anc('wa-draft', 0.75, 0, 0, 0, { x: 660, y: 1470 }), { eyes: 'd', arms: 'down' })
    .jump(T.waSend, T.waSend + 0.5, anc('wa-draft', 0.75, 0, 0, 0, { x: 660, y: 1470 }), anc('wa-draft', 0.25, 0, 0, 0, { x: 260, y: 1470 }), 100)
    .stand(T.waSend + 0.5, T.wipeEnd, anc('wa-draft', 0.25, 0, 0, 0, { x: 260, y: 1470 }), { eyes: 'happy', arms: 'up' })
    .hide(T.wipeEnd, T.wipeEnd + 0.7)
    .jump(T.wipeEnd + 0.7, T.wipeEnd + 1.25, { x: 540, y: 120 }, anc('end-ring', 0.5, 0.04, 0, 12, { x: 540, y: 290 }), 80, { big: true })
    .stand(T.wipeEnd + 1.25, DUR, anc('end-ring', 0.5, 0.04, 0, 12, { x: 540, y: 290 }), {
      eyes: 'happy',
      arms: (t) => (t > T.sloganShow ? 'wave' : 'up'),
    });

  // ───────── Cursor Choreography
  CUR = new Cursor();
  CUR
    .at(0.5, anc('search-empty', 0.5, 0.5, 0, 0, { x: 540, y: 800 }))
    .at(4.0, anc('tag-2', 0.5, 0.5, 0, 0, { x: 250, y: 580 }))
    .at(T.chaosFreeze - 0.1, anc('ring-portal', 0.5, 0.5, 0, 0, { x: 540, y: 800 }), { hide: true })
    .at(21.8, anc('loc-wates', 0.5, 0.5, 0, 0, { x: 240, y: 530 }))
    .at(T.ciwidey - 0.4, anc('loc-ciwidey', 0.5, 0.5, 0, 0, { x: 640, y: 530 }))
    .click(T.ciwidey)
    .at(T.tanggal - 0.4, anc('date-0', 0.5, 0.5, 0, 0, { x: 250, y: 660 }))
    .click(T.tanggal)
    .at(T.cariSesi - 0.35, anc('btn-cari-sesi', 0.5, 0.5, 0, 0, { x: 540, y: 780 }))
    .click(T.cariSesi)
    .at(T.tapBuka - 0.35, anc('buka-tks', 0.5, 0.5, 0, 0, { x: 800, y: 1120 }))
    .click(T.tapBuka)
    .at(T.tapCariFoto - 0.4, anc('btn-cari-foto', 0.5, 0.5, 0, 0, { x: 520, y: 270 }))
    .click(T.tapCariFoto)
    .at(T.openSelect - 0.35, anc('select-model', 0.5, 0.5, 0, 0, { x: 540, y: 510 }))
    .click(T.openSelect)
    .at(T.pickAerox - 0.35, anc('opt-aerox', 0.5, 0.5, 0, 0, { x: 540, y: 740 }))
    .click(T.pickAerox)
    .at(T.submitCari - 0.35, anc('btn-submit-cari', 0.5, 0.5, 0, 0, { x: 760, y: 800 }))
    .click(T.submitCari)
    .at(T.tapPhoto - 0.35, anc('photo-1', 0.5, 0.5, 0, 0, { x: 710, y: 790 }))
    .click(T.tapPhoto)
    .at(T.panWaBtn, anc('btn-single-wa', 0.5, 0.5, 0, 0, { x: 540, y: 1320 }))
    .at(T.closeModal - 0.2, anc('btn-modal-close', 0.5, 0.5, 0, 0, { x: 860, y: 280 }))
    .click(T.closeModal)
    .at(T.tapPilih - 0.35, anc('btn-pilih-banyak', 0.5, 0.5, 0, 0, { x: 310, y: 270 }))
    .click(T.tapPilih)
    .at(T.check1 - 0.3, anc('photo-0', 0.5, 0.5, 0, 0, { x: 340, y: 790 }))
    .click(T.check1)
    .at(T.check2 - 0.25, anc('photo-1', 0.5, 0.5, 0, 0, { x: 710, y: 790 }))
    .click(T.check2)
    .at(T.tapKirimWa - 0.3, anc('btn-kirim-wa-bar', 0.5, 0.5, 0, 0, { x: 540, y: 270 }))
    .click(T.tapKirimWa)
    .at(T.tapBukaWa - 0.3, anc('btn-buka-wa', 0.5, 0.5, 0, 0, { x: 710, y: 880 }))
    .click(T.tapBukaWa)
    .at(T.waSend - 0.3, anc('wa-send-btn', 0.5, 0.5, 0, 0, { x: 860, y: 1470 }))
    .click(T.waSend)
    .at(T.wipeEnd, { x: 540, y: 960 }, { hide: true });

  const built = buildSubs();
  SUBS = built.subs;

  WIPES = [
    { t0: T.wipe1, dur: 0.70, no: '01', nm: 'Pilih Lokasi & Tanggal' },
    { t0: T.wipe2, dur: 0.70, no: '02', nm: 'Filter Motor Aerox' },
    { t0: T.wipe3, dur: 0.68, no: '03', nm: 'Chat WhatsApp Otomatis' },
    { t0: T.wipeEnd, dur: 0.72, no: 'CARIFOTO', nm: 'cari-foto.vercel.app' },
  ];
}

export function frame(t) {
  const camPos = camAt(t);
  let state;

  if (t < T.tenang) {
    const col = t >= T.chaosFreeze ? eio(seg(t, T.chaosFreeze, T.tenang - 0.05)) : 0;
    const ringSize = t >= T.chaosFreeze ? lerp(180, 320, eo(seg(t, T.chaosFreeze, T.tenang))) : 0;
    state = {
      scene: 'chaos',
      url: 'google.com',
      tagPop: clamp(seg(t, 0.2, 2.2)),
      collapse: col,
      ringSize,
      ringOp: t >= T.chaosFreeze ? 1 : 0,
    };
  } else if (t < T.wipe2 + 0.35) {
    const loc = t >= T.ciwidey ? 'Ciwidey' : '';
    const date = t >= T.tanggal ? '2026-11-29' : '';
    const showSessions = t >= T.cariSesi + 0.08;
    const sessVisible = !showSessions ? 0 : t < T.cardsIn + 0.3 ? 1 : t < T.cardsIn + 0.6 ? 2 : 3;
    const scrollY = t >= T.cardsIn ? lerp(0, 120, eio(seg(t, T.cardsIn, T.cardsIn + 0.8))) : 0;
    state = {
      scene: 'home',
      url: 'cari-foto.vercel.app',
      loadBar: t < T.tenang + 1.4 ? seg(t, T.tenang, T.tenang + 1.3) : 1,
      loc,
      date,
      showSessions,
      sessVisible,
      hlSession: t >= T.tapBuka - 0.25 ? 'tks' : '',
      scrollY,
    };
  } else if (t < T.wipe3 + 0.34) {
    const searchOpen = t >= T.tapCariFoto && t < T.sekejap - 0.12;
    const searching = t >= T.submitCari && t < T.sekejap - 0.12;
    const pickerOpen = t >= T.openSelect && t < T.pickAerox + 0.35;
    const filtered = t >= T.sekejap - 0.05;
    const modalOpen = t >= T.tapPhoto && t < T.closeModal;
    const multi = t >= T.tapPilih;
    const checked = [];
    if (t >= T.check1) checked.push('p0');
    if (t >= T.check2) checked.push('p1');
    const confirmWa = t >= T.dialogOpen;

    let detailLit = '';
    if (t >= T.litExif) detailLit = 'exif';
    else if (t >= T.litJaket) detailLit = 'jaket';
    else if (t >= T.litWarna) detailLit = 'warna';
    else if (t >= T.litMotor) detailLit = 'motor';

    let gridCount = 0;
    if (filtered) {
      if (t < T.sekejap + 0.18) gridCount = 1;
      else if (t < T.sekejap + 0.34) gridCount = 2;
      else if (t < T.sekejap + 0.50) gridCount = 3;
      else gridCount = 4;
    }

    state = {
      scene: 'session',
      url: 'cari-foto.vercel.app/session/111',
      searchOpen,
      searching,
      hlModel: t >= T.openSelect - 0.2 && t < T.pickAerox + 0.4,
      bikeModel: t >= T.pickAerox ? 'Aerox' : '',
      pickerOpen,
      pickerPick: t >= T.pickAerox ? 'Aerox' : 'Semua Model Motor',
      filtered,
      countDisplay: filtered ? Math.round(lerp(1, 59, eo(seg(t, T.sekejap - 0.05, T.sekejap + 0.55)))) : 0,
      gridCount,
      modalOpen,
      detailLit,
      modalScroll: t >= T.panWaBtn - 0.2 ? lerp(0, 95, eio(seg(t, T.panWaBtn - 0.2, T.panWaBtn + 0.4))) : 0,
      multi,
      hlPilihBanyak: t >= T.tapPilih - 0.25 && t < T.tapPilih,
      checked,
      confirmWa,
    };
  } else if (t < T.wipeEnd + 0.36) {
    state = {
      scene: 'whatsapp',
      url: 'wa.me/6282120258401',
      waSent: t >= T.waSend,
      waReply: t >= T.waReply,
    };
  } else {
    state = {
      scene: 'endcard',
      logoSc: lerp(0.92, 1.0, eo(seg(t, T.wipeEnd + 0.36, T.wipeEnd + 1.05))),
      logoOp: clamp(seg(t, T.wipeEnd + 0.35, T.wipeEnd + 0.65)),
      sloganOp: clamp(seg(t, T.sloganShow - 0.15, T.sloganShow + 0.35)),
      sloganY: lerp(24, 0, eo(seg(t, T.sloganShow - 0.15, T.sloganShow + 0.35))),
    };
  }

  let chap = null;
  if (t >= T.wipe1 + 0.65 && t < T.wipe2) chap = { no: '01', nm: 'PILIH LOKASI & TANGGAL', op: clamp(seg(t, T.wipe1 + 0.65, T.wipe1 + 1.0)) };
  else if (t >= T.wipe2 + 0.65 && t < T.detailIn) chap = { no: '02', nm: 'FILTER AEROX', op: 1 };
  else if (t >= T.detailIn && t < T.tapPilih) chap = { no: '03', nm: 'DETAIL & TEBUS WA', op: 1 };
  else if (t >= T.tapPilih && t < T.wipeEnd) chap = { no: '04', nm: 'PILIH BANYAK & KIRIM WA', op: 1 };

  let tapHud = null;
  const tapWindows = [
    [T.ciwidey - 0.1, T.ciwidey + 1.4, 'TAP · Ciwidey'],
    [T.tanggal - 0.1, T.tanggal + 1.4, 'TAP · 2026-11-29'],
    [T.pickAerox - 0.1, T.submitCari + 1.1, 'FILTER · Aerox'],
    [T.tapPilih - 0.1, T.check2 + 1.2, 'SELECT · 2 Foto'],
    [T.waSend - 0.1, T.waSend + 1.5, 'KIRIM · WhatsApp ✓✓'],
  ];
  for (const [a, b, label] of tapWindows) {
    if (t >= a && t <= b) {
      const op = Math.min(clamp(seg(t, a, a + 0.18)), clamp(seg(t, b, b - 0.22)));
      tapHud = { label, op };
      break;
    }
  }

  let spot = null;
  if (t >= T.detailIn && t < T.panWaBtn) {
    const op = Math.min(clamp(seg(t, T.detailIn, T.detailIn + 0.35)), clamp(seg(t, T.panWaBtn, T.panWaBtn - 0.3)));
    spot = { key: 'detail-card', op };
  }

  let cap = null;
  for (const c of CAPS) {
    if (t >= c.t0 && t <= c.t1) {
      const op = Math.min(clamp(seg(t, c.t0, c.t0 + 0.15)), clamp(seg(t, c.t1, c.t1 - 0.15)));
      const y = lerp(10, 0, eo(seg(t, c.t0, c.t0 + 0.18)));
      cap = { text: c.text, op, y };
      break;
    }
  }

  let wipe = null;
  for (const w of WIPES) {
    if (t >= w.t0 && t <= w.t0 + w.dur) {
      wipe = { ...w, p: seg(t, w.t0, w.t0 + w.dur) };
      break;
    }
  }

  const flash = t >= T.tenang && t < T.tenang + 0.16 ? 0.45 * (1 - seg(t, T.tenang, T.tenang + 0.16)) : 0;

  return {
    state,
    cam: camPos,
    actor: LENSO,
    cursor: CUR,
    hud: { chap, tapHud, spot, cap, wipe, flash },
  };
}
