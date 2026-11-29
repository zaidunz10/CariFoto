// Crisp 9:16 code-redrawn UI views for CariFoto Reels promo.
export function renderWorld(S) {
  if (S.scene === 'endcard') {
    return endCardHtml(S);
  }
  return `
    <div id="wall"><div id="wall-grid"></div></div>
    <div class="phone">
      <div class="phone-inner">
        <div class="statusbar">
          <span>10.26</span>
          <span class="icons"><span>5G</span><span class="bat">88%</span></span>
        </div>
        <div class="chrome">
          <span style="font-size:28px;color:#D8D4E6">⌂</span>
          <div class="urlpill" data-a="url-bar">
            <span style="font-size:20px;color:#22D3EE">🔒</span>
            <span>${S.url || 'cari-foto.vercel.app'}</span>
            ${S.loadBar > 0 && S.loadBar < 1 ? `<div class="bar" style="width:${(S.loadBar * 100).toFixed(1)}%"></div>` : ''}
          </div>
          <span style="font-size:32px;color:#D8D4E6">+</span>
          <span class="tabbox">49</span>
          <span style="font-size:26px;color:#D8D4E6">⋮</span>
        </div>
        <div class="screen">
          ${screenHtml(S)}
        </div>
      </div>
    </div>
  `;
}

function screenHtml(S) {
  if (S.scene === 'chaos') return chaosHtml(S);
  if (S.scene === 'home') return homeHtml(S);
  if (S.scene === 'session') return sessionHtml(S);
  if (S.scene === 'whatsapp') return whatsappHtml(S);
  return '';
}

function chaosHtml(S) {
  const tags = [
    { txt: '@sunmori_ciwidey?', x: 65, y: 220, r: -6 },
    { txt: '@motret_bdg??', x: 510, y: 270, r: 5 },
    { txt: '@cornering_shoot?', x: 110, y: 420, r: 4 },
    { txt: '@akun_siapa_ya?', x: 470, y: 470, r: -5 },
    { txt: '@tukangfoto_07?', x: 80, y: 840, r: -4 },
    { txt: '@lupa_usernamenya', x: 440, y: 900, r: 6 },
  ];
  const k = S.collapse || 0;
  const tagHtml = tags.map((tg, i) => {
    const dx = (440 - (tg.x + 140)) * k;
    const dy = (640 - tg.y) * k;
    const sc = (1 - k * 0.85) * (S.tagPop ? Math.min(1, S.tagPop * 1.6 - i * 0.1) : 1);
    if (sc <= 0) return '';
    return `<div class="chaos-tag" data-a="tag-${i}" style="left:${tg.x}px;top:${tg.y}px;transform:translate(${dx}px,${dy}px) rotate(${tg.r * (1 - k)}deg) scale(${sc.toFixed(3)});opacity:${(1 - k).toFixed(3)}">${tg.txt}</div>`;
  }).join('');

  const ring = S.ringSize > 0
    ? `<div class="chaos-ring" data-a="ring-portal" style="width:${S.ringSize}px;height:${S.ringSize}px;opacity:${S.ringOp ?? 1}"></div>`
    : '';

  return `
    <div class="chaos">
      ${tagHtml}
      <div style="opacity:${(1 - k).toFixed(3)};transform:scale(${(1 - k * 0.35).toFixed(3)});display:flex;flex-direction:column;align-items:center">
        <div class="chaos-title" data-a="chaos-title" style="margin-bottom:136px">Habis Sunmori, cari foto ke siapa?</div>
        <div class="chaos-search" data-a="search-empty">
          <span>🔍</span>
          <span>@nama_akun_fotografer...</span>
        </div>
      </div>
      ${ring}
    </div>
  `;
}

function homeHtml(S) {
  const locs = [
    { key: 'wates', label: 'Wates Lembang ✨' },
    { key: 'puncak', label: 'Puncak Bogor' },
    { key: 'ciwidey', label: 'Ciwidey' },
    { key: 'lembang', label: 'Lembang' },
  ];
  const dates = ['2026-11-29', '2026-11-28', '2026-11-27'];
  const sessions = S.showSessions ? [
    { key: 'anh', loc: 'Ciwidey', date: 'Minggu, 29 November 2026', ig: '@anh_projectt' },
    { key: 'tks', loc: 'Ciwidey', date: 'Minggu, 29 November 2026', ig: '@tikushoot.id' },
    { key: 'dii', loc: 'Ciwidey', date: 'Minggu, 29 November 2026', ig: '@diishoot31' },
  ] : [];

  return `
    <div class="cf-page" style="padding-top:42px;transform:translateY(${-(S.scrollY || 0)}px)">
      <header class="cf-head">
        <div>
          <h1 class="cf-brand" data-a="brand-hd">CariFoto</h1>
          <p class="cf-sub">Temukan momen berkendaramu</p>
        </div>
        <div class="cf-order-pill" data-a="order-pill">🛒 Pesanan</div>
      </header>

      <section class="cf-card" data-a="filter-card">
        <div>
          <span class="cf-label">📍 Pilih Lokasi / Event</span>
          <div class="pills-row">
            ${locs.map((l) => `<div class="cf-pill ${S.loc === l.label ? 'on' : ''}" data-a="loc-${l.key}">${l.label}</div>`).join('')}
          </div>
        </div>

        <div>
          <span class="cf-label">📅 Pilih Tanggal Hunting</span>
          ${!S.loc
            ? `<p style="font-size:20px;color:#AAA1B8;padding:10px 0">Pilih Lokasi / Event terlebih dahulu</p>`
            : `<div class="pills-row">
                ${dates.map((d, i) => `<div class="cf-pill ${S.date === d ? 'on' : ''}" data-a="date-${i}">${d}</div>`).join('')}
              </div>`
          }
        </div>

        <div class="cf-btn-main" data-a="btn-cari-sesi">🔍 Cari Folder Sesi</div>
      </section>

      ${S.showSessions ? `
        <section style="display:flex;flex-direction:column;gap:16px">
          <div class="sess-head">
            <h2>Folder Sesi Fotografer</h2>
            <span style="font-size:19px;font-weight:700;color:#AAA1B8">Reset Filter</span>
          </div>
          <div class="sess-list">
            ${sessions.map((s, idx) => {
              const show = idx < (S.sessVisible ?? 3);
              if (!show) return '';
              const hl = S.hlSession === s.key;
              return `
                <div class="sess-card ${hl ? 'hl' : ''}" data-a="sess-${s.key}">
                  <div class="sess-left">
                    <span class="folder-ic">📁</span>
                    <div>
                      <div class="sess-loc">${s.loc}</div>
                      <div class="sess-date">📅 ${s.date}</div>
                      <div class="sess-meta">
                        <span class="sess-ig">${s.ig}</span>
                        <span style="color:#AAA1B8">•</span>
                        <span class="sess-wa"><img src="assets/whatsapp.png" style="width:22px;height:22px;object-fit:contain"> Whatsapp Fotografer</span>
                      </div>
                    </div>
                  </div>
                  <div class="buka-btn ${hl ? 'on' : ''}" data-a="buka-${s.key}">BUKA ›</div>
                </div>
              `;
            }).join('')}
          </div>
        </section>
      ` : ''}
    </div>
    <nav class="bottom-nav">
      <div class="bnav-item on"><span>🏠</span><span>Cari Foto</span></div>
      <div class="bnav-item"><span>🛒</span><span>Pesanan</span></div>
      <div class="bnav-item"><span>👤</span><span>Profil</span></div>
    </nav>
  `;
}

function sessionHtml(S) {
  const photos = [
    { id: 'p0', src: 'assets/photos/aerox_1.png', name: 'IMG_0262_tks.JPG' },
    { id: 'p1', src: 'assets/photos/aerox_2.png', name: 'IMG_0274_tks.JPG' },
    { id: 'p2', src: 'assets/photos/aerox_3.png', name: 'IMG_0397_tks.JPG' },
    { id: 'p3', src: 'assets/photos/aerox_4.png', name: 'IMG_0416_tks.JPG' },
  ];
  const checked = new Set(S.checked || []);

  return `
    <div style="display:flex;flex-direction:column;height:100%;position:relative">
      <header class="sess-topbar">
        <div class="tb-left">
          <span class="tb-back" data-a="btn-kembali">‹ Kembali</span>
          ${!S.multi ? `
            <span class="tb-btn ${S.hlPilihBanyak ? 'on' : ''}" data-a="btn-pilih-banyak">Pilih Banyak</span>
            <span class="tb-btn ${S.searchOpen || S.filtered ? 'on' : ''}" data-a="btn-cari-foto">🔎 Cari Foto ${S.filtered ? '1' : ''} ${S.searchOpen ? '▲' : '▼'}</span>
          ` : `
            <span class="tb-pill">${checked.size} dipilih</span>
            <span class="tb-btn">Pilih Semua</span>
            ${checked.size > 0 ? `<span class="tb-btn wa" data-a="btn-kirim-wa-bar">Kirim WA</span>` : ''}
            <span class="tb-btn">Batal</span>
          `}
        </div>
        ${!S.multi ? `<div class="tb-sesi"><span style="color:#7B4FE0">📁</span><span>Sesi</span></div>` : ''}
      </header>

      ${S.searchOpen ? `
        <div class="filter-drawer" data-a="filter-drawer">
          <div style="display:flex;justify-content:space-between;align-items:center">
            <span style="font-size:18px;color:#AAA1B8">Isi kolom filter, lalu tekan <strong style="color:#fff">Cari Foto</strong>.</span>
            <span style="font-size:19px;font-weight:700;color:#AAA1B8">Tutup ✕</span>
          </div>
          <div class="f-field">
            <label>Plat / Nomor Kendaraan</label>
            <div class="f-input ph">Contoh: D 5421, 437, atau D 437</div>
          </div>
          <div class="f-field">
            <label>Model Motor</label>
            <div class="f-input ${S.hlModel ? 'active' : ''}" data-a="select-model">
              <span>${S.bikeModel || 'Semua Model Motor'}</span>
              <span>⌄</span>
            </div>
          </div>
          <div class="f-field">
            <label>Warna Motor</label>
            <div class="f-input"><span>Semua Warna Motor</span><span>⌄</span></div>
          </div>
          <div class="f-field">
            <label>Warna Jaket</label>
            <div class="f-input"><span>Semua Warna Jaket</span><span>⌄</span></div>
          </div>
          <div class="f-actions">
            <span class="f-reset">Reset</span>
            <span class="f-submit" data-a="btn-submit-cari">${S.searching ? '⏳ Mencari Aerox...' : '🔎 Cari Foto'}</span>
          </div>
        </div>
      ` : ''}

      <div class="sess-body">
        ${!S.filtered && !S.searchOpen ? `
          <div class="banner-info" data-a="search-banner">
            <span>🏍️ Kamu bisa cari motor kamu di sini!</span>
            <span class="tb-btn on">Cari Sekarang</span>
          </div>
        ` : ''}

        ${S.filtered ? `
          <div class="banner-res" data-a="result-banner">
            <span>Ditemukan ${S.countDisplay ?? 59} foto di seluruh sesi ini</span>
            <span style="color:#7B4FE0">Ubah filter</span>
          </div>
        ` : ''}

        <div style="display:flex;flex-direction:column;gap:12px">
          <div style="font-size:18px;font-weight:700;color:#AAA1B8">PILIH SUB-FOLDER JAM EXIF:</div>
          <div class="exif-folder" data-a="exif-06"><span>📁 06.00 - 07.00</span><span style="color:#7B4FE0">BUKA ›</span></div>
          ${!S.filtered ? `
            <div class="exif-folder"><span>📁 07.00 - 08.00</span><span style="color:#7B4FE0">BUKA ›</span></div>
            <div class="exif-folder"><span>📁 08.00 - 09.00</span><span style="color:#7B4FE0">BUKA ›</span></div>
          ` : ''}
        </div>

        ${S.filtered ? `
          <div class="photo-grid">
            ${photos.map((p, idx) => {
              const show = idx < (S.gridCount ?? 4);
              if (!show) return '';
              const isSel = checked.has(p.id);
              return `
                <div class="pcard ${isSel ? 'sel' : ''}" data-a="photo-${idx}">
                  <img src="${p.src}">
                  ${isSel ? `<div class="chk">✓</div>` : ''}
                </div>
              `;
            }).join('')}
          </div>
        ` : ''}
      </div>

      ${S.pickerOpen ? `
        <div class="picker-overlay">
          <div class="picker-box" data-a="picker-box">
            ${['Semua Model Motor', 'ADV', 'Aerox', 'Beat', 'NMAX', 'Vario'].map((m) => {
              const on = S.pickerPick === m;
              return `
                <div class="picker-row ${on ? 'hl' : ''}" ${m === 'Aerox' ? 'data-a="opt-aerox"' : ''}>
                  <span>${m}</span>
                  <span class="radio ${on ? 'on' : ''}"></span>
                </div>
              `;
            }).join('')}
          </div>
        </div>
      ` : ''}

      ${S.modalOpen ? detailModalHtml(S) : ''}

      ${S.confirmWa ? `
        <div class="cdlg-bg">
          <div class="cdlg" data-a="confirm-wa">
            <h3>Lanjut ke WhatsApp Fotografer?</h3>
            <p>Akan membuka WhatsApp untuk memesan 2 foto terpilih dari sesi @tikushoot.id di Ciwidey.</p>
            <div class="cdlg-btns">
              <span class="cdlg-cancel">Batal</span>
              <span class="cdlg-ok" data-a="btn-buka-wa">Buka WhatsApp</span>
            </div>
          </div>
        </div>
      ` : ''}
    </div>
  `;
}

function detailModalHtml(S) {
  const lit = S.detailLit || '';
  return `
    <div class="modal" style="transform:translateY(${-(S.modalScroll || 0)}px)">
      <div class="modal-top">
        <div class="modal-title">
          <span>IMG_0274_tks.JPG</span>
          <span class="modal-count">2 / 59</span>
        </div>
        <div class="modal-close" data-a="btn-modal-close">✕</div>
      </div>

      <div class="modal-imgbox" data-a="modal-photo">
        <img src="assets/photos/aerox_2_modal.png">
      </div>

      <div class="detail-panel" data-a="detail-card">
        <div class="detail-hd">
          <span>Detail Foto & Kendaraan</span>
          <span class="exif-pill ${lit === 'exif' ? 'lit' : ''}" data-a="badge-exif">⏰ EXIF 06:41:31</span>
        </div>

        <div class="detail-grid">
          <div class="dbox ${lit === 'plat' ? 'lit' : ''}" data-a="badge-plat">
            <small>🪪 Plat Nomor</small>
            <b>Belum terdeteksi</b>
          </div>
          <div class="dbox ${lit === 'motor' ? 'lit' : ''}" data-a="badge-motor">
            <small>🏍️ Motor / Kendaraan</small>
            <b>Aerox</b>
          </div>
          <div class="dbox ${lit === 'warna' ? 'lit' : ''}" data-a="badge-warna">
            <small>🎨 Warna Motor</small>
            <b>Abu-abu</b>
          </div>
          <div class="dbox ${lit === 'jaket' ? 'lit' : ''}" data-a="badge-jaket">
            <small>🧥 Baju / Jaket</small>
            <b>Hitam</b>
          </div>
        </div>

        <div class="wa-btn-big" data-a="btn-single-wa">Kirim ke WhatsApp 💬</div>
        <div class="hd-btn-big">Unduh Foto HD ↓</div>
      </div>
    </div>
  `;
}

function whatsappHtml(S) {
  const msgHtml = `
    Halo kak <b>@tikushoot.id</b>! 💬<br><br>
    Saya mau pesan/beli foto jepretan di:<br>
    📍 Lokasi: <b>Ciwidey</b><br>
    📅 Hari &amp; Tanggal: <b>Minggu, 29 November 2026</b><br><br>
    📄 Daftar Foto (2 foto):<br>
    <b>1. IMG_0262_tks.JPG</b><br>
    <b>2. IMG_0274_tks.JPG</b>
  `;

  return `
    <div class="wa-screen">
      <div class="wa-hd" data-a="wa-header">
        <span style="font-size:28px;color:#E9EDEF">←</span>
        <div class="wa-av">TK</div>
        <div>
          <div class="wa-name">@tikushoot.id</div>
          <div class="wa-sub">Fotografer Sunmori • Online</div>
        </div>
      </div>

      <div class="wa-body">
        <div class="wa-day">Hari ini</div>

        ${S.waSent ? `
          <div class="wa-bubble-out" data-a="wa-msg-out">
            ${msgHtml}
            <div class="time">10.26 ✓✓</div>
          </div>
        ` : ''}

        ${S.waReply ? `
          <div class="wa-bubble-in" data-a="wa-msg-in" style="width:620px;padding:16px">
            <div style="display:flex;flex-direction:column;gap:10px">
              <div style="display:flex;align-items:center;gap:14px;background:#162026;border:1.5px solid rgba(34,211,238,0.4);border-radius:14px;padding:14px 16px">
                <div style="width:54px;height:64px;border-radius:10px;background:linear-gradient(135deg,#0EA5E9,#7B4FE0);display:grid;place-items:center;font-family:Mono;font-size:17px;font-weight:800;color:#fff;flex:none">HD</div>
                <div style="min-width:0;flex:1">
                  <div style="font-family:Mono;font-size:20px;font-weight:700;color:#F8FAFC">IMG_0262_HD_ORIGINAL.JPG</div>
                  <div style="font-size:17px;color:#67E8F9;margin-top:3px">8.8 MB • Resolusi Penuh • Tanpa Watermark ✓</div>
                </div>
              </div>
              <div style="display:flex;align-items:center;gap:14px;background:#162026;border:1.5px solid rgba(34,211,238,0.4);border-radius:14px;padding:14px 16px">
                <div style="width:54px;height:64px;border-radius:10px;background:linear-gradient(135deg,#0EA5E9,#7B4FE0);display:grid;place-items:center;font-family:Mono;font-size:17px;font-weight:800;color:#fff;flex:none">HD</div>
                <div style="min-width:0;flex:1">
                  <div style="font-family:Mono;font-size:20px;font-weight:700;color:#F8FAFC">IMG_0274_HD_ORIGINAL.JPG</div>
                  <div style="font-size:17px;color:#67E8F9;margin-top:3px">9.4 MB • Resolusi Penuh • Tanpa Watermark ✓</div>
                </div>
              </div>
            </div>
            <div style="padding:12px 6px 2px;font-size:21px;color:#E9EDEF;display:flex;justify-content:space-between">
              <span>Siap kak! Ini file HD aslinya ya 🔥</span>
              <span style="font-size:17px;color:#8696A0">10.27</span>
            </div>
          </div>
        ` : ''}
      </div>

      <div class="wa-bar">
        <div class="wa-input" data-a="wa-draft">
          ${S.waSent
            ? '<span style="color:#8696A0">Ketik pesan</span>'
            : '<span style="color:#E9EDEF">Halo kak @tikushoot.id! 📍 Ciwidey • 📄 2 foto (IMG_0262_tks.JPG, IMG_0274_tks.JPG)</span>'
          }
        </div>
        <div class="wa-send" data-a="wa-send-btn">➤</div>
      </div>
    </div>
  `;
}

function endCardHtml(S) {
  const logoSc = S.logoSc ?? 1;
  const logoOp = S.logoOp ?? 1;
  const sloganOp = S.sloganOp ?? 1;
  const sloganY = S.sloganY ?? 0;
  return `
    <div class="endscreen">
      <div class="end-grid"></div>
      <div class="end-logo-wrap" data-a="end-ring" style="transform:scale(${logoSc.toFixed(3)});opacity:${logoOp.toFixed(3)}">
        <img class="end-logo-img" src="assets/carifoto-logo.jpg">
      </div>
      <div class="end-slogan" data-a="end-slogan" style="opacity:${sloganOp.toFixed(3)};transform:translateY(${sloganY.toFixed(1)}px)">
        <div class="l1">Dengan CariFoto,</div>
        <div class="l2">cari motor lebih mudah.</div>
      </div>
      <div class="end-url" data-a="end-url" style="opacity:${sloganOp.toFixed(3)}">cari-foto.vercel.app</div>
    </div>
  `;
}
