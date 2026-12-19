/* Roblox Market Intel — dashboard. Tanpa library eksternal. */
(function () {
  'use strict';

  var S = { latest: null, live: null, history: null, catalog: null, market: null, device: null,
    page: 'keputusan', selCat: null, selComp: null, selGame: null, setId: 'seimbang' };
  var PROV = new Map();
  var provSeq = 0;
  var SEP = ' \u203a ';

  function $(sel, el) { return (el || document).querySelector(sel); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function nf(v, d) {
    if (v == null || isNaN(v)) return '–';
    d = d || 0;
    return Number(v).toLocaleString('id-ID', { minimumFractionDigits: d, maximumFractionDigits: d });
  }
  function pct(v, d) { return v == null ? '–' : nf(v * 100, d == null ? 1 : d) + '%'; }
  function curKey() { return S.market + '|' + S.device; }
  function mName(c) { var m = (S.latest.markets || []).find(function (x) { return x[0] === c; }); return m ? m[1] : c; }
  function dName(c) { var m = (S.latest.devices || []).find(function (x) { return x[0] === c; }); return m ? m[1] : c; }
  function keyName(k) { var p = k.split('|'); return mName(p[0]) + ', ' + dName(p[1]); }
  function fmtTime(iso) {
    if (!iso) return '–';
    try {
      return new Date(iso).toLocaleString('id-ID', { timeZone: 'Asia/Jakarta', day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) + ' WIB';
    } catch (e) { return iso; }
  }
  function minutesAgo(iso) { if (!iso) return null; var t = Date.parse(iso); return isNaN(t) ? null : (Date.now() - t) / 60000; }
  function ago(m) {
    if (m == null) return 'belum ada';
    if (m < 1) return 'baru saja';
    if (m < 60) return Math.round(m) + ' menit lalu';
    if (m < 2880) return nf(m / 60, 1) + ' jam lalu';
    return Math.round(m / 1440) + ' hari lalu';
  }
  function median(a) {
    a = a.filter(function (x) { return x != null && !isNaN(x); }).sort(function (x, y) { return x - y; });
    if (!a.length) return null;
    var h = Math.floor(a.length / 2);
    return a.length % 2 ? a[h] : (a[h - 1] + a[h]) / 2;
  }

  /* ---------- Label & bukti ---------- */
  function chip(label, prov) {
    var id = 'p' + (++provSeq);
    PROV.set(id, Object.assign({ label: label }, prov || {}));
    var cls = label === 'FAKTA' ? 'chip-f' : (label === 'HITUNGAN' ? 'chip-c' : 'chip-e');
    return '<button type="button" class="chip ' + cls + '" data-prov="' + id + '">' + label + '</button>';
  }
  function staticChip(label) {
    var cls = label === 'FAKTA' ? 'chip-f' : (label === 'HITUNGAN' ? 'chip-c' : 'chip-e');
    return '<span class="chip ' + cls + '">' + label + '</span>';
  }
  function sortsFor(field) {
    if (field.indexOf('rev') === 0) return ['top-revisited'];
    if (field.indexOf('trend') === 0) return ['top-trending', 'up-and-coming'];
    return ['top-earning'];
  }
  function basisNote() {
    var b = S.latest.basis || {};
    if (b.use_rollups && b.days && b.days.length) return 'Rata-rata harian ' + b.days.length + ' hari: ' + b.days[0] + ' s/d ' + b.days[b.days.length - 1] + '.';
    return 'Berdasarkan satu snapshot terbaru. Rata-rata harian dipakai setelah ada minimal 3 hari data.';
  }
  function chartLinks(k, sorts) {
    var L = S.latest, out = [];
    sorts.forEach(function (s) {
      var src = (L.sources || {})[k + '|' + s];
      if (!src) return;
      (src.urls || []).forEach(function (u, i) {
        out.push({ href: u, text: (L.sort_labels[s] || s) + ' — ' + keyName(k) + ' — halaman ' + (i + 1) + ' (diambil ' + fmtTime(src.fetched_at) + ')' });
      });
    });
    if (L.snapshot && L.snapshot.archive) out.push({ href: L.snapshot.archive, text: 'Arsip mentah snapshot ini (GitHub Release, berisi respons persis + SHA-256)' });
    return out;
  }
  function provChart(k, sorts, extra) {
    return Object.assign({
      title: 'Sumber data chart',
      lines: ['Snapshot ' + fmtTime(S.latest.snapshot.at) + '.', basisNote(),
        'Link langsung menampilkan kondisi saat ini, jadi bisa berbeda. Arsip menyimpan respons persis saat diambil.'],
      links: chartLinks(k, sorts)
    }, extra || {});
  }
  function provMetric(field, k) {
    return provChart(k, sortsFor(field), { title: 'Rumus: ' + field, formula: S.latest.formulas[field] });
  }
  function provScore(kind) {
    return { title: kind === 'fit' ? 'Kecocokan Tim' : (kind === 'opp' ? 'Skor Peluang' : 'Skor Gabungan'),
      formula: S.latest.formulas[kind],
      lines: ['Bobot dan rubrik dipilih analis, jadi hasilnya BUKAN FAKTA. Komponennya dihitung dari chart resmi.', 'Uji set bobot lain di halaman Peta Peluang.'] };
  }
  function statusText(st) {
    st = st || {};
    if (st.status === 'ok') return 'Status: terverifikasi otomatis ' + fmtTime(st.checked_at) + ' (link hidup, kutipan ditemukan).';
    if (st.status === 'gagal') return 'Status: GAGAL diverifikasi ' + fmtTime(st.checked_at) + (st.missing && st.missing.length ? '. Kutipan tidak ditemukan: ' + st.missing.join(' | ') : '') + '.';
    if (st.status === 'tidak_dicek') return 'Status: belum bisa dicek otomatis (' + (st.detail || '') + ').';
    return 'Status: belum dicek oleh pemeriksa mingguan.';
  }
  function factById(id) { return ((S.latest.facts.official || {}).facts || []).find(function (x) { return x.id === id; }); }
  function provFact(id) {
    var f = factById(id);
    if (!f) return { title: id };
    var contains = (f.check && f.check.contains) || [];
    return {
      title: f.title,
      lines: ['Nilai: ' + f.value + (f.unit ? ' ' + f.unit : ''), 'Sumber: ' + f.source + ', diakses ' + f.accessed + '.', statusText(f.status)],
      quote: contains.length ? contains.join(' | ') : null,
      links: [{ href: f.url, text: f.url }].concat((f.corroboration || []).map(function (u) { return { href: u, text: 'Pembanding sekunder: ' + u }; }))
    };
  }
  function factChip(id) { return chip('FAKTA', provFact(id)); }
  function estChip(title, lines) { return chip('BUKAN FAKTA', { title: title, lines: lines }); }
  function showProv(p) {
    if (!p) return;
    var h = '<h3>' + esc(p.title || 'Bukti') + ' ' + staticChip(p.label) + '</h3>';
    if (p.formula) h += '<p><b>Rumus:</b> ' + esc(p.formula) + '</p>';
    (p.lines || []).forEach(function (l) { if (l) h += '<p class="small">' + esc(l) + '</p>'; });
    if (p.quote) h += '<p class="small"><b>Teks yang diperiksa di sumber:</b> “' + esc(p.quote) + '”</p>';
    if (p.links && p.links.length) {
      h += '<div class="links"><b class="small">Link bukti</b><ul class="list">' + p.links.map(function (l) {
        return '<li><a href="' + esc(l.href) + '" target="_blank" rel="noopener">' + esc(l.text) + '</a></li>';
      }).join('') + '</ul></div>';
    }
    $('#prov-body').innerHTML = h;
    var d = $('#prov');
    if (d.showModal) d.showModal(); else d.setAttribute('open', '');
  }
  document.addEventListener('click', function (e) {
    var b = e.target.closest('[data-prov]');
    if (b) { e.preventDefault(); e.stopPropagation(); showProv(PROV.get(b.getAttribute('data-prov'))); }
  });

  /* ---------- Data ---------- */
  function getJSON(path) {
    return fetch(path + '?t=' + Date.now(), { cache: 'no-store' }).then(function (r) {
      if (!r.ok) throw new Error(path + ' HTTP ' + r.status);
      return r.json();
    });
  }
  function ensureCatalog() {
    if (S.catalog) return Promise.resolve(S.catalog);
    return getJSON('data/catalog.json').catch(function () { return { games: {}, blueprints: {} }; }).then(function (c) { S.catalog = c; return c; });
  }
  function load(initial) {
    return getJSON('data/latest.json').then(function (latest) {
      var changed = !S.latest || latest.generated_at !== S.latest.generated_at;
      S.latest = latest;
      if (initial) initFilters();
      if (!changed) { updateFresh(); return; }
      return Promise.all([
        getJSON('data/live.json').catch(function () { return null; }),
        getJSON('data/history.json').catch(function () { return null; })
      ]).then(function (r) {
        S.live = r[0]; S.history = r[1]; S.catalog = null;
        render(!initial);
        updateFresh();
      });
    }).catch(function (e) {
      if (!S.latest) $('#app').innerHTML = '<div class="card">Gagal memuat data: ' + esc(e.message) + '. Coba muat ulang halaman.</div>';
    });
  }
  function updateFresh() {
    var L = S.latest;
    if (!L) return;
    var g = minutesAgo(L.generated_at);
    var lv = minutesAgo((L.freshness || {}).last_live);
    var ch = minutesAgo(L.snapshot && L.snapshot.at);
    var el = $('#fresh');
    el.textContent = 'Dashboard diperbarui ' + ago(g) + ' • jumlah pemain ' + ago(lv) + ' • chart ' + ago(ch);
    var bad = g == null || g > 30;
    el.className = 'fresh' + (bad ? ' bad' : '');
    var st = $('#stale');
    if (bad) { st.hidden = false; st.textContent = 'Data lebih dari 30 menit tidak diperbarui. Angka di bawah mungkin sudah usang; cek tab Actions di GitHub.'; }
    else st.hidden = true;
  }

  /* ---------- Filter & navigasi ---------- */
  function initFilters() {
    var L = S.latest, def = (L.default_key || 'id|high_end_phone').split('|');
    S.market = localStorage.getItem('ri.market') || def[0];
    S.device = localStorage.getItem('ri.device') || def[1];
    var fm = $('#f-market'), fd = $('#f-device');
    fm.innerHTML = (L.markets || []).map(function (m) { return '<option value="' + m[0] + '">' + esc(m[1]) + '</option>'; }).join('');
    fd.innerHTML = (L.devices || []).map(function (d) { return '<option value="' + d[0] + '">' + esc(d[1]) + '</option>'; }).join('');
    fm.value = S.market; fd.value = S.device;
    if (!fm.value) { fm.value = def[0]; S.market = def[0]; }
    if (!fd.value) { fd.value = def[1]; S.device = def[1]; }
    fm.onchange = function () { S.market = fm.value; localStorage.setItem('ri.market', S.market); S.selCat = null; render(); };
    fd.onchange = function () { S.device = fd.value; localStorage.setItem('ri.device', S.device); S.selCat = null; render(); };
  }
  window.addEventListener('hashchange', function () { render(); window.scrollTo(0, 0); });

  var PAGES = {
    'keputusan': pageKeputusan, 'peta': pagePeta, 'kategori': pageKategori, 'pembanding': pagePembanding,
    'minggu': pageMinggu, 'game-kita': pageGameKita, 'rencana': pageRencana, 'sumber': pageSumber
  };
  var USES_FILTER = { 'peta': 1, 'kategori': 1, 'pembanding': 1 };

  function render(keepScroll) {
    if (!S.latest) return;
    var y = window.scrollY;
    PROV.clear();
    var page = (location.hash || '#keputusan').slice(1);
    if (!PAGES[page]) page = 'keputusan';
    S.page = page;
    Array.prototype.forEach.call(document.querySelectorAll('#nav a'), function (a) { a.classList.toggle('on', a.getAttribute('href') === '#' + page); });
    $('#filters').style.display = USES_FILTER[page] ? '' : 'none';
    var html;
    if (S.latest.status !== 'ok' && page !== 'sumber' && page !== 'game-kita') {
      html = '<div class="card"><h1>Menunggu snapshot pertama</h1><p>Kolektor sudah terpasang, tetapi belum menyimpan data chart. Snapshot pertama biasanya muncul dalam 5–15 menit setelah workflow berjalan.</p></div>';
    } else {
      try { html = PAGES[page](); } catch (e) { html = '<div class="card">Halaman gagal dirender: ' + esc(e.message) + '</div>'; console.error(e); }
    }
    $('#app').innerHTML = html;
    if (page === 'pembanding') afterPembanding();
    if (page === 'game-kita') afterGameKita();
    if (keepScroll) window.scrollTo(0, y);
  }

  function game(uid) { return (S.latest.games || {})[String(uid)] || {}; }
  function gameLink(uid) {
    var g = game(uid);
    var name = esc((g.name || String(uid)).trim());
    return g.place ? '<a href="https://www.roblox.com/games/' + g.place + '" target="_blank" rel="noopener">' + name + '</a>' : name;
  }
  function cats(level, k) { return ((S.latest.categories || {})[String(level)] || {})[k || curKey()] || {}; }
  function scores(level, k) { return ((S.latest.scores || {})[String(level)] || {})[k || curKey()] || {}; }
  function ranked(level, k, setId) {
    var sc = scores(level, k);
    setId = setId || 'seimbang';
    return Object.keys(sc).sort(function (a, b) { return (sc[b].combined[setId] || 0) - (sc[a].combined[setId] || 0) || a.localeCompare(b); });
  }
  function bar(v, max, text) {
    var w = max ? Math.max(0, Math.min(100, v / max * 100)) : 0;
    return '<div class="bar"><i style="width:' + w.toFixed(1) + '%"></i><span>' + text + '</span></div>';
  }
  function gateRow(g) {
    return '<div class="gate"><span class="' + (g.pass ? 'ok' : 'no') + '">' + (g.pass ? '✓' : '✗') + '</span><div><b>' + esc(g.title) + ':</b> ' + esc(g.value) +
      '<div class="small muted">Syarat: ' + esc(g.target) + (g.detail ? '. ' + esc(g.detail) : '') + '</div></div></div>';
  }
  function provGates() {
    var c = (S.latest.decision || {}).confidence || { gates: [] };
    return { title: 'Gerbang keyakinan', formula: 'Rendah: ada gerbang wajib yang gagal. Sedang: hanya stabilitas atau efek musim yang gagal. Tinggi: semua lolos.',
      lines: c.gates.map(function (g) { return (g.pass ? '✓ ' : '✗ ') + g.title + ': ' + g.value + ' (syarat ' + g.target + ')'; }).concat(['Ambang adalah pilihan analis yang dikunci di docs/aturan-keputusan.md.']) };
  }

  /* ---------- 1. Keputusan ---------- */
  function pageKeputusan() {
    var L = S.latest, D = L.decision;
    if (!D) return '<div class="card"><h1>Belum ada kategori yang memenuhi syarat</h1><p>Butuh minimal ' + L.min_n['1'] + ' game per kategori di Top Earning 1–100.</p></div>';
    var c = D.confidence || { level: 'Rendah', gates: [] };
    var g1 = D.level1, g2 = D.level2, k = D.key;
    var mainScore = g2 || g1;
    var title = g2 ? g2.genre : g1.genre;
    var h = '<h1>Rekomendasi: buat game ' + esc(title) + '</h1>';
    h += '<p class="muted">Untuk tim 4 vibe coder, pasar ' + esc(keyName(k)) + '. ' + esc(D.basis.note) + '</p>';
    h += '<div class="hero"><div class="sub">Kategori pilihan ' + chip('BUKAN FAKTA', { title: 'Mengapa pilihan berlabel BUKAN FAKTA', formula: L.formulas.combined,
      lines: ['Komponen skor dihitung dari chart resmi (HITUNGAN). Bobot komponen dan rubrik kecocokan tim adalah keputusan analis.', 'Peringkat lengkap ada di bawah dan di halaman Peta Peluang.'] }) + '</div>';
    h += '<div class="big">' + esc(title) + '</div>';
    if (g2) {
      h += '<div class="sub" style="margin-top:4px">Genre induk: <b>' + esc(g1.genre) + '</b> (Gabungan ' + nf(g1.combined, 1) + ' · Peluang ' + nf(g1.opp, 1) + ' · Kecocokan ' + nf(g1.fit, 1) + ')</div>';
    }
    h += '<div class="kpis">' +
      '<div class="kpi"><b>' + nf(mainScore.combined, 1) + '</b><span>Skor gabungan /100 ' + chip('BUKAN FAKTA', provScore('combined')) + '</span></div>' +
      '<div class="kpi"><b>' + nf(mainScore.opp, 1) + '</b><span>Peluang pasar ' + chip('BUKAN FAKTA', provScore('opp')) + '</span></div>' +
      '<div class="kpi"><b>' + nf(mainScore.fit, 1) + '</b><span>Kecocokan tim ' + chip('BUKAN FAKTA', provScore('fit')) + '</span></div>' +
      '<div class="kpi"><b><span class="badge lv-' + c.level + '">' + c.level + '</span></b><span>Keyakinan ' + chip('BUKAN FAKTA', provGates()) + '</span></div>' +
      '</div></div>';
    h += '<h2>Kenapa</h2><ol class="steps">' + D.reasons.map(function (r) {
      var p = r.label === 'HITUNGAN' ? provMetric(r.fields[0], k) : { title: 'Rubrik kecocokan tim', formula: L.formulas.fit, lines: [L.rubric.team, L.rubric.scale] };
      if (r.label === 'HITUNGAN' && r.fields.length > 1) p.formula = r.fields.map(function (f) { return f + ': ' + L.formulas[f]; }).join(' ');
      return '<li>' + esc(r.text) + ' ' + chip(r.label, p) + '</li>';
    }).join('') + '</ol>';
    h += '<h2>Langkah minggu ini</h2><ol class="steps">' + D.actions.map(function (a) {
      var links = (a.uids || []).map(gameLink).join(' · ');
      return '<li>' + esc(a.text) + ' ' + chip(a.label, { title: 'Saran tindakan', lines: [a.basis || 'Saran analis berdasarkan data dashboard ini.'] }) + (links ? '<div class="small">' + links + '</div>' : '') + '</li>';
    }).join('') + '</ol>';
    h += '<details class="card"><summary>Gerbang keyakinan: ' + c.gates.filter(function (g) { return g.pass; }).length + ' dari ' + c.gates.length + ' lolos</summary>' +
      c.gates.map(gateRow).join('') + '<p class="small muted">Keyakinan naik otomatis seiring data harian terkumpul. Keputusan final sebaiknya menunggu level Sedang atau Tinggi.</p></details>';
    if (D.sub_ranking && D.sub_ranking.length) {
      var cov1 = ((L.l2_coverage || {})[k] || {})[g1.genre];
      h += '<h2>Sub-genre dalam ' + esc(g1.genre) + '</h2>';
      if (cov1 && cov1.missing > 0) {
        h += '<p class="small muted">Catatan data: <b>' + cov1.missing + ' dari ' + cov1.total + ' game (' + pct(cov1.ratio) + ')</b> di ' + esc(g1.genre) + ' belum mengisi sub-genre (l2 kosong) dan dikeluarkan dari normalisasi sub-genre.</p>';
      }
      h += '<div class="tablewrap"><table><thead><tr><th>Sub-genre</th><th>Gabungan</th><th>Peluang</th><th>Kecocokan</th><th>Game di Top Earning 1–100</th></tr></thead><tbody>' +
        D.sub_ranking.map(function (r) { return '<tr><td>' + esc(r.genre.split(SEP)[1] || r.genre) + '</td><td>' + nf(r.combined, 1) + '</td><td>' + nf(r.opp, 1) + '</td><td>' + nf(r.fit, 1) + '</td><td>' + nf(r.te_n100, 1) + '</td></tr>'; }).join('') +
        '</tbody></table></div>';
    }
    h += '<h2>Peringkat kategori</h2><div class="tablewrap"><table><thead><tr><th>Kategori</th><th>Gabungan</th><th>Peluang</th><th>Kecocokan</th></tr></thead><tbody>' +
      D.ranking.slice(0, 8).map(function (r, i) { return '<tr' + (i === 0 ? ' class="sel"' : '') + '><td>' + (i + 1) + '. ' + esc(r.genre) + '</td><td>' + nf(r.combined, 1) + '</td><td>' + nf(r.opp, 1) + '</td><td>' + nf(r.fit, 1) + '</td></tr>'; }).join('') +
      '</tbody></table></div><p class="small muted">Detail metrik per kategori ada di halaman Kategori. Rencana kerja lengkap ada di halaman Rencana Aksi.</p>';
    return h;
  }

  /* ---------- 2. Peta Peluang ---------- */
  function pagePeta() {
    var L = S.latest, k = curKey(), sc = scores(1, k), cs = cats(1, k);
    var sets = L.weight_sets;
    var h = '<h1>Peta Peluang — ' + esc(keyName(k)) + '</h1>';
    h += '<p class="muted">Kanan atas = pasar menarik dan cocok untuk tim. Ukuran titik = jumlah game di Top Earning 1–100.</p>';
    h += '<div class="seg noprint" id="sets">' + Object.keys(sets).map(function (id) { return '<button data-set="' + id + '" class="' + (S.setId === id ? 'on' : '') + '">' + esc(sets[id].label) + '</button>'; }).join('') + '</div> ' +
      chip('BUKAN FAKTA', { title: 'Set bobot', lines: Object.keys(sets).map(function (id) { return sets[id].label + ': ' + Object.keys(sets[id].w).map(function (c) { return c + ' ' + sets[id].w[c]; }).join(', '); }), formula: L.formulas.opp });
    var pts = Object.keys(sc).map(function (g) { return { g: g, x: sc[g].fit, y: sc[g].opp[S.setId], n: (cs[g] || {}).te_n100 || 0, c: sc[g].combined[S.setId] }; });
    if (!pts.length) return h + '<div class="card">Belum ada kategori yang memenuhi syarat sampel di pasar ini.</div>';
    var W = 680, H = 460, P = 48;
    var sx = function (v) { return P + v / 100 * (W - 2 * P); }, sy = function (v) { return H - P - v / 100 * (H - 2 * P); };
    var svg = '<svg viewBox="0 0 ' + W + ' ' + H + '" width="100%" role="img" aria-label="Peta peluang">';
    svg += '<rect x="' + sx(50) + '" y="' + sy(100) + '" width="' + (sx(100) - sx(50)) + '" height="' + (sy(50) - sy(100)) + '" fill="#e3f4f0"/>';
    svg += '<line x1="' + sx(0) + '" y1="' + sy(0) + '" x2="' + sx(100) + '" y2="' + sy(0) + '" stroke="#9aa"/><line x1="' + sx(0) + '" y1="' + sy(0) + '" x2="' + sx(0) + '" y2="' + sy(100) + '" stroke="#9aa"/>';
    svg += '<line x1="' + sx(50) + '" y1="' + sy(0) + '" x2="' + sx(50) + '" y2="' + sy(100) + '" stroke="#cdd" stroke-dasharray="4 4"/><line x1="' + sx(0) + '" y1="' + sy(50) + '" x2="' + sx(100) + '" y2="' + sy(50) + '" stroke="#cdd" stroke-dasharray="4 4"/>';
    svg += '<text x="' + (sx(100) - 4) + '" y="' + (sy(100) + 14) + '" text-anchor="end" font-size="12" fill="#00665e" font-weight="700">KEJAR</text>';
    svg += '<text x="' + (sx(0) + 4) + '" y="' + (sy(100) + 14) + '" font-size="12" fill="#a54a1d">Laku, tapi berat dibuat</text>';
    svg += '<text x="' + (sx(100) - 4) + '" y="' + (sy(0) - 6) + '" text-anchor="end" font-size="12" fill="#5a6d79">Mudah dibuat, pasar kecil</text>';
    svg += '<text x="' + (W / 2) + '" y="' + (H - 8) + '" text-anchor="middle" font-size="12" fill="#5a6d79">Kecocokan tim →</text>';
    svg += '<text x="14" y="' + (H / 2) + '" text-anchor="middle" font-size="12" fill="#5a6d79" transform="rotate(-90 14 ' + (H / 2) + ')">Peluang pasar →</text>';
    var placed = [];
    pts.sort(function (a, b) { return a.c - b.c; }).forEach(function (p, i) {
      var r = 5 + Math.sqrt(p.n) * 2.2;
      var top = i === pts.length - 1;
      var cx = sx(p.x), cy = sy(p.y);
      var lx = cx + r + 4, ly = Math.min(sy(0) - 8, Math.max(P + 12, cy + 4));
      for (var k2 = 0; k2 < 6; k2++) {
        var hit = placed.some(function (q) { return Math.abs(q.y - ly) < 14 && Math.abs(q.x - lx) < 110; });
        if (!hit) break;
        ly = Math.max(P + 12, ly - 14);
      }
      placed.push({ x: lx, y: ly });
      svg += '<circle cx="' + cx + '" cy="' + cy + '" r="' + r.toFixed(1) + '" fill="' + (top ? '#00665e' : '#1d5fa8') + '" fill-opacity="' + (top ? 0.9 : 0.45) + '"/>';
      svg += '<text x="' + lx.toFixed(1) + '" y="' + ly.toFixed(1) + '" font-size="12" fill="#13293a"' + (top ? ' font-weight="700"' : '') + '>' + esc(p.g) + '</text>';
    });
    svg += '</svg>';
    h += '<div class="card">' + svg + '</div>';
    var order = ranked(1, k, S.setId);
    h += '<div class="tablewrap"><table><thead><tr><th>Kategori</th><th>Gabungan</th><th>Peluang</th><th>Kecocokan</th>' +
      L.components.map(function (c) { return '<th title="' + esc(c[1]) + '">' + esc(c[0]) + '</th>'; }).join('') + '</tr></thead><tbody>' +
      order.map(function (g) {
        var s = sc[g];
        return '<tr><td>' + esc(g) + '</td><td>' + nf(s.combined[S.setId]) + '</td><td>' + nf(s.opp[S.setId]) + '</td><td>' + nf(s.fit) + '</td>' +
          L.components.map(function (c) { return '<td>' + nf(s.norm[c[0]] * 100) + '</td>'; }).join('') + '</tr>';
      }).join('') + '</tbody></table></div>';
    h += '<p class="small muted">Kolom komponen = nilai ternormalisasi 0–100 di antara kategori ' + chip('HITUNGAN', { title: 'Komponen', formula: L.formulas.lokal + ' ' + L.formulas.momentum,
      lines: L.components.map(function (c) { return c[0] + ': ' + c[1]; }) }) + '. Kategori dengan kurang dari ' + L.min_n['1'] + ' game di Top Earning 1–100 tidak diperingkat.</p>';
    setTimeout(function () {
      Array.prototype.forEach.call(document.querySelectorAll('#sets button'), function (b) {
        b.onclick = function () { S.setId = b.getAttribute('data-set'); render(true); };
      });
    }, 0);
    return h;
  }

  /* ---------- 3. Kategori ---------- */
  var METRIC_ROWS = [
    ['te_n50', 'Posisi di 50 besar Top Earning', function (v) { return nf(v, 1); }],
    ['te_wshare', 'Porsi berbobot Top Earning 1–100', function (v) { return pct(v); }],
    ['best_rank', 'Peringkat terbaik', function (v) { return nf(v, 1); }],
    ['te_n100', 'Game di Top Earning 1–100', function (v) { return nf(v, 1); }],
    ['new180_n', 'Game berumur ≤180 hari', function (v) { return nf(v, 1); }],
    ['new90_n', 'Game berumur ≤90 hari', function (v) { return nf(v, 1); }],
    ['creators', 'Kreator berbeda', function (v) { return nf(v, 1); }],
    ['top3_conc', 'Bobot 3 game teratas', function (v) { return pct(v); }],
    ['hhi_norm', 'Indeks dominasi HHI', function (v) { return pct(v); }],
    ['eff_gap', 'Selisih peringkat belanja vs CCU global', function (v) { return nf(v, 1); }],
    ['rev_n', 'Game di Top Revisited', function (v) { return nf(v, 1); }],
    ['trend_n', 'Game di Trending + Up-and-Coming', function (v) { return nf(v, 1); }],
    ['ccu_sum', 'Pemain serentak global (game Top Earning)', function (v) { return nf(v); }],
    ['maxp_med', 'Median kapasitas server', function (v) { return nf(v); }],
    ['upd_days_med', 'Median hari sejak update', function (v) { return nf(v, 1); }],
    ['like_med', 'Median rasio suka', function (v) { return pct(v); }]
  ];

  function pageKategori() {
    var L = S.latest, k = curKey(), cs = cats(1, k), sc = scores(1, k);
    var genres = Object.keys(cs).sort(function (a, b) { return (cs[b].te_wshare || 0) - (cs[a].te_wshare || 0) || a.localeCompare(b); });
    var maxW = Math.max.apply(null, genres.map(function (g) { return cs[g].te_wshare || 0; }).concat([0.0001]));
    var h = '<h1>Kategori — ' + esc(keyName(k)) + '</h1><p class="muted">Diurutkan menurut porsi belanja (Top Earning). Klik baris untuk rincian. ' + esc(basisNote()) + '</p>';
    h += '<div class="tablewrap"><table><thead><tr><th>Kategori</th><th>Porsi berbobot ' + chip('HITUNGAN', provMetric('te_wshare', k)) + '</th><th>50 besar ' + chip('HITUNGAN', provMetric('te_n50', k)) +
      '</th><th>Game baru ≤180h ' + chip('HITUNGAN', provMetric('new180_n', k)) + '</th><th>Top Revisited ' + chip('HITUNGAN', provMetric('rev_n', k)) + '</th><th>Gabungan ' + chip('BUKAN FAKTA', provScore('combined')) + '</th></tr></thead><tbody>';
    genres.forEach(function (g) {
      var m = cs[g], s = sc[g];
      h += '<tr class="click' + (S.selCat === g ? ' sel' : '') + '" data-cat="' + esc(g) + '"><td>' + esc(g) + '</td><td>' + bar(m.te_wshare || 0, maxW, pct(m.te_wshare)) + '</td><td>' + nf(m.te_n50, 1) +
        '</td><td>' + nf(m.new180_n, 1) + ' / ' + nf(m.te_n100, 1) + '</td><td>' + nf(m.rev_n, 1) + '</td><td>' + (s ? nf(s.combined.seimbang) : '<span class="muted small">sampel kecil</span>') + '</td></tr>';
    });
    h += '</tbody></table></div>';
    if (S.selCat && cs[S.selCat]) h += categoryDetail(S.selCat, k);
    setTimeout(function () {
      Array.prototype.forEach.call(document.querySelectorAll('tr[data-cat]'), function (tr) {
        tr.onclick = function () { S.selCat = tr.getAttribute('data-cat'); render(true); var d = $('#catdetail'); if (d) d.scrollIntoView({ behavior: 'smooth' }); };
      });
    }, 0);
    return h;
  }

  function sparkline(values, w, h) {
    w = w || 160; h = h || 32;
    var v = values.map(function (x) { return x == null ? null : x; });
    var nums = v.filter(function (x) { return x != null; });
    if (nums.length < 2) return '<span class="muted small">riwayat belum cukup</span>';
    var mx = Math.max.apply(null, nums), mn = Math.min.apply(null, nums);
    var span = mx - mn || 1, step = w / (v.length - 1), d = '', pen = false;
    v.forEach(function (x, i) {
      if (x == null) { pen = false; return; }
      var px = (i * step).toFixed(1), py = (h - 2 - (x - mn) / span * (h - 4)).toFixed(1);
      d += (pen ? 'L' : 'M') + px + ' ' + py + ' ';
      pen = true;
    });
    return '<svg width="' + w + '" height="' + h + '" viewBox="0 0 ' + w + ' ' + h + '"><path d="' + d + '" fill="none" stroke="#00665e" stroke-width="1.6"/></svg>';
  }

  function categoryDetail(g, k) {
    var L = S.latest, m = cats(1, k)[g], s = scores(1, k)[g];
    var h = '<div class="card" id="catdetail"><h2>' + esc(g) + '</h2>';
    h += '<div class="grid2"><div><h3>Parameter</h3><table class="left"><tbody>' + METRIC_ROWS.map(function (r) {
      return '<tr><td>' + esc(r[1]) + ' ' + chip('HITUNGAN', provMetric(r[0], k)) + '</td><td style="text-align:right">' + r[2](m[r[0]]) + '</td></tr>';
    }).join('') + '</tbody></table></div><div>';
    if (s) {
      var crit = L.rubric.criteria;
      h += '<h3>Skor</h3><p>Gabungan <b>' + nf(s.combined.seimbang) + '</b> · Peluang <b>' + nf(s.opp.seimbang) + '</b> · Kecocokan tim <b>' + nf(s.fit) + '</b> ' + chip('BUKAN FAKTA', provScore('combined')) + '</p>';
      h += '<table class="left"><tbody>' + crit.map(function (c) { return '<tr><td>' + esc(c.label) + '</td><td style="text-align:right">' + s.fit_detail.scores[c.id] + ' / 5</td></tr>'; }).join('') + '</tbody></table>';
      h += '<p class="small muted">Rubrik: ' + esc(s.fit_detail.rubric_key) + ' ' + estChip('Rubrik kecocokan tim', [L.rubric.team, L.rubric.scale]) + '</p>';
    } else {
      h += '<p class="muted">Kurang dari ' + L.min_n['1'] + ' game di Top Earning 1–100, jadi tidak diberi skor.</p>';
    }
    var hist = S.history && S.history.series && S.history.series[k] && S.history.series[k][g];
    h += '<h3>Porsi berbobot harian</h3>' + (hist ? sparkline(hist.te_wshare, 240, 40) : '<span class="muted small">Riwayat tersedia untuk pasar utama setelah data harian terkumpul.</span>');
    h += '<h3>Pasar lain (' + esc(dName(S.device)) + ')</h3><table class="left"><tbody>' + L.markets.map(function (mk) {
      var mm = cats(1, mk[0] + '|' + S.device)[g] || {};
      return '<tr><td>' + esc(mk[1]) + '</td><td style="text-align:right">' + pct(mm.te_wshare) + '</td><td style="text-align:right">' + nf(mm.te_n50, 1) + ' di 50 besar</td></tr>';
    }).join('') + '</tbody></table>';
    h += '</div></div>';
    var subs = cats(2, k);
    var subList = Object.keys(subs).filter(function (x) { return x.indexOf(g + SEP) === 0; }).sort(function (a, b) { return (subs[b].te_wshare || 0) - (subs[a].te_wshare || 0); });
    if (subList.length) {
      var sc2 = scores(2, k);
      var cov = ((L.l2_coverage || {})[k] || {})[g];
      h += '<h3>Sub-genre</h3>';
      if (cov && cov.missing > 0) {
        h += '<p class="small muted">Peringatan bias data: <b>' + cov.missing + ' dari ' + cov.total + ' game (' + pct(cov.ratio) + ')</b> kategori ini di Top Earning 1–100 tidak mengisi sub-genre (l2 kosong), sehingga peringkat sub-genre belum mewakili seluruh game teratas dan bucket kosong dikeluarkan dari normalisasi skor.</p>';
      }
      h += '<div class="tablewrap"><table><thead><tr><th>Sub-genre</th><th>Porsi berbobot</th><th>Top Earning 1–100</th><th>≤180 hari</th><th>Gabungan</th></tr></thead><tbody>' + subList.map(function (x) {
        var mm = subs[x];
        return '<tr><td>' + esc(x.split(SEP)[1]) + '</td><td>' + pct(mm.te_wshare) + '</td><td>' + nf(mm.te_n100, 1) + '</td><td>' + nf(mm.new180_n, 1) + '</td><td>' + (sc2[x] ? nf(sc2[x].combined.seimbang) : '–') + '</td></tr>';
      }).join('') + '</tbody></table></div>';
    }
    var comps = ((L.comparables['1'] || {})[k] || {})[g] || [];
    h += '<h3>Game teratas di Top Earning ' + chip('FAKTA', provChart(k, ['top-earning'], { title: 'Peringkat Top Earning (data resmi)' })) + '</h3>' + gameTable(comps, k);
    h += '<p><a href="#pembanding" class="btn ghost" data-go-comp="' + esc(g) + '">Lihat toko & harga pembanding</a></p></div>';
    setTimeout(function () {
      var b = document.querySelector('[data-go-comp]');
      if (b) b.onclick = function () { S.selComp = b.getAttribute('data-go-comp'); };
    }, 0);
    return h;
  }

  function gameTable(uids, k) {
    if (!uids.length) return '<p class="muted">Tidak ada.</p>';
    return '<div class="tablewrap"><table><thead><tr><th>Game</th><th>Peringkat</th><th>Pemain global</th><th>Server</th><th>Umur (hari)</th><th>Update (hari lalu)</th><th>Suka</th></tr></thead><tbody>' +
      uids.map(function (u) {
        var g = game(u);
        return '<tr><td>' + gameLink(u) + '<div class="small muted">' + esc(g.l2 || g.l1 || '') + (g.creator ? ' · ' + esc(g.creator) : '') + '</div></td><td>' + nf((g.ranks || {})[k]) + '</td><td>' + nf(g.ccu) +
          '</td><td>' + nf(g.max) + '</td><td>' + nf(g.age_days) + '</td><td>' + nf(g.upd_days, 1) + '</td><td>' + pct(g.like, 0) + '</td></tr>';
      }).join('') + '</tbody></table></div><p class="small muted">Jumlah pemain dari Roblox selalu global, walaupun peringkat mengikuti pasar terpilih. ' + factChip('playing_now_global') + '</p>';
  }

  /* ---------- 4. Pembanding ---------- */
  function compOptions(k) {
    var c1 = (S.latest.comparables['1'] || {})[k] || {}, c2 = (S.latest.comparables['2'] || {})[k] || {};
    var cs = cats(1, k);
    var l1 = Object.keys(c1).sort(function (a, b) { return ((cs[b] || {}).te_wshare || 0) - ((cs[a] || {}).te_wshare || 0); });
    var out = [];
    l1.forEach(function (g) {
      out.push({ v: '1|' + g, t: g });
      Object.keys(c2).filter(function (x) { return x.indexOf(g + SEP) === 0; }).sort().forEach(function (x) { out.push({ v: '2|' + x, t: '   ' + x.split(SEP)[1] }); });
    });
    return out;
  }
  function pagePembanding() {
    var L = S.latest, k = curKey();
    var opts = compOptions(k);
    if (!S.selComp) {
      var D = L.decision;
      S.selComp = D && k === D.key ? (D.level2 ? D.level2.genre : D.level1.genre) : (opts[0] ? opts[0].t : null);
    }
    var cur = opts.find(function (o) { return o.v.slice(2) === S.selComp; });
    var h = '<h1>Pembanding — ' + esc(keyName(k)) + '</h1><p class="muted">Game teratas per kategori di Top Earning, apa yang mereka jual, dan di harga berapa.</p>';
    h += '<label class="small muted noprint">Kategori <select id="compsel">' + opts.map(function (o) {
      return '<option value="' + esc(o.v) + '"' + (cur && cur.v === o.v ? ' selected' : '') + '>' + esc(o.t).replace(/ {3}/, '&nbsp;&nbsp;&nbsp;↳ ') + '</option>';
    }).join('') + '</select></label>';
    h += '<div id="compbody"><p class="muted">Memuat katalog harga…</p></div>';
    return h;
  }
  function afterPembanding() {
    var sel = $('#compsel');
    if (sel) sel.onchange = function () { S.selComp = sel.value.slice(2); S.selGame = null; drawComp(); };
    drawComp();
  }
  function drawComp() {
    var k = curKey(), L = S.latest, sel = $('#compsel');
    if (!sel || !sel.value) { $('#compbody').innerHTML = '<p class="muted">Belum ada data.</p>'; return; }
    var level = sel.value.slice(0, 1), g = sel.value.slice(2);
    ensureCatalog().then(function (cat) {
      if (S.page !== 'pembanding') return;
      PROV.forEach(function (v, key) { if (v._comp) PROV.delete(key); });
      var uids = ((L.comparables[level] || {})[k] || {})[g] || [];
      var bp = (((cat.blueprints || {})[level] || {})[k] || {})[g];
      var catProv = { _comp: true, title: 'Katalog harga (data resmi)', lines: ['Tanggal katalog: ' + (cat.date || '–') + ' (diperbarui ' + fmtTime(cat.at) + '; selesai penuh ' + fmtTime(cat.checked_at) + ')' + (cat.pending ? ' — ' + cat.pending + ' game masih dalam antrean hari ini' : '') + (cat.failed ? ' — ' + cat.failed + ' game gagal setelah retry' : '') + '. Waktu ambil per game tercantum di detail masing-masing game.', 'Harga adalah harga dasar global; harga regional aktif bawaan untuk game pass (maks. diskon 70%), jadi pemain Indonesia bisa melihat harga lebih rendah.'],
        links: uids.slice(0, 6).reduce(function (acc, u) { return acc.concat((((cat.sources || {})[String(u)] || {}).urls || []).map(function (x) { return { href: x, text: game(u).name + ': ' + x }; })); }, []) };
      var h = gameTable(uids, k);
      h += '<h2>Bahan blueprint toko ' + chip('HITUNGAN', Object.assign({}, catProv, { title: 'Bahan blueprint', formula: 'Untuk setiap kelas produk: porsi game pembanding yang menjual kelas itu, lalu median, kuartil bawah (p25), dan kuartil atas (p75) harga produk yang sedang dijual. Kelas produk ditentukan aturan kata kunci (BUKAN FAKTA).' })) +
        ' ' + factChip('regional_pricing') + '</h2>';
      if (!bp) {
        h += '<p class="muted">Katalog belum tersedia untuk kategori ini. Katalog diambil sekali sehari untuk 50 game teratas Top Earning tiap pasar.</p>';
      } else {
        var metaNotes = ['Median harga dihitung per game dulu lalu antar-game agar game dengan banyak SKU tidak mendominasi.'];
        if (bp.filtered_dummy) metaNotes.push(nf(bp.filtered_dummy) + ' item dummy/iklan/tes atau ≥50.000 R$ disaring.');
        if (bp.truncated_games) metaNotes.push(nf(bp.truncated_games) + ' dari ' + bp.n_games + ' pembanding katalognya terpotong (>500 item di API).');
        h += '<p class="small">' + bp.n_games + ' game pembanding punya katalog. Median ' + nf(bp.median_pass_count, 1) + ' game pass dan ' + nf(bp.median_product_count, 1) + ' developer product valid per game. <span class="muted">' + esc(metaNotes.join(' ')) + '</span></p>';
        h += '<div class="tablewrap"><table><thead><tr><th>Kelas produk ' + estChip('Kelas produk', ['Ditentukan dari kata kunci nama produk setelah memisahkan atribut gift. Aturan ada di robloxintel/classify.py.']) + '</th><th>Dijual oleh</th><th>Fitur Gift</th><th>Game pass: median (p25–p75)</th><th>Dev. product: median (p25–p75)</th><th>Contoh</th></tr></thead><tbody>' +
          bp.classes.map(function (c) {
            var ps = c.pass ? nf(c.pass.median) + ' R$ (' + nf(c.pass.p25) + '–' + nf(c.pass.p75) + ', ' + c.pass.n + ' game)' : '–';
            var ds = c.product ? nf(c.product.median) + ' R$ (' + nf(c.product.p25) + '–' + nf(c.product.p75) + ', ' + c.product.n + ' game)' : '–';
            var gf = c.gift_games ? c.gift_games + '/' + bp.n_games + ' game' : '–';
            return '<tr><td>' + esc(c.label) + '</td><td>' + c.games + ' dari ' + bp.n_games + ' game</td><td>' + gf + '</td><td>' + ps + '</td><td>' + ds + '</td><td class="small">' +
              c.examples.map(function (e) { return esc(e.name) + ' (' + nf(e.price) + ')'; }).join('; ') + '</td></tr>';
          }).join('') + '</tbody></table></div>';
      }
      h += '<h2>Daftar harga per game ' + chip('FAKTA', catProv) + '</h2><p class="small muted">Pilih game untuk melihat semua produk valid yang sedang dijual, dari termurah.</p>';
      h += '<div class="seg" id="gamesel">' + uids.filter(function (u) { return (cat.games || {})[String(u)]; }).map(function (u) {
        return '<button data-g="' + u + '" class="' + (String(S.selGame) === String(u) ? 'on' : '') + '">' + esc((game(u).name || String(u)).slice(0, 28)) + '</button>';
      }).join('') + '</div>';
      var gsel = S.selGame && (cat.games || {})[String(S.selGame)];
      if (gsel) {
        var rows = gsel.rows.filter(function (r) { return r.for_sale; }).sort(function (a, b) { return a.price - b.price; });
        var filteredRows = gsel.rows.filter(function (r) { return r.filtered_reason === 'dummy_or_outlier' || r.filtered_reason === 'unpriced'; });
        var truncNote = (gsel.passes_truncated || gsel.products_truncated) ? ' <span class="badge lv-Rendah">Terpotong (>500 item di API)</span>' : '';
        h += '<p class="small muted">Diambil: ' + esc(fmtTime(gsel.fetched_at)) + truncNote + '</p>';
        h += '<div class="tablewrap"><table><thead><tr><th>Produk</th><th>Jenis</th><th>Kelas</th><th>Harga dasar (R$)</th></tr></thead><tbody>' + rows.map(function (r) {
          return '<tr><td>' + esc(r.name) + (r.gift ? ' <span class="pill">Gift</span>' : '') + '</td><td>' + (r.kind === 'pass' ? 'Game pass' : 'Developer product') + '</td><td>' + esc(L.class_labels[r.cls] || r.cls) + '</td><td>' + nf(r.price) + '</td></tr>';
        }).join('') + '</tbody></table></div><p class="small muted">' + gsel.n_pass + ' game pass dan ' + gsel.n_product + ' developer product tercatat (' + rows.length + ' valid dijual, ' + filteredRows.length + ' dummy/iklan/kosong disaring dari median).</p>';
        if (filteredRows.length) {
          h += '<details class="small"><summary>Lihat ' + filteredRows.length + ' item disaring (iklan/tes/≥50rb R$/kosong)</summary><ul class="list">' +
            filteredRows.slice(0, 30).map(function (r) { return '<li>' + esc(r.name) + ' (' + nf(r.price) + ' R$ — ' + esc(r.filtered_reason) + ')</li>'; }).join('') + '</ul></details>';
        }
      }
      var lp = [];
      try { lp = JSON.parse(localStorage.getItem('ri.localprices') || '[]'); } catch (e) { lp = []; }
      h += '<h2>Audit harga lokal HP Indonesia ' + estChip('Audit harga lokal HP Indonesia', ['Data primer yang dicatat tim langsung dari layar HP Android akun Indonesia untuk membandingkan harga dasar API vs harga setelah Regional Pricing. Disimpan lokal di browser ini.']) + ' ' + factChip('regional_pricing_limits') + '</h2>';
      h += '<div class="card noprint"><div class="fields">' +
        '<label>Nama game<input id="lp-game" placeholder="mis. 99 Nights"></label>' +
        '<label>Nama item<input id="lp-item" placeholder="mis. VIP / Revive"></label>' +
        '<label>Harga API (R$)<input id="lp-base" type="number" min="1"></label>' +
        '<label>Harga HP ID (R$)<input id="lp-id" type="number" min="1"></label>' +
        '<label>Catatan<input id="lp-note" placeholder="mis. muncul di menit ke-2"></label>' +
        '</div><p style="margin-top:8px"><button class="btn" id="lp-add">Simpan observasi</button> ' +
        (lp.length ? '<button class="btn ghost" id="lp-exp">Ekspor JSON</button> <button class="btn ghost" id="lp-clr">Hapus</button>' : '') + '</p>';
      if (lp.length) {
        h += '<div class="tablewrap"><table><thead><tr><th>Game</th><th>Item</th><th>Harga API</th><th>Harga HP ID</th><th>Diskon</th><th>Catatan</th></tr></thead><tbody>' +
          lp.map(function (r) {
            var disc = r.base > 0 && r.local != null ? (1 - r.local / r.base) : null;
            return '<tr><td>' + esc(r.game) + '</td><td>' + esc(r.item) + '</td><td>' + nf(r.base) + ' R$</td><td>' + nf(r.local) + ' R$</td><td>' + pct(disc, 0) + '</td><td class="small">' + esc(r.note || '') + '</td></tr>';
          }).join('') + '</tbody></table></div>';
      } else {
        h += '<p class="small muted">Belum ada observasi harga HP Indonesia.</p>';
      }
      h += '</div>';
      $('#compbody').innerHTML = h;
      Array.prototype.forEach.call(document.querySelectorAll('#gamesel button'), function (b) {
        b.onclick = function () { S.selGame = b.getAttribute('data-g'); drawComp(); };
      });
      var lpAdd = $('#lp-add');
      if (lpAdd) lpAdd.onclick = function () {
        var gm = ($('#lp-game').value || '').trim(), it = ($('#lp-item').value || '').trim();
        var bs = Number($('#lp-base').value), lc = Number($('#lp-id').value), nt = ($('#lp-note').value || '').trim();
        if (!gm || !it || !(bs > 0) || !(lc > 0)) return;
        lp.push({ at: new Date().toISOString().slice(0, 10), game: gm, item: it, base: bs, local: lc, note: nt });
        localStorage.setItem('ri.localprices', JSON.stringify(lp));
        drawComp();
      };
      var lpExp = $('#lp-exp');
      if (lpExp) lpExp.onclick = function () {
        var a = document.createElement('a');
        a.href = URL.createObjectURL(new Blob([JSON.stringify(lp, null, 2)], { type: 'application/json' }));
        a.download = 'audit-harga-lokal-id.json';
        a.click();
      };
      var lpClr = $('#lp-clr');
      if (lpClr) lpClr.onclick = function () { localStorage.removeItem('ri.localprices'); drawComp(); };
    });
  }

  /* ---------- 5. Minggu Ini ---------- */
  function lineChart(series, t, opts) {
    opts = opts || {};
    var W = 680, H = opts.h || 220, P = 36;
    var all = [];
    series.forEach(function (s) { s.values.forEach(function (v) { if (v != null) all.push(v); }); });
    if (!all.length || t.length < 2) return '<p class="muted small">Riwayat live belum cukup. Titik baru masuk tiap ±5 menit.</p>';
    var mx = Math.max.apply(null, all) || 1;
    var colors = ['#00665e', '#1d5fa8', '#a3530f', '#7b4bb3', '#c2185b', '#5a6d79'];
    var sx = function (i) { return P + i / (t.length - 1) * (W - 2 * P); }, sy = function (v) { return H - P + 6 - v / mx * (H - 2 * P); };
    var svg = '<svg viewBox="0 0 ' + W + ' ' + H + '" width="100%">';
    svg += '<text x="' + P + '" y="14" font-size="11" fill="#5a6d79">maks ' + nf(mx) + '</text>';
    series.forEach(function (s, si) {
      var d = '', pen = false;
      s.values.forEach(function (v, i) { if (v == null) { pen = false; return; } d += (pen ? 'L' : 'M') + sx(i).toFixed(1) + ' ' + sy(v).toFixed(1) + ' '; pen = true; });
      svg += '<path d="' + d + '" fill="none" stroke="' + colors[si % colors.length] + '" stroke-width="1.8"/>';
    });
    svg += '<text x="' + P + '" y="' + (H - 4) + '" font-size="11" fill="#5a6d79">' + esc(fmtTime(t[0])) + '</text>';
    svg += '<text x="' + (W - P) + '" y="' + (H - 4) + '" font-size="11" fill="#5a6d79" text-anchor="end">' + esc(fmtTime(t[t.length - 1])) + '</text></svg>';
    var legend = series.map(function (s, si) { return '<span class="pill" style="background:#fff;border:1px solid ' + colors[si % colors.length] + ';color:' + colors[si % colors.length] + '">' + esc(s.name) + '</span>'; }).join(' ');
    return svg + '<div>' + legend + '</div>';
  }
  function pageMinggu() {
    var L = S.latest;
    var h = '<h1>Minggu Ini</h1><p class="muted">Ringkasan perubahan Indonesia (HP standar) dan pantauan live global. Maksimal 5 peringatan.</p>';
    if (!L.alerts.length) h += '<div class="card">Tidak ada perubahan penting saat ini.</div>';
    L.alerts.forEach(function (a) {
      h += '<div class="alert ' + esc(a.level) + '"><b>' + esc(a.title) + '</b> ' + chip(a.label, a.uid ? provChart(L.default_key, ['top-earning'], { title: 'Sumber peringatan' }) : { title: 'Kualitas data', lines: ['Dihitung dari waktu snapshot terakhir.'] }) +
        '<div class="small">' + esc(a.detail) + (a.uid ? ' ' + gameLink(a.uid) : '') + '</div><div class="act">→ ' + esc(a.action) + '</div></div>';
    });
    var dev = S.device || 'high_end_phone';
    var overOk = !L.overindex_ok || L.overindex_ok[dev] !== false;
    var over = ((L.overindex || {})[dev] || []).filter(function (r) { return r.all_rank == null; }).slice(0, 12);
    var devOpts = (L.devices || []).map(function (d) { return '<button data-mdev="' + d[0] + '" class="' + (dev === d[0] ? 'on' : '') + '">' + esc(d[1]) + '</button>'; }).join('');
    h += '<h2>Laku di Indonesia (' + esc(dName(dev)) + '), tidak masuk 200 besar global ' + chip('HITUNGAN', provChart('id|' + dev, ['top-earning'], { title: 'Perbandingan Top Earning Indonesia vs global', formula: 'Game organik di Top Earning Indonesia 1–100 yang tidak ada di Top Earning global 1–200 (perangkat sama).', links: chartLinks('id|' + dev, ['top-earning']).concat(chartLinks('all|' + dev, ['top-earning'])) })) + '</h2>';
    if (devOpts) h += '<div class="seg noprint" id="mdev">' + devOpts + '</div>';
    setTimeout(function () {
      Array.prototype.forEach.call(document.querySelectorAll('#mdev button'), function (b) {
        b.onclick = function () { S.device = b.getAttribute('data-mdev'); localStorage.setItem('ri.device', S.device); var fd = $('#f-device'); if (fd) fd.value = S.device; render(true); };
      });
    }, 0);
    h += over.length ? '<div class="tablewrap"><table><thead><tr><th>Game</th><th>Peringkat Indonesia</th><th>Genre</th><th>Umur (hari)</th></tr></thead><tbody>' + over.map(function (r) {
      var g = game(r.uid);
      return '<tr><td>' + gameLink(r.uid) + '</td><td>' + r.id_rank + '</td><td>' + esc(g.l2 ? g.l1 + SEP + g.l2 : g.l1) + '</td><td>' + nf(g.age_days) + '</td></tr>';
    }).join('') + '</tbody></table></div>' : '<p class="muted">' + (overOk ? 'Tidak ada.' : 'Chart Indonesia atau global gagal diambil di snapshot ini, jadi perbandingan ditunda sampai snapshot berikutnya.') + '</p>';
    var live = S.live;
    h += '<h2>Jumlah pemain 48 jam terakhir ' + chip('HITUNGAN', { title: 'Data live', formula: 'Jumlah pemain serentak global per kategori, hanya dari game yang dipantau (Top Earning Indonesia & global, Top Playing Now, Trending Indonesia). Bukan total seluruh kategori.', lines: ['Diambil tiap ±5 menit dari games.roblox.com/v1/games (kolom playing).'], links: [{ href: 'https://games.roblox.com/v1/games?universeIds=7326934954', text: 'Contoh endpoint detail game (FAKTA)' }] }) + '</h2>';
    if (live && live.t && live.t.length) {
      var catNames = Object.keys(live.cat || {}).sort(function (a, b) {
        var la = live.cat[a][live.cat[a].length - 1] || 0, lb = live.cat[b][live.cat[b].length - 1] || 0; return lb - la;
      }).slice(0, 6);
      h += '<div class="card">' + lineChart(catNames.map(function (c) { return { name: c, values: live.cat[c] }; }), live.t) + '</div>';
      var ids = Object.keys(live.g || {}).slice(0, 10);
      h += '<div class="tablewrap"><table><thead><tr><th>Game</th><th>Sekarang</th><th>48 jam</th></tr></thead><tbody>' + ids.map(function (id) {
        var v = live.g[id], last = v.filter(function (x) { return x != null; }).pop();
        return '<tr><td>' + gameLink(id) + '<div class="small muted">' + esc((live.genre || {})[id] || '') + '</div></td><td>' + nf(last) + '</td><td>' + sparkline(v, 160, 28) + '</td></tr>';
      }).join('') + '</tbody></table></div>';
    } else {
      h += '<p class="muted">Data live belum ada.</p>';
    }
    var ctx = L.context_charts || {};
    var ctxKeys = Object.keys(ctx);
    if (ctxKeys.length) {
      h += '<h2>Chart konteks tambahan ' + chip('FAKTA', { title: 'Chart konteks tambahan', lines: ['Diambil dari explore-api Roblox sebagai konteks sosial & paid-access. Tidak dipakai dalam rumus skor kategori.'] }) + '</h2>';
      ctxKeys.forEach(function (ck) {
        var cc = ctx[ck];
        h += '<details class="card"><summary>' + esc((cc.display || ck) + ' (' + ck.split('|')[0].toUpperCase() + ')') + '</summary><p class="small muted">' + esc(cc.applied || 'global') + ' · diambil ' + esc(fmtTime(cc.fetched_at)) + '</p>' +
          '<ol class="steps">' + (cc.uids || []).slice(0, 10).map(function (u) {
            var gm = game(u);
            return '<li>' + gameLink(u) + ' <span class="small muted">(' + esc(gm.l2 || gm.l1 || '–') + ', CCU ' + nf(gm.ccu) + ')</span></li>';
          }).join('') + '</ol></details>';
      });
    }
    return h;
  }

  /* ---------- 6. Game Kita ---------- */
  var CSV_COLS = ['tanggal', 'dau', 'pengguna_baru', 'retensi_d1_persen', 'retensi_d7_persen', 'menit_sesi_rata2', 'pembayar', 'robux_diperoleh'];
  function pageGameKita() {
    var L = S.latest, fx = (L.fx && L.fx.idr_per_usd) || ((factById('jisdor_fallback') || {}).value) || 0;
    var stored = localStorage.getItem('ri.ourgame');
    var parsedStored = null, storedErr = false;
    if (stored) {
      try { parsedStored = JSON.parse(stored); } catch (e) { storedErr = true; }
    }
    var h = '<h1>Game Kita</h1><p class="muted">Belum ada game yang rilis. Setelah rilis, salin angka dari Creator Analytics ke template CSV di bawah. File diproses hanya di browser ini dan tidak pernah diunggah ke repo publik.</p>';
    h += '<div class="card noprint"><p><button class="btn ghost" id="tpl">Unduh template CSV</button> <label class="btn ghost" style="display:inline-block">Impor CSV <input type="file" id="csv" accept=".csv,text/csv" hidden></label> ' +
      (stored ? '<button class="btn ghost" id="clr">Hapus data tersimpan</button>' : '') + '</p></div>';
    h += '<div id="ourgame">' + (storedErr ? '<p class="muted">Data tersimpan rusak dan tidak dapat dibaca. Klik Hapus data tersimpan lalu impor ulang.</p>' : (parsedStored ? ourGameView(parsedStored) : '<p class="muted">Belum ada data game.</p>')) + '</div>';
    h += '<h2>Kalkulator pendapatan ' + estChip('Kalkulator', ['Semua input perilaku (DAU, persen pembayar, belanja per pembayar, biaya) adalah asumsi. Bagian kreator 70%, tarif DevEx, dan kurs JISDOR adalah FAKTA.']) + '</h2>';
    h += '<div class="card"><div class="fields">' +
      '<label>DAU rata-rata<input class="calc" id="c-dau" type="number" min="0" value="1000"></label>' +
      '<label>Pembayar per hari (%)<input class="calc" id="c-pay" type="number" min="0" max="100" step="0.1" value="1"></label>' +
      '<label>R$ per pembayar per hari<input class="calc" id="c-rpp" type="number" min="0" value="80"></label>' +
      '<label>Bagian kreator (%) ' + factChip('creator_share_game') + '<input class="calc" id="c-share" type="number" min="0" max="100" value="70"></label>' +
      '<label>Tarif DevEx (US$/R$) ' + factChip('devex_rate') + '<input class="calc" id="c-devex" type="number" step="0.0001" value="0.0038"></label>' +
      '<label>Kurs (Rp/US$) ' + (L.fx ? chip('FAKTA', { title: 'Kurs JISDOR ' + L.fx.date, lines: ['Diambil otomatis ' + fmtTime(L.fx.fetched_at) + '.'], links: [{ href: L.fx.url, text: L.fx.url }] }) : factChip('jisdor_fallback')) +
      '<input class="calc" id="c-fx" type="number" value="' + fx + '"></label>' +
      '<label>Biaya 30 hari (Rp)<input class="calc" id="c-cost" type="number" min="0" value="0"></label>' +
      '</div><div id="c-out" style="margin-top:12px"></div></div>';
    var protos = [];
    try { protos = JSON.parse(localStorage.getItem('ri.proto') || '[]'); } catch (e) { protos = []; }
    h += '<h2>Log uji prototipe tim (kalibrasi kecocokan tim) ' + estChip('Kalibrasi empiris', ['Catat waktu pengerjaan nyata, bug berat, dan FPS di HP Android saat menguji prototipe 3–5 hari sebelum mengubah rubrik team_fit.json.']) + '</h2>';
    h += '<div class="card noprint"><div class="fields">' +
      '<label>Genre / Konsep<input id="pr-genre" placeholder="mis. Survival / Piket Malam"></label>' +
      '<label>Jam kerja tim<input id="pr-hours" type="number" min="1"></label>' +
      '<label>FPS HP standar<input id="pr-fps" type="number" min="1"></label>' +
      '<label>Hambatan utama<input id="pr-bug" placeholder="mis. AI macet di tangga"></label>' +
      '</div><p style="margin-top:8px"><button class="btn" id="pr-add">Catat uji prototipe</button> ' +
      (protos.length ? '<button class="btn ghost" id="pr-exp">Ekspor JSON</button> <button class="btn ghost" id="pr-clr">Hapus</button>' : '') + '</p>' +
      (protos.length ? '<div class="tablewrap"><table><thead><tr><th>Tanggal</th><th>Genre / Konsep</th><th>Jam</th><th>FPS HP</th><th>Hambatan</th></tr></thead><tbody>' +
        protos.map(function (r) { return '<tr><td>' + esc(r.at) + '</td><td>' + esc(r.genre) + '</td><td>' + nf(r.hours) + '</td><td>' + nf(r.fps) + '</td><td class="small">' + esc(r.bug) + '</td></tr>'; }).join('') +
        '</tbody></table></div>' : '<p class="small muted">Belum ada catatan uji prototipe.</p>') + '</div>';
    return h;
  }
  function splitCSVLine(line, delim) {
    var out = [], cur = '', inQ = false;
    for (var i = 0; i < line.length; i++) {
      var ch = line[i];
      if (ch === '"') {
        if (inQ && line[i + 1] === '"') { cur += '"'; i++; }
        else inQ = !inQ;
      } else if (ch === delim && !inQ) {
        out.push(cur.trim()); cur = '';
      } else {
        cur += ch;
      }
    }
    out.push(cur.trim());
    return out;
  }
  function parseCSV(text) {
    var lines = String(text || '').replace(/^\uFEFF/, '').replace(/\r/g, '').split('\n').filter(function (l) { return l.trim(); });
    if (!lines.length) return { rows: [], warnings: [] };
    var delim = (lines[0].split(';').length > lines[0].split(',').length) ? ';' : ',';
    var head = splitCSVLine(lines[0], delim).map(function (x) { return x.toLowerCase(); });
    var warnings = [], badCells = 0;
    var rows = lines.slice(1).map(function (l) {
      var cells = splitCSVLine(l, delim), row = {};
      head.forEach(function (hname, i) {
        var v = (cells[i] || '').trim();
        if (hname === 'tanggal') { row[hname] = v; return; }
        if (v === '') { row[hname] = null; return; }
        var cleaned = v.replace('%', '').trim();
        if (delim === ';') cleaned = cleaned.replace(/\./g, '').replace(',', '.');
        var num = Number(cleaned);
        if (isNaN(num)) { badCells++; row[hname] = null; } else row[hname] = num;
      });
      return row;
    }).filter(function (r) { return r.tanggal; });
    if (badCells) warnings.push(badCells + ' sel angka gagal dibaca dan diabaikan.');
    return { rows: rows, warnings: warnings };
  }
  function ourGameView(parsed) {
    var rows = Array.isArray(parsed) ? parsed : ((parsed && parsed.rows) || []);
    var warnings = (!Array.isArray(parsed) && parsed && parsed.warnings) ? parsed.warnings : [];
    if (!rows.length) return '<p class="muted">CSV kosong atau kolom tanggal tidak ditemukan.</p>';
    var byDate = {};
    rows.forEach(function (r) { if (r.tanggal) byDate[r.tanggal] = r; });
    var uniq = Object.keys(byDate).sort().map(function (d) { return byDate[d]; });
    var last7 = uniq.slice(-7);
    var avg = function (f) { var v = last7.map(function (r) { return r[f]; }).filter(function (x) { return x != null && !isNaN(x); }); return v.length ? v.reduce(function (a, b) { return a + b; }, 0) / v.length : null; };
    var wavg = function (f, wField) {
      var num = 0, den = 0;
      last7.forEach(function (r) {
        var v = r[f], w = r[wField];
        if (v != null && !isNaN(v) && w != null && !isNaN(w) && w > 0) { num += v * w; den += w; }
      });
      return den > 0 ? { val: num / den, weighted: true } : { val: avg(f), weighted: false };
    };
    var dau = avg('dau'), newU = avg('pengguna_baru'), sess = wavg('menit_sesi_rata2', 'dau');
    var d1Obj = wavg('retensi_d1_persen', 'pengguna_baru'), d7Obj = wavg('retensi_d7_persen', 'pengguna_baru');
    var d1 = d1Obj.val, d7 = d7Obj.val, payers = avg('pembayar'), robux = avg('robux_diperoleh');
    var conv = dau && payers != null ? payers / dau : null, arpdau = dau && robux != null ? robux / dau : null;
    var row = function (name, val, target, ok, label, prov) {
      return '<tr><td>' + name + ' ' + chip(label, prov) + '</td><td>' + val + '</td><td>' + target + '</td><td>' + (ok == null ? '–' : (ok ? '<span class="badge lv-Tinggi">tercapai</span>' : '<span class="badge lv-Rendah">belum</span>')) + '</td></tr>';
    };
    var internal = { title: 'Ambang internal', lines: ['Ambang usulan analis untuk game pertama, bukan standar Roblox. Ganti dengan pembanding "similar experiences" di Creator Analytics setelah tersedia.'] };
    var notes = warnings.slice();
    if (!d1Obj.weighted && d1 != null) notes.push('Kolom pengguna_baru kosong/nol, sehingga retensi D1/D7 memakai rata-rata tak tertimbang.');
    return (notes.length ? '<p class="small muted">Catatan impor: ' + esc(notes.join(' ')) + '</p>' : '') +
      '<div class="tablewrap"><table><thead><tr><th>KPI (rata-rata 7 hari terakhir)</th><th>Nilai</th><th>Target</th><th>Status</th></tr></thead><tbody>' +
      row('Pengguna harian (DAU)', nf(dau), '≥5.000 DAU (atau 10% teratas DAU / 30 game terbanyak dimainkan)', dau == null ? null : dau >= 5000, 'FAKTA', provFact('chart_eligibility')) +
      row('Pengguna baru / hari', nf(newU), '–', null, 'HITUNGAN', { title: 'Pengguna baru', formula: 'Rata-rata pengguna_baru 7 hari terakhir.' }) +
      row('Durasi sesi rata-rata', sess.val == null ? '–' : nf(sess.val, 1) + ' menit', '–', null, 'HITUNGAN', { title: 'Durasi sesi', formula: sess.weighted ? 'Rata-rata tertimbang DAU.' : 'Rata-rata baris.' }) +
      row('Retensi D1' + (d1Obj.weighted ? ' (tertimbang)' : ''), d1 == null ? '–' : nf(d1, 1) + '%', '≥15%', d1 == null ? null : d1 >= 15, 'BUKAN FAKTA', internal) +
      row('Retensi D7' + (d7Obj.weighted ? ' (tertimbang)' : ''), d7 == null ? '–' : nf(d7, 1) + '%', '≥5%', d7 == null ? null : d7 >= 5, 'BUKAN FAKTA', internal) +
      row('Konversi pembayar', pct(conv, 2), '–', null, 'HITUNGAN', { title: 'Konversi', formula: 'pembayar ÷ DAU' }) +
      row('Robux per DAU', nf(arpdau, 2), '–', null, 'HITUNGAN', { title: 'Robux per DAU', formula: 'robux_diperoleh ÷ DAU' }) +
      '</tbody></table></div><p class="small muted">' + uniq.length + ' hari data unik, terakhir ' + esc(uniq[uniq.length - 1].tanggal) + '.</p>';
  }
  function afterGameKita() {
    var tpl = $('#tpl');
    if (tpl) tpl.onclick = function () {
      var csv = CSV_COLS.join(',') + '\n2027-01-01,0,0,0,0,0,0,0\n';
      var a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
      a.download = 'template-game-kita.csv';
      a.click();
    };
    var inp = $('#csv');
    if (inp) inp.onchange = function () {
      var f = inp.files[0];
      if (!f) return;
      f.text().then(function (t) { var parsed = parseCSV(t); localStorage.setItem('ri.ourgame', JSON.stringify(parsed)); render(true); });
    };
    var clr = $('#clr');
    if (clr) clr.onclick = function () { localStorage.removeItem('ri.ourgame'); render(true); };
    Array.prototype.forEach.call(document.querySelectorAll('.calc'), function (el) { el.oninput = calc; });
    calc();
    var prAdd = $('#pr-add');
    if (prAdd) prAdd.onclick = function () {
      var g = ($('#pr-genre').value || '').trim(), hrs = Number($('#pr-hours').value), fps = Number($('#pr-fps').value), bug = ($('#pr-bug').value || '').trim();
      if (!g || !(hrs > 0)) return;
      var list = [];
      try { list = JSON.parse(localStorage.getItem('ri.proto') || '[]'); } catch (e) { list = []; }
      list.push({ at: new Date().toISOString().slice(0, 10), genre: g, hours: hrs, fps: fps || null, bug: bug });
      localStorage.setItem('ri.proto', JSON.stringify(list));
      render(true);
    };
    var prExp = $('#pr-exp');
    if (prExp) prExp.onclick = function () {
      var a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([localStorage.getItem('ri.proto') || '[]'], { type: 'application/json' }));
      a.download = 'kalibrasi-prototipe.json';
      a.click();
    };
    var prClr = $('#pr-clr');
    if (prClr) prClr.onclick = function () { localStorage.removeItem('ri.proto'); render(true); };
  }
  function calc() {
    var g = function (id) { var v = Number(($('#' + id) || {}).value); return isNaN(v) ? 0 : v; };
    var dau = g('c-dau'), pay = g('c-pay') / 100, rpp = g('c-rpp'), share = g('c-share') / 100, devex = g('c-devex'), fx = g('c-fx'), cost = g('c-cost');
    var unit = pay * rpp * 30 * share;
    var earned = dau * unit, usd = earned * devex, idr = usd * fx;
    var be = unit > 0 && devex > 0 && fx > 0 ? Math.ceil(cost / (unit * devex * fx)) : null;
    var need = unit > 0 ? Math.ceil(30000 / unit) : null;
    var out = $('#c-out');
    if (!out) return;
    out.innerHTML = '<div class="kpis"><div class="kpi"><b>' + nf(earned) + '</b><span>Earned Robux / 30 hari</span></div><div class="kpi"><b>US$' + nf(usd, 2) + '</b><span>Nilai DevEx</span></div><div class="kpi"><b>Rp' + nf(idr) + '</b><span>Sebelum biaya & pajak</span></div><div class="kpi"><b>' + (be == null ? '–' : nf(be)) + '</b><span>DAU titik impas</span></div></div>' +
      '<p class="small">Rumus: DAU × pembayar% × R$ per pembayar × 30 × bagian kreator × tarif DevEx × kurs. ' + (earned >= 30000 ? 'Saldo 30 hari mencapai contoh ambang 30.000 Earned Robux.' : 'Belum mencapai contoh ambang 30.000 Earned Robux; butuh sekitar ' + (need == null ? '–' : nf(need)) + ' DAU dengan asumsi ini.') + ' ' + factChip('devex_threshold') + '</p>' +
      '<p class="small muted">Catatan realisasi Indonesia: harga katalog pembanding adalah harga dasar global; dengan <i>Regional Pricing</i> (diskon hingga 70%, sekitar Rp' + nf(idr * 0.3) + ' s/d Rp' + nf(idr) + '), pakai hasil Audit Harga Lokal HP Indonesia di tab Pembanding untuk mengisi R$ per pembayar. Penghasilan tambahan organik dapat berasal dari Creator Rewards (5 R$/hari per Active Spender). ' + factChip('regional_pricing_limits') + ' ' + factChip('creator_rewards') + '</p>';
  }

  /* ---------- 7. Rencana Aksi ---------- */
  function pageRencana() {
    var L = S.latest, D = L.decision;
    if (!D) return '<div class="card">Belum ada keputusan.</div>';
    var P = D.plan || {}, c = D.confidence || { level: 'Rendah', gates: [] };
    var title = D.level2 ? D.level2.genre : D.level1.genre;
    var h = '<p class="noprint"><button class="btn" onclick="window.print()">Cetak / simpan PDF</button></p>';
    h += '<h1>Rencana Aksi: ' + esc(title) + '</h1><p class="muted">Dibuat otomatis ' + fmtTime(L.generated_at) + ' dari data ' + esc(keyName(D.key)) + '. Keyakinan: <span class="badge lv-' + c.level + '">' + c.level + '</span>. ' + esc(D.basis.note) + '</p>';
    h += '<div class="card"><h2>1. Kenapa kategori ini</h2><ol class="steps">' + D.reasons.map(function (r) { return '<li>' + esc(r.text) + ' ' + staticChip(r.label) + '</li>'; }).join('') + '</ol>' +
      (P.runner_up ? '<p class="small">Cadangan bila gagal: <b>' + esc(P.runner_up) + '</b>.</p>' : '') + '</div>';
    var mvp = P.mvp || {};
    h += '<div class="card"><h2>2. Lingkup MVP untuk 4 vibe coder ' + estChip('Lingkup MVP', ['Saran analis. Aset dari Creator Store atau AI, tanpa artist dan sound designer.']) + '</h2>' +
      '<p><b>Loop inti:</b> ' + esc(mvp.loop) + '</p><h3>Wajib ada</h3><ul class="list">' + (mvp.fitur || []).map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ul>' +
      '<h3>Jangan dulu</h3><ul class="list">' + (mvp.hindari || []).map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ul></div>';
    h += '<div class="card"><h2>3. Acuan dari pembanding ' + staticChip('HITUNGAN') + '</h2><ul class="list">' +
      '<li>Median kapasitas server: <b>' + nf(P.server_size) + ' pemain</b>.</li>' +
      '<li>Median hari sejak update terakhir: <b>' + nf(P.update_days, 1) + ' hari</b>. Rencanakan ritme update yang setara.</li>' +
      '<li>Pembanding: ' + (P.comparables || []).map(gameLink).join(', ') + '.</li></ul></div>';
    var shop = P.shop || [];
    h += '<div class="card"><h2>4. Toko awal ' + estChip('Rekomendasi toko', ['Harga disarankan = median harga pembanding (HITUNGAN dari harga FAKTA) yang dibulatkan ke titik harga umum (BUKAN FAKTA).', 'Harga adalah harga dasar global; harga regional otomatis menyesuaikan untuk game pass.']) + '</h2>';
    h += shop.length ? '<div class="tablewrap"><table><thead><tr><th>Produk</th><th>Jenis</th><th>Dijual oleh pembanding</th><th>Median (p25–p75)</th><th>Saran harga</th></tr></thead><tbody>' + shop.map(function (s) {
      return '<tr><td>' + esc(s.label) + '<div class="small muted">contoh: ' + s.examples.map(function (e) { return esc(e.name); }).join('; ') + '</div></td><td>' + esc(s.kind) + '</td><td>' + s.games + ' dari ' + s.n_games + '</td><td>' + nf(s.median) + ' (' + nf(s.p25) + '–' + nf(s.p75) + ')</td><td><b>' + nf(s.suggested) + ' R$</b></td></tr>';
    }).join('') + '</tbody></table></div>' : '<p class="muted">Katalog pembanding belum terkumpul.</p>';
    h += '<p class="small">Jaga agar produk tidak menjual kemenangan langsung atas pemain lain dan tampilkan peluang gacha bila ada.</p></div>';
    h += '<div class="card"><h2>5. Checklist rilis</h2><ul class="list">' +
      '<li>Pilih genre dan sub-genre yang tepat sejak awal; Roblox memakainya untuk chart per genre dan perubahannya bisa butuh beberapa hari. ' + factChip('genre_sorts') + ' ' + factChip('genre_delay') + '</li>' +
      '<li>Tampilkan harga lewat GetProductInfoAsync. Harga yang ditulis mati di UI tidak ikut harga regional. ' + factChip('hardcoded_price') + ' ' + factChip('regional_pricing') + '</li>' +
      '<li>Uji di HP entry-level; urutan chart dihitung terpisah per perangkat. ' + factChip('chart_filters') + '</li>' +
      '<li>Target pertama: minimal 5.000 pengguna harian (atau 10% teratas DAU / 30 game terbanyak dimainkan) agar bisa masuk chart Top Earning dan Top Revisited. ' + factChip('chart_eligibility') + '</li></ul></div>';
    var internal = estChip('Target internal', ['Ambang usulan analis, bukan standar Roblox. Setelah rilis, ganti dengan pembanding di Creator Analytics.']);
    h += '<div class="card"><h2>6. Target 30 / 60 / 90 hari</h2><table class="left"><tbody>' +
      '<tr><td><b>Hari 30</b></td><td>Prototipe dimainkan 20 pemain uji di HP. ≥70% menyelesaikan aksi inti pertama dalam 3 menit. ' + internal + '</td></tr>' +
      '<tr><td><b>Hari 60</b></td><td>Rilis publik dengan toko 3 produk. Retensi D1 ≥15% dan D7 ≥5% pada ≥500 pemain baru. ' + internal + '</td></tr>' +
      '<tr><td><b>Hari 90</b></td><td>≥5.000 pengguna harian (syarat masuk chart). ' + factChip('chart_eligibility') + '</td></tr></tbody></table></div>';
    h += '<div class="card"><h2>7. Kapan berhenti atau ganti arah ' + estChip('Kriteria berhenti', ['Aturan analis untuk membatasi kerugian waktu.']) + '</h2><ul class="list">' +
      '<li>Bila aktivasi &lt;70% setelah dua kali perbaikan petunjuk: sederhanakan aksi inti.</li>' +
      '<li>Bila D1 &lt;10% setelah dua iterasi loop inti dengan ≥500 pemain baru: pindah ke kategori cadangan' + (P.runner_up ? ' (<b>' + esc(P.runner_up) + '</b>)' : '') + '.</li>' +
      '<li>Bila keyakinan dashboard turun ke Sedang atau Rendah karena kategori pilihan keluar dari 3 besar selama 2 minggu: tinjau ulang sebelum menambah konten.</li></ul></div>';
    h += '<div class="card"><h2>8. Keputusan untuk empat konsep yang ada ' + estChip('Pemetaan konsep', ['Konsep dipetakan ke genre Roblox oleh analis berdasarkan dokumen desain.']) + '</h2><div class="tablewrap"><table><thead><tr><th>Konsep</th><th>Genre</th><th>Peringkat kategori</th><th>Keputusan</th></tr></thead><tbody>' +
      (L.concepts || []).map(function (x) {
        return '<tr><td>' + esc(x.name) + '<div class="small muted">' + esc(x.why_map) + '</div></td><td>' + esc(x.l2) + '</td><td>' + (x.rank ? '#' + x.rank : '–') + '</td><td><b>' + esc(x.verdict) + '</b><div class="small">' + esc(x.reason) + '</div></td></tr>';
      }).join('') + '</tbody></table></div>';
    var anyMatch = (L.concepts || []).some(function (x) { return x.l1 === D.level1.genre; });
    if (!anyMatch) h += '<p><b>Arah baru:</b> tidak ada konsep yang berada di kategori pilihan. Ide cerita dan tema lokal (sekolah, desa, gamelan) bisa dipakai ulang sebagai tema visual di dalam ' + esc(title) + ', tanpa mengubah loop inti yang terbukti laku.</p>';
    h += '</div>';
    return h;
  }

  /* ---------- 8. Sumber & Metode ---------- */
  function pageSumber() {
    var L = S.latest, F = L.facts || {};
    var h = '<h1>Sumber & Metode</h1>';
    h += '<div class="card"><h2>Arti label</h2><ul class="list"><li>' + staticChip('FAKTA') + ' Angka atau teks dari sumber resmi (Roblox, Bank Indonesia, GitHub), dengan link langsung dan arsip.</li>' +
      '<li>' + staticChip('HITUNGAN') + ' Dihitung dari FAKTA dengan rumus yang ditampilkan. Bisa dihitung ulang dari arsip.</li>' +
      '<li>' + staticChip('BUKAN FAKTA') + ' Estimasi pihak ketiga, asumsi, bobot, rubrik, atau saran. Selalu disertai alasan.</li></ul>' +
      '<p class="small">Bila satu input berlabel BUKAN FAKTA, hasilnya ikut BUKAN FAKTA.</p></div>';
    if (L.status === 'ok') {
      var q = L.quality || {};
      var comp = q.completeness || {};
      var extraH = 0;
      if (comp.built_at) {
        var elapsedM = minutesAgo(comp.built_at);
        if (elapsedM != null && elapsedM > 60) extraH = Math.floor(elapsedM / 60);
      }
      var liveExp = (comp.expected || 0) + extraH;
      var liveComp = liveExp > 0 ? (comp.got || 0) / liveExp : comp.ratio;
      var compText = pct(comp.ratio) + ' (' + nf(comp.got) + ' dari ' + nf(comp.expected) + ' jam saat build)';
      if (extraH > 0) compText += ' • perkiraan kini: <b>' + pct(liveComp) + '</b> (' + nf(comp.got) + ' dari ' + nf(liveExp) + ' jam)';
      var qf = q.quality_flags || {};
      var qfNote = (qf.short_te_charts && qf.short_te_charts.length ? qf.short_te_charts.length + ' chart Top Earning <100 item; ' : '') +
        (qf.short_rev_charts && qf.short_rev_charts.length ? qf.short_rev_charts.length + ' chart Top Revisited <50 item' : '');
      h += '<div class="card"><h2>Kualitas data</h2><table class="left"><tbody>' +
        '<tr><td>Kelengkapan snapshot per jam (14 hari)</td><td>' + compText + '; target ≥95%</td></tr>' +
        '<tr><td>Chart berhasil di snapshot terakhir</td><td>' + nf(q.charts && q.charts.ok) + ' dari ' + nf(q.charts && q.charts.expected) +
          (q.charts && q.charts.partial && q.charts.partial.length ? ' (' + q.charts.partial.length + ' hanya sebagian halaman)' : '') +
          (qfNote ? '<div class="small muted">' + esc(qfNote) + '</div>' : '') + '</td></tr>' +
        '<tr><td>Katalog harga hari ini</td><td>' + (q.catalog ? nf((q.catalog.targets || 0) - (q.catalog.pending || 0)) + ' dari ' + nf(q.catalog.targets) + ' game; tanggal ' + esc(q.catalog.date || '–') + '; dicek lengkap ' + fmtTime(q.catalog.checked_at) + (q.catalog.truncated ? ' (' + q.catalog.truncated + ' terpotong 500 item)' : '') + (q.catalog.filtered_dummy ? ' (' + nf(q.catalog.filtered_dummy) + ' item dummy/iklan disaring)' : '') + (q.catalog.failed ? ' (' + q.catalog.failed + ' gagal)' : '') : '–') + '</td></tr>' +
        '<tr><td>Game tanpa data detail</td><td>' + nf(q.details && q.details.missing_detail) + ' dari ' + nf(q.details && q.details.games) + '</td></tr>' +
        '<tr><td>Duplikat / sponsor di chart</td><td>' + nf(q.duplicates) + ' duplikat · ' + nf(q.sponsored || 0) + ' sponsor (dikeluarkan dari metrik)</td></tr>' +
        '<tr><td>Jeda chart / live</td><td>' + nf(q.lag_hourly_min) + ' / ' + nf(q.lag_live_min) + ' menit</td></tr>' +
        '<tr><td>Ukuran repo data</td><td>' + nf((q.repo_bytes != null ? q.repo_bytes : (q.data_bytes || 0)) / 1048576, 1) + ' MB (checkout aktif ' + nf((q.data_bytes || 0) / 1048576, 1) + ' MB; peringatan di ' + nf((q.data_warn_bytes || 0) / 1048576) + ' MB)</td></tr>' +
        '<tr><td>Galat run terakhir</td><td class="small">' + esc(((q.errors || []).concat(q.run_errors || [])).slice(0, 5).join(' | ') || 'tidak ada') + '</td></tr>' +
        '</tbody></table></div>';
    }
    h += '<h2>Fakta resmi ' + staticChip('FAKTA') + '</h2><p class="small muted">Diperiksa otomatis tiap minggu: link harus hidup dan teks kutipan harus ada di halaman. Terakhir: ' + fmtTime(F.checked_at) + '.</p>';
    h += '<div class="tablewrap"><table class="left"><thead><tr><th>Fakta</th><th>Nilai</th><th>Status</th></tr></thead><tbody>' + ((F.official || {}).facts || []).map(function (f) {
      var st = f.status || {};
      var badge = st.status === 'ok' ? '<span class="badge lv-Tinggi">terverifikasi</span>' : (st.status === 'gagal' ? '<span class="badge lv-Rendah">gagal</span>' : (st.status === 'tidak_dicek' ? '<span class="badge lv-Sedang">diblokir bot</span>' : '<span class="badge lv-Sedang">belum dicek</span>'));
      return '<tr><td>' + esc(f.title) + ' ' + factChip(f.id) + '<div class="small muted">' + esc(f.used_for || '') + '</div></td><td>' + esc(String(f.value)) + (f.unit ? ' ' + esc(f.unit) : '') + '</td><td>' + badge + '</td></tr>';
    }).join('') + '</tbody></table></div>';
    h += '<h2>Estimasi pihak ketiga ' + staticChip('BUKAN FAKTA') + '</h2><p class="small muted">' + esc((F.estimates || {}).note || '') + '</p>';
    ((F.estimates || {}).estimates || []).forEach(function (e) {
      var est = e.status || {};
      var ebadge = est.status === 'ok' ? ' <span class="badge lv-Tinggi">link hidup</span>' : (est.status === 'gagal' ? ' <span class="badge lv-Rendah">link gagal</span>' : ' <span class="badge lv-Sedang">belum dicek</span>');
      h += '<details class="card"><summary>' + esc(e.title) + ' — ' + esc(e.source) + ebadge + '</summary><p class="small">Kenapa bukan fakta: ' + esc(e.why_not_fact) + '</p><table class="left"><tbody>' +
        e.rows.map(function (r) { return '<tr><td>' + esc(r[0]) + '</td><td style="text-align:right">' + nf(r[1], String(r[1]).indexOf('.') >= 0 ? 1 : 0) + ' ' + esc(e.unit) + '</td></tr>'; }).join('') +
        '</tbody></table><p class="small"><a href="' + esc(e.url) + '" target="_blank" rel="noopener">' + esc(e.url) + '</a> (diakses ' + esc(e.accessed) + (est.checked_at ? '; link dicek ' + fmtTime(est.checked_at) : '') + ')</p></details>';
    });
    if (L.status === 'ok') {
      h += '<h2>Rumus</h2><div class="card"><table class="left"><tbody>' + Object.keys(L.formulas).map(function (k) { return '<tr><td><b>' + esc(k) + '</b></td><td class="small">' + esc(L.formulas[k]) + '</td></tr>'; }).join('') + '</tbody></table></div>';
      h += '<h2>Aturan keputusan ' + staticChip('BUKAN FAKTA') + '</h2><div class="card small"><p>Set bobot: ' + Object.keys(L.weight_sets).map(function (id) { var w = L.weight_sets[id]; return '<b>' + esc(w.label) + '</b> ' + Object.keys(w.w).map(function (c) { return c + ' ' + w.w[c]; }).join(', '); }).join(' · ') + '</p>' +
        '<p>Syarat sampel: ≥' + L.min_n['1'] + ' game (genre) atau ≥' + L.min_n['2'] + ' game (sub-genre) di Top Earning 1–100.</p>' +
        '<p>Kalender musim: ' + (L.seasonal || []).map(function (s) { return esc(s.start + ' s/d ' + s.end + ': ' + s.label); }).join('; ') + '.</p>' +
        '<p>Dokumen lengkap: <a href="https://github.com/' + esc(L.repo) + '/blob/main/docs/aturan-keputusan.md" target="_blank" rel="noopener">docs/aturan-keputusan.md</a>.</p></div>';
    }
    h += '<h2>Batasan</h2><ul class="list"><li>Roblox tidak menerbitkan nominal pendapatan atau jumlah penjualan per game. Semua sinyal belanja berasal dari urutan Top Earning.</li>' +
      '<li>Jumlah pemain per game selalu global; filter negara hanya mengubah urutan chart. ' + factChip('playing_now_global') + '</li>' +
      '<li>Endpoint chart tidak didokumentasikan resmi dan bisa berubah tanpa pemberitahuan. Perubahan format akan memunculkan galat di panel kualitas data.</li>' +
      '<li>Harga dari API adalah harga dasar global. ' + factChip('regional_pricing') + '</li>' +
      '<li>Jadwal GitHub Actions minimal 5 menit dan bisa tertunda, jadi data tertinggal 5–15 menit. ' + factChip('actions_schedule') + '</li></ul>';
    return h;
  }

  load(true);
  setInterval(function () { load(false); }, 60000);
  setInterval(updateFresh, 30000);
})();
