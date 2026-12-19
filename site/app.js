/* Roblox Market Intel — dashboard. Tanpa library eksternal. */
(function () {
  'use strict';

  var S = { latest: null, live: null, history: null, catalog: null, charts: null, market: null, device: null,
    page: 'keputusan', selCat: null, selComp: null, selGame: null, setId: 'seimbang',
    gLevel: '1', gGenre: '', gCmpMode: 'markets', gScatterMode: 'age', gCatKind: 'product',
    gRegSim: false, gTrendMode: 'hourly', gSelUid: null };
  var PROV = new Map();
  var provSeq = 0;
  var TIPS = new Map();
  var tipSeq = 0;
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

  function tip(title, lines) {
    var id = 't' + (++tipSeq);
    TIPS.set(id, { title: title, lines: lines || [] });
    return ' data-tip="' + id + '"';
  }
  function getTipEl() {
    var el = $('#vg-tip');
    if (!el) {
      el = document.createElement('div');
      el.id = 'vg-tip';
      el.className = 'vg-tip';
      el.hidden = true;
      document.body.appendChild(el);
    }
    return el;
  }
  document.addEventListener('mousemove', function (e) {
    var t = e.target.closest('[data-tip]');
    var box = getTipEl();
    if (!t) { box.hidden = true; return; }
    var d = TIPS.get(t.getAttribute('data-tip'));
    if (!d) { box.hidden = true; return; }
    box.innerHTML = '<b>' + esc(d.title) + '</b>' + d.lines.map(function (l) { return '<div>' + esc(l) + '</div>'; }).join('');
    box.hidden = false;
    var x = Math.min(window.innerWidth - box.offsetWidth - 12, e.clientX + 14);
    var y = Math.min(window.innerHeight - box.offsetHeight - 12, e.clientY + 14);
    box.style.left = Math.max(8, x) + 'px';
    box.style.top = Math.max(8, y) + 'px';
  });
  function downloadCSV(filename, headers, rows) {
    var q = function (v) {
      var s = v == null ? '' : String(v);
      return /[",;\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
    };
    var csv = '\uFEFF' + headers.map(q).join(',') + '\n' + rows.map(function (r) { return r.map(q).join(','); }).join('\n');
    var a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    a.download = filename;
    a.click();
  }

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
  function ensureCharts() {
    if (S.charts) return Promise.resolve(S.charts);
    return getJSON('data/charts.json').catch(function () { return { hourly: { hours: [], series: {} }, diurnal: { hours: [], cat: {}, n: [] } }; }).then(function (c) { S.charts = c; return c; });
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
        S.live = r[0]; S.history = r[1]; S.catalog = null; S.charts = null;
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
    fm.onchange = function () { S.market = fm.value; localStorage.setItem('ri.market', S.market); S.selCat = null; S.gSelUid = null; render(); };
    fd.onchange = function () { S.device = fd.value; localStorage.setItem('ri.device', S.device); S.selCat = null; S.gSelUid = null; render(); };
  }
  window.addEventListener('hashchange', function () { render(); window.scrollTo(0, 0); });

  var PAGES = {
    'keputusan': pageKeputusan, 'peta': pagePeta, 'grafik': pageGrafik, 'kategori': pageKategori, 'pembanding': pagePembanding,
    'minggu': pageMinggu, 'game-kita': pageGameKita, 'rencana': pageRencana, 'sumber': pageSumber
  };
  var USES_FILTER = { 'peta': 1, 'grafik': 1, 'kategori': 1, 'pembanding': 1 };

  function render(keepScroll) {
    if (!S.latest) return;
    var y = window.scrollY;
    PROV.clear();
    TIPS.clear();
    var tipBox = $('#vg-tip');
    if (tipBox) tipBox.hidden = true;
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
    if (page === 'grafik') afterGrafik();
    if (page === 'kategori') afterKategori();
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

  /* ---------- 2b. Grafik Fakta (100% FAKTA & HITUNGAN) ---------- */
  function placeLabel(placed, lx, ly, minY, maxY, minW) {
    var candidates = [0, -14, 14, -28, 28, -42, 42, -56, 56];
    for (var s = 0; s < candidates.length; s++) {
      var cy = ly + candidates[s];
      if (cy < minY || cy > maxY) continue;
      var hit = placed.some(function (q) { return Math.abs(q.y - cy) < 13 && Math.abs(q.x - lx) < (minW || 110); });
      if (!hit) {
        placed.push({ x: lx, y: cy });
        return cy;
      }
    }
    return null;
  }

  function renderPriceDumbbellSvg(bp, kindMode, regSim, compact) {
    if (!bp || !bp.classes || !bp.classes.length) return '<p class="muted small">Belum ada data katalog untuk kategori ini.</p>';
    var items = [];
    bp.classes.forEach(function (c) {
      if (kindMode === 'both') {
        if (c.product) items.push({ label: c.label + ' (DP)', st: c.product, kind: 'product', c: c });
        if (c.pass) items.push({ label: c.label + ' (GP)', st: c.pass, kind: 'pass', c: c });
      } else {
        var st = kindMode === 'pass' ? c.pass : c.product;
        if (st) items.push({ label: c.label, st: st, kind: kindMode, c: c });
      }
    });
    if (!items.length) return '<p class="muted small">Tidak ada item untuk jenis produk ini pada pembanding.</p>';
    if (compact) items = items.slice(0, 10);
    var maxP = Math.max.apply(null, items.map(function (r) { return r.st.p75 || r.st.median || 100; }).concat([500]));
    var minP = 5;
    var logMin = Math.log10(minP), logMax = Math.log10(Math.max(2500, maxP * 1.4));
    var W = 680, Lpad = 166, Rpad = 132, topPad = 24, rowH = compact ? 24 : 28;
    var H = topPad + items.length * rowH + 28;
    var sx = function (v) {
      var lv = Math.log10(Math.max(minP, v));
      return Lpad + (lv - logMin) / (logMax - logMin) * (W - Lpad - Rpad);
    };
    var ticks = [5, 10, 25, 50, 100, 250, 500, 1000, 2500, 5000, 10000].filter(function (t) { return Math.log10(t) <= logMax + 0.05; });
    var svg = '<svg viewBox="0 0 ' + W + ' ' + H + '" width="100%" role="img" aria-label="Rentang harga katalog Robux">';
    ticks.forEach(function (t) {
      var x = sx(t).toFixed(1);
      svg += '<line x1="' + x + '" y1="' + topPad + '" x2="' + x + '" y2="' + (H - 22) + '" stroke="#e6eef0"/>';
      svg += '<text x="' + x + '" y="' + (H - 7) + '" text-anchor="middle" font-size="10.5" fill="#5a6d79">' + nf(t) + '</text>';
    });
    svg += '<text x="' + (W - Rpad) + '" y="14" text-anchor="end" font-size="10.5" fill="#5a6d79">Skala logaritmik R$ (p25 – median – p75)</text>';
    items.forEach(function (it, idx) {
      var y = topPad + idx * rowH + rowH / 2;
      var st = it.st, c = it.c;
      var col = it.kind === 'pass' ? '#1d5fa8' : '#00665e';
      var x25 = sx(st.p25), x50 = sx(st.median), x75 = sx(st.p75);
      var exTxt = (c.examples || []).slice(0, 3).map(function (e) { return e.name + ' (' + nf(e.price) + ' R$)'; }).join('; ');
      var tAttr = tip(it.label, [
        'Dijual oleh ' + c.games + '/' + bp.n_games + ' game (' + st.n + ' game punya jenis ini, ' + (st.n_items || st.n) + ' SKU valid)',
        'Median antar-game: ' + nf(st.median, 1) + ' R$ (p25 ' + nf(st.p25) + ' – p75 ' + nf(st.p75) + ', min ' + nf(st.min) + ' – maks ' + nf(st.max) + ')',
        'Opsi Gift tersedia di ' + (c.gift_games || 0) + '/' + bp.n_games + ' game',
        exTxt ? 'Contoh: ' + exTxt : ''
      ].filter(Boolean));
      svg += '<text x="' + (Lpad - 8) + '" y="' + (y + 4).toFixed(1) + '" text-anchor="end" font-size="11.5" fill="#13293a">' + esc(it.label.slice(0, 26)) + '</text>';
      if (regSim) {
        var rx25 = sx(st.p25 * 0.3), rx50 = sx(st.median * 0.3), rx75 = sx(st.p75 * 0.3);
        svg += '<rect x="' + rx25.toFixed(1) + '" y="' + (y - 4).toFixed(1) + '" width="' + Math.max(3, rx75 - rx25).toFixed(1) + '" height="8" rx="4" fill="#a3530f" fill-opacity="0.22" stroke="#a3530f" stroke-dasharray="2 2"/>';
        svg += '<circle cx="' + rx50.toFixed(1) + '" cy="' + y.toFixed(1) + '" r="3.2" fill="#a3530f"/>';
      }
      svg += '<rect x="' + x25.toFixed(1) + '" y="' + (y - 4).toFixed(1) + '" width="' + Math.max(4, x75 - x25).toFixed(1) + '" height="8" rx="4" fill="' + col + '" fill-opacity="0.32"' + tAttr + '/>';
      svg += '<circle cx="' + x50.toFixed(1) + '" cy="' + y.toFixed(1) + '" r="5" fill="' + col + '"' + tAttr + '/>';
      var rightTxt = nf(st.median) + ' R$ (' + st.n + 'g' + (c.gift_games ? ' · 🎁' + c.gift_games : '') + ')';
      svg += '<text x="' + (W - Rpad + 8) + '" y="' + (y + 4).toFixed(1) + '" font-size="11" fill="#5a6d79">' + esc(rightTxt) + '</text>';
    });
    svg += '</svg>';
    return svg;
  }

  function renderFactBubble(k) {
    var L = S.latest, lvl = S.gLevel || '1', cs = cats(lvl, k), minN = (L.min_n || {})[lvl] || 2;
    var pts = Object.keys(cs).filter(function (g) {
      return (cs[g].te_n100 || 0) >= minN && (lvl !== '2' || g.indexOf(SEP + '(tanpa sub-genre)') < 0);
    }).map(function (g) {
      var m = cs[g];
      var openRate = m.te_n100 ? (m.new180_n || 0) / m.te_n100 : 0;
      return { g: g, x: openRate, y: m.te_wshare || 0, c: m.creators || 1, hhi: m.hhi_norm, n100: m.te_n100, new180: m.new180_n || 0, rev: m.rev_n || 0, trend: m.trend_n || 0 };
    });
    if (!pts.length) return '<div class="card"><p class="muted">Belum ada kategori dengan ≥' + minN + ' game di pasar ini.</p></div>';
    var maxY = Math.max.apply(null, pts.map(function (p) { return p.y; }).concat([0.1])) * 1.15;
    var W = 680, H = 370, P = 48;
    var sx = function (v) { return P + Math.max(0, Math.min(1, v)) * (W - 2 * P); };
    var sy = function (v) { return H - P - Math.max(0, v) / maxY * (H - 2 * P); };
    var medY = median(pts.map(function (p) { return p.y; })) || 0;
    var hhiColor = function (v) { return v == null ? '#5a6d79' : (v < 0.25 ? '#0b7a3e' : (v <= 0.55 ? '#1d5fa8' : '#a54a1d')); };
    var svg = '<svg viewBox="0 0 ' + W + ' ' + H + '" width="100%" role="img" aria-label="Permintaan nyata vs ruang game baru">';
    svg += '<rect x="' + sx(0.25) + '" y="' + sy(maxY) + '" width="' + (sx(1) - sx(0.25)) + '" height="' + (sy(medY) - sy(maxY)) + '" fill="#e2f5ea" fill-opacity="0.55"/>';
    svg += '<line x1="' + sx(0) + '" y1="' + sy(0) + '" x2="' + sx(1) + '" y2="' + sy(0) + '" stroke="#9aa"/><line x1="' + sx(0) + '" y1="' + sy(0) + '" x2="' + sx(0) + '" y2="' + sy(maxY) + '" stroke="#9aa"/>';
    svg += '<line x1="' + sx(0.25) + '" y1="' + sy(0) + '" x2="' + sx(0.25) + '" y2="' + sy(maxY) + '" stroke="#bcc" stroke-dasharray="4 4"/>';
    svg += '<line x1="' + sx(0) + '" y1="' + sy(medY) + '" x2="' + sx(1) + '" y2="' + sy(medY) + '" stroke="#bcc" stroke-dasharray="4 4"/>';
    [0, 0.25, 0.5, 0.75, 1].forEach(function (tx) {
      svg += '<text x="' + sx(tx).toFixed(1) + '" y="' + (H - P + 15) + '" text-anchor="middle" font-size="10.5" fill="#5a6d79">' + Math.round(tx * 100) + '%</text>';
    });
    [0, medY, maxY * 0.9].forEach(function (ty) {
      svg += '<text x="' + (P - 6) + '" y="' + (sy(ty) + 4).toFixed(1) + '" text-anchor="end" font-size="10.5" fill="#5a6d79">' + pct(ty, 0) + '</text>';
    });
    svg += '<text x="' + (sx(1) - 4) + '" y="' + (sy(maxY) + 14) + '" text-anchor="end" font-size="11" fill="#0b7a3e" font-weight="700">Permintaan tinggi + game baru tembus</text>';
    svg += '<text x="' + (W / 2) + '" y="' + (H - 8) + '" text-anchor="middle" font-size="11.5" fill="#5a6d79">Porsi game baru ≤180 hari di Top Earning 1–100 (% dari sampel) →</text>';
    svg += '<text x="14" y="' + (H / 2) + '" text-anchor="middle" font-size="11.5" fill="#5a6d79" transform="rotate(-90 14 ' + (H / 2) + ')">Porsi berbobot Top Earning →</text>';
    var placed = [];
    pts.sort(function (a, b) { return a.y - b.y; }).forEach(function (p) {
      var r = 5 + Math.sqrt(p.c) * 1.9;
      var cx = sx(p.x), cy = sy(p.y);
      var l1 = p.g.split(SEP)[0];
      var match = !S.gGenre || l1 === S.gGenre;
      var col = hhiColor(p.hhi);
      var tAttr = tip(p.g, [
        'Porsi berbobot Top Earning: ' + pct(p.y) + ' (' + nf(p.n100, 1) + ' game di Top 100)',
        'Game baru ≤180h: ' + nf(p.new180, 1) + ' / ' + nf(p.n100, 1) + ' (' + pct(p.x) + ')',
        'Kreator unik: ' + nf(p.c, 1) + ' · HHI dominasi: ' + pct(p.hhi),
        'Top Revisited: ' + nf(p.rev, 1) + ' · Trending/Up&Coming: ' + nf(p.trend, 1),
        'Klik titik untuk memfilter grafik lain ke ' + l1
      ]);
      svg += '<circle cx="' + cx.toFixed(1) + '" cy="' + cy.toFixed(1) + '" r="' + r.toFixed(1) + '" fill="' + col + '" fill-opacity="' + (match ? 0.78 : 0.16) + '" stroke="' + (match && S.gGenre ? '#13293a' : '#fff') + '" stroke-width="' + (match && S.gGenre ? 1.8 : 1) + '" data-pick-genre="' + esc(l1) + '"' + tAttr + '/>';
      if (match || pts.length <= 12) {
        var lx = Math.min(W - 95, cx + r + 4);
        var ly = placeLabel(placed, lx, Math.min(sy(0) - 6, Math.max(P + 14, cy + 4)), P + 14, sy(0) - 6, 95);
        if (ly != null) {
          var shortName = lvl === '2' ? (p.g.split(SEP)[1] || p.g) : p.g;
          svg += '<text x="' + lx.toFixed(1) + '" y="' + ly.toFixed(1) + '" font-size="11" fill="#13293a" opacity="' + (match ? 1 : 0.45) + '">' + esc(shortName.slice(0, 22)) + '</text>';
        }
      }
    });
    svg += '</svg>';
    return '<div class="card"><div class="chart-head"><div><h2>1. Permintaan nyata vs ruang game baru ' + chip('HITUNGAN', provChart(k, ['top-earning', 'top-revisited', 'top-trending'], { title: 'Porsi berbobot vs pangsa game baru', formula: 'Sumbu X = new180_n ÷ te_n100 (tanpa smoothing Laplace); sumbu Y = te_wshare; ukuran = creators; warna = hhi_norm. Tanpa bobot subjektif.' })) + '</h2><p class="small muted">Menjawab: di mana permintaan belanja tinggi yang masih ditembus game baru ≤180 hari (ukuran = jumlah kreator unik)?</p></div></div>' +
      svg + '<div class="legend"><span><i class="swatch" style="background:#0b7a3e"></i>HHI &lt;25% (tersebar)</span><span><i class="swatch" style="background:#1d5fa8"></i>HHI 25–55% (sedang)</span><span><i class="swatch" style="background:#a54a1d"></i>HHI &gt;55% (didominasi segelintir)</span></div>' +
      '<p class="small muted">Batas sampel: ≥' + minN + ' game di Top Earning 1–100 (survivorship bias: tidak mencatat game yang gagal masuk chart).</p></div>';
  }

  function renderMarketMatrix() {
    var L = S.latest, dev = S.device || 'high_end_phone', k = curKey();
    var csId = cats(1, 'id|' + dev), csAll = cats(1, 'all|' + dev), csCur = cats(1, k);
    var genres = Object.keys(csCur).sort(function (a, b) { return (csCur[b].te_wshare || 0) - (csCur[a].te_wshare || 0); }).slice(0, 9);
    if (S.gGenre && genres.indexOf(S.gGenre) < 0 && csCur[S.gGenre]) genres.unshift(S.gGenre);
    var body = '';
    if (S.gCmpMode === 'devices') {
      var m = S.market || 'id';
      var hi = cats(1, m + '|high_end_phone'), lo = cats(1, m + '|low_end_phone');
      var maxW = Math.max.apply(null, genres.map(function (g) { return Math.max((hi[g] || {}).te_wshare || 0, (lo[g] || {}).te_wshare || 0); }).concat([0.1])) * 1.15;
      var W = 680, Lpad = 175, Rpad = 75, topPad = 24, rowH = 28, H = topPad + genres.length * rowH + 26;
      var sx = function (v) { return Lpad + (v / maxW) * (W - Lpad - Rpad); };
      var svg = '<svg viewBox="0 0 ' + W + ' ' + H + '" width="100%" role="img" aria-label="Perbandingan HP standar vs HP entry-level">';
      [0, maxW * 0.25, maxW * 0.5, maxW * 0.75, maxW].forEach(function (tx) {
        svg += '<line x1="' + sx(tx).toFixed(1) + '" y1="' + topPad + '" x2="' + sx(tx).toFixed(1) + '" y2="' + (H - 22) + '" stroke="#e6eef0"/>';
        svg += '<text x="' + sx(tx).toFixed(1) + '" y="' + (H - 7) + '" text-anchor="middle" font-size="10.5" fill="#5a6d79">' + pct(tx, 0) + '</text>';
      });
      genres.forEach(function (g, i) {
        var y = topPad + i * rowH + rowH / 2;
        var vh = (hi[g] || {}).te_wshare || 0, vl = (lo[g] || {}).te_wshare || 0;
        var tAttr = tip(g + ' (' + mName(m) + ')', ['HP standar: ' + pct(vh) + ' (' + nf((hi[g] || {}).te_n100, 1) + ' game)', 'HP entry-level: ' + pct(vl) + ' (' + nf((lo[g] || {}).te_n100, 1) + ' game)', 'Selisih entry-level − standar: ' + nf((vl - vh) * 100, 1) + ' poin']);
        svg += '<text x="' + (Lpad - 8) + '" y="' + (y + 4) + '" text-anchor="end" font-size="11.5" fill="#13293a" font-weight="' + (S.gGenre === g ? '700' : '400') + '">' + esc(g.slice(0, 24)) + '</text>';
        svg += '<line x1="' + sx(Math.min(vh, vl)).toFixed(1) + '" y1="' + y + '" x2="' + sx(Math.max(vh, vl)).toFixed(1) + '" y2="' + y + '" stroke="#9aa" stroke-width="2.2"' + tAttr + '/>';
        svg += '<circle cx="' + sx(vh).toFixed(1) + '" cy="' + y + '" r="5" fill="#1d5fa8"' + tAttr + '/>';
        svg += '<circle cx="' + sx(vl).toFixed(1) + '" cy="' + y + '" r="5" fill="#a3530f"' + tAttr + '/>';
        svg += '<text x="' + (W - Rpad + 8) + '" y="' + (y + 4) + '" font-size="11" fill="#5a6d79">' + ((vl - vh) >= 0 ? '+' : '') + nf((vl - vh) * 100, 1) + ' pp</text>';
      });
      svg += '</svg><div class="legend"><span><i class="swatch" style="background:#1d5fa8"></i>HP standar</span><span><i class="swatch" style="background:#a3530f"></i>HP entry-level</span></div>';
      body = svg;
    } else {
      var mkts = L.markets || [];
      body = '<div class="tablewrap"><table class="hm"><thead><tr><th>Genre</th>' + mkts.map(function (mk) { return '<th>' + esc(mk[0].toUpperCase()) + '</th>'; }).join('') + '<th>ID − Global</th></tr></thead><tbody>' +
        genres.map(function (g) {
          var vId = (csId[g] || {}).te_wshare || 0, vAll = (csAll[g] || {}).te_wshare || 0, gap = (vId - vAll) * 100;
          var cells = mkts.map(function (mk) {
            var mm = cats(1, mk[0] + '|' + dev)[g] || {};
            var w = mm.te_wshare || 0;
            var alpha = Math.min(0.85, w * 1.65).toFixed(2);
            var fg = w > 0.32 ? '#fff' : '#13293a';
            return '<td style="background:rgba(0,102,94,' + alpha + ');color:' + fg + '"' + tip(g + ' — ' + mk[1], ['Porsi berbobot: ' + pct(w), '50 besar: ' + nf(mm.te_n50, 1) + ' · 100 besar: ' + nf(mm.te_n100, 1)]) + '>' + pct(w) + '</td>';
          }).join('');
          var gapCol = gap >= 0 ? '#0b7a3e' : '#a54a1d';
          return '<tr class="click' + (S.gGenre === g ? ' sel' : '') + '" data-pick-genre="' + esc(g) + '"><td>' + esc(g) + '</td>' + cells + '<td style="font-weight:700;color:' + gapCol + '">' + (gap >= 0 ? '+' : '') + nf(gap, 1) + ' pp</td></tr>';
        }).join('') + '</tbody></table></div>';
    }
    return '<div class="card"><div class="chart-head"><div><h2>2. Matriks pasar ASEAN + Global & perangkat ' + chip('HITUNGAN', provChart(k, ['top-earning'], { title: 'Perbandingan lintas pasar & perangkat' })) + ' ' + factChip('chart_filters') + '</h2>' +
      '<p class="small muted">Menjawab: apakah genre ini selera lokal Indonesia atau tren global, dan bagaimana bedanya di HP entry-level?</p></div>' +
      '<div class="seg noprint" id="g-cmp-mode"><button data-cmpm="markets" class="' + (S.gCmpMode === 'markets' ? 'on' : '') + '">Antar Pasar (' + esc(dName(dev)) + ')</button><button data-cmpm="devices" class="' + (S.gCmpMode === 'devices' ? 'on' : '') + '">HP Standar vs Entry-level</button></div></div>' +
      body + '<p class="small muted">Catatan: pada beberapa pasar entry-level (MY/TH/VN), jumlah item chart &lt;100 karena filter perangkat Roblox berjalan sebelum paginasi.</p></div>';
  }

  function gamePickedCard(uid, k) {
    if (!uid || !S.latest.games[String(uid)]) return '<p class="small muted">Klik titik game pada grafik untuk melihat detail dan link Roblox.</p>';
    var g = game(uid);
    return '<div class="gamecard"><b>' + gameLink(uid) + '</b> <span class="small muted">' + esc(g.l2 ? g.l1 + SEP + g.l2 : g.l1) + (g.creator ? ' · ' + esc(g.creator) + ' (' + esc(g.creator_type || '') + ')' : '') + '</span>' +
      '<div class="small" style="margin-top:4px">Peringkat ' + esc(keyName(k)) + ': <b>#' + nf((g.ranks || {})[k]) + '</b> · Global: ' + (g.ranks && g.ranks['all|' + S.device] ? '#' + nf(g.ranks['all|' + S.device]) : '&gt;200') +
      ' · Umur: <b>' + nf(g.age_days) + ' hari</b> · CCU global: <b>' + nf(g.ccu) + '</b> · Suka: ' + pct(g.like, 1) + ' · Server: ' + nf(g.max) + '</div></div>';
  }

  function renderGameScatter(k) {
    var L = S.latest, gs = L.games || {};
    var dev = S.device || 'high_end_phone', allKey = 'all|' + dev;
    var rows = Object.keys(gs).filter(function (uid) {
      var g = gs[uid];
      return !g.sponsored && g.ranks && g.ranks[k] && g.ranks[k] <= 100;
    }).map(function (uid) {
      var g = gs[uid];
      return { uid: uid, g: g, rk: g.ranks[k], rkAll: (g.ranks || {})[allKey] || null, age: g.age_days == null ? 1 : Math.max(0.5, g.age_days) };
    });
    var W = 680, H = 370, P = 48;
    var sy = function (r) { return P + (r - 1) / 99 * (H - 2 * P); };
    var svg = '<svg viewBox="0 0 ' + W + ' ' + H + '" width="100%" role="img" aria-label="Scatter game Top Earning">';
    var placed = [];
    if (S.gScatterMode === 'id_vs_all') {
      var sxAll = function (rAll) { return rAll == null ? W - P - 14 : P + (Math.min(200, rAll) - 1) / 199 * (W - 2 * P - 46); };
      svg += '<rect x="' + (W - P - 32) + '" y="' + P + '" width="32" height="' + (H - 2 * P) + '" fill="#fdf0e1"/>';
      svg += '<line x1="' + sxAll(1) + '" y1="' + sy(1) + '" x2="' + sxAll(100) + '" y2="' + sy(100) + '" stroke="#0b7a3e" stroke-dasharray="4 4"/>';
      [1, 50, 100, 150, 200].forEach(function (tx) { svg += '<text x="' + sxAll(tx).toFixed(1) + '" y="' + (H - P + 15) + '" text-anchor="middle" font-size="10.5" fill="#5a6d79">#' + tx + '</text>'; });
      svg += '<text x="' + (W - P - 16) + '" y="' + (H - P + 15) + '" text-anchor="middle" font-size="10" fill="#a3530f">&gt;200</text>';
      svg += '<text x="' + (W / 2) + '" y="' + (H - 8) + '" text-anchor="middle" font-size="11.5" fill="#5a6d79">Peringkat Global (' + esc(dName(dev)) + ') →</text>';
    } else {
      var maxL = Math.log10(4500);
      var sxAge = function (a) { return P + Math.log10(a + 1) / maxL * (W - 2 * P); };
      svg += '<rect x="' + sxAge(0) + '" y="' + P + '" width="' + (sxAge(90) - sxAge(0)).toFixed(1) + '" height="' + (H - 2 * P) + '" fill="#e2f5ea" fill-opacity="0.55"/>';
      [90, 180].forEach(function (dMark) {
        var xm = sxAge(dMark).toFixed(1);
        svg += '<line x1="' + xm + '" y1="' + P + '" x2="' + xm + '" y2="' + (H - P) + '" stroke="#0b7a3e" stroke-dasharray="4 4"/>';
        svg += '<text x="' + xm + '" y="' + (P - 6) + '" text-anchor="middle" font-size="10" fill="#0b7a3e">' + dMark + 'h</text>';
      });
      [[7, '7h'], [30, '30h'], [90, '90h'], [180, '180h'], [365, '1th'], [1095, '3th'], [3650, '10th']].forEach(function (tk) {
        svg += '<text x="' + sxAge(tk[0]).toFixed(1) + '" y="' + (H - P + 15) + '" text-anchor="middle" font-size="10.5" fill="#5a6d79">' + tk[1] + '</text>';
      });
      svg += '<text x="' + (W / 2) + '" y="' + (H - 8) + '" text-anchor="middle" font-size="11.5" fill="#5a6d79">Umur game dari tanggal dibuat (skala log hari) →</text>';
    }
    svg += '<line x1="' + P + '" y1="' + P + '" x2="' + P + '" y2="' + (H - P) + '" stroke="#9aa"/><line x1="' + P + '" y1="' + (H - P) + '" x2="' + (W - P) + '" y2="' + (H - P) + '" stroke="#9aa"/>';
    [1, 25, 50, 75, 100].forEach(function (rk) { svg += '<text x="' + (P - 6) + '" y="' + (sy(rk) + 4).toFixed(1) + '" text-anchor="end" font-size="10.5" fill="#5a6d79">#' + rk + '</text>'; });
    svg += '<text x="14" y="' + (H / 2) + '" text-anchor="middle" font-size="11.5" fill="#5a6d79" transform="rotate(-90 14 ' + (H / 2) + ')">Peringkat Top Earning (#1 di atas) →</text>';

    var labeled = 0;
    rows.sort(function (a, b) { return a.rk - b.rk; }).forEach(function (row) {
      var g = row.g, match = !S.gGenre || g.l1 === S.gGenre;
      var cx = S.gScatterMode === 'id_vs_all' ? sxAll(row.rkAll) : sxAge(row.age);
      var cy = sy(row.rk);
      var r = Math.max(3.5, Math.min(11, Math.log10((g.ccu || 10) + 10) * 1.9));
      var young = row.age <= 90;
      var col = young ? '#0b7a3e' : (match ? '#1d5fa8' : '#b8c4cc');
      var tAttr = tip(g.name || row.uid, [
        (g.l2 ? g.l1 + SEP + g.l2 : g.l1) + ' · ' + (g.creator || ''),
        'Peringkat ' + keyName(k) + ': #' + row.rk + (row.rkAll ? ' (Global #' + row.rkAll + ')' : ' (di luar 200 global)'),
        'Umur: ' + nf(row.age, 1) + ' hari · CCU global: ' + nf(g.ccu) + ' · Suka: ' + pct(g.like, 0)
      ]);
      svg += '<circle cx="' + cx.toFixed(1) + '" cy="' + cy.toFixed(1) + '" r="' + r.toFixed(1) + '" fill="' + col + '" fill-opacity="' + (match ? 0.8 : 0.2) + '" stroke="' + (String(S.gSelUid) === String(row.uid) ? '#13293a' : '#fff') + '" stroke-width="' + (String(S.gSelUid) === String(row.uid) ? 2.2 : 0.8) + '" data-pick-uid="' + esc(row.uid) + '"' + tAttr + '/>';
      if (match && labeled < 6 && ((S.gScatterMode === 'age' && young && row.rk <= 35) || (S.gScatterMode === 'id_vs_all' && row.rkAll == null && row.rk <= 50))) {
        var rightBand = S.gScatterMode === 'id_vs_all' && row.rkAll == null;
        var lx = rightBand ? (cx - r - 5) : Math.min(W - 115, cx + r + 4);
        var boxX = rightBand ? (lx - 105) : lx;
        var ly = placeLabel(placed, boxX, cy + 4, P + 12, H - P - 6, 110);
        if (ly != null) {
          labeled++;
          svg += '<text x="' + lx.toFixed(1) + '" y="' + ly.toFixed(1) + '"' + (rightBand ? ' text-anchor="end"' : '') + ' font-size="10" fill="#13293a">' + esc((g.name || '').slice(0, 18)) + '</text>';
        }
      }
    });
    svg += '</svg>';
    return '<div class="card"><div class="chart-head"><div><h2>3. Scatter fakta per game Top Earning 1–100 ' + chip('FAKTA', provChart(k, ['top-earning'], { title: 'Data resmi game Top Earning' })) + ' ' + factChip('playing_now_global') + '</h2>' +
      '<p class="small muted">Menjawab: game baru (≤90 hari) mana yang nyata berhasil menembus Top 50, atau laku lokal tanpa tembus global?</p></div>' +
      '<div class="seg noprint" id="g-sc-mode"><button data-scm="age" class="' + (S.gScatterMode === 'age' ? 'on' : '') + '">Umur vs Peringkat</button><button data-scm="id_vs_all" class="' + (S.gScatterMode === 'id_vs_all' ? 'on' : '') + '">Peringkat vs Global</button></div></div>' +
      svg + '<div class="legend"><span><i class="swatch" style="background:#0b7a3e"></i>Game baru ≤90 hari</span><span><i class="swatch" style="background:#1d5fa8"></i>Game &gt;90 hari (ukuran = log CCU global)</span></div>' +
      '<div id="g-picked">' + gamePickedCard(S.gSelUid, k) + '</div></div>';
  }

  function pageGrafik() {
    var L = S.latest, k = curKey(), cs = cats(1, k);
    var genres = Object.keys(cs).sort(function (a, b) { return (cs[b].te_wshare || 0) - (cs[a].te_wshare || 0); });
    if (S.gGenre && !cs[S.gGenre]) S.gGenre = '';
    var h = '<h1>Grafik Fakta — ' + esc(keyName(k)) + '</h1>';
    h += '<p class="muted">Visualisasi 100% berbasis data resmi API Roblox (<b>FAKTA</b>) dan hitungan langsung (<b>HITUNGAN</b>), tanpa bobot atau rubrik subjektif tim.</p>';
    h += '<div class="card noprint chart-bar">' +
      '<label class="small muted">Level Grafik 1 <select id="g-lvl"><option value="1"' + (S.gLevel === '1' ? ' selected' : '') + '>Genre Utama (L1)</option><option value="2"' + (S.gLevel === '2' ? ' selected' : '') + '>Sub-genre (L2)</option></select></label>' +
      '<label class="small muted">Sorot Genre <select id="g-genre"><option value="">Semua genre</option>' + genres.map(function (g) { return '<option value="' + esc(g) + '"' + (S.gGenre === g ? ' selected' : '') + '>' + esc(g) + '</option>'; }).join('') + '</select></label>' +
      '<button class="btn ghost" id="g-csv">Ekspor CSV (Fakta)</button></div>';
    if (S.gLevel === '2') {
      var covMap = (L.l2_coverage || {})[k] || {};
      var totG = 0, missG = 0;
      Object.keys(covMap).forEach(function (g) { totG += covMap[g].total; missG += covMap[g].missing; });
      if (missG > 0) h += '<p class="small muted">Catatan bias sub-genre: <b>' + missG + ' dari ' + totG + ' game (' + pct(missG / Math.max(1, totG)) + ')</b> di Top Earning 1–100 belum mengisi sub-genre (l2 kosong) sehingga dikeluarkan dari titik Level-2.</p>';
    }
    h += renderFactBubble(k);
    h += renderMarketMatrix();
    h += renderGameScatter(k);
    h += '<div class="card" id="g-price-box"><p class="muted">Memuat distribusi harga katalog…</p></div>';
    h += '<div class="card" id="g-time-box"><p class="muted">Memuat tren per jam & kurva diurnal WIB…</p></div>';
    return h;
  }

  function drawGrafikPrice(k) {
    var box = $('#g-price-box');
    if (!box || S.page !== 'grafik') return;
    ensureCatalog().then(function (cat) {
      if (!box || S.page !== 'grafik') return;
      var L = S.latest, D = L.decision;
      var target = S.gGenre || (D && D.level1 && D.level1.genre) || Object.keys(cats(1, k))[0];
      var subTarget = (!S.gGenre && D && D.level2 && k === D.key) ? D.level2.genre : null;
      var bp = subTarget ? (((cat.blueprints || {})['2'] || {})[k] || {})[subTarget] : null;
      var shownLabel = bp ? subTarget : target;
      if (!bp) bp = (((cat.blueprints || {})['1'] || {})[k] || {})[target];
      var head = '<div class="chart-head"><div><h2>4. Rentang harga nyata katalog (' + esc(shownLabel || '–') + ') ' + chip('HITUNGAN', { title: 'Distribusi harga katalog', formula: 'Median per game -> p25, median, p75 antar-game pada item valid (iklan/tes/≥50.000 R$ disaring).', lines: ['Tanggal katalog: ' + (cat.date || '–') + '.'] }) + ' ' + factChip('regional_pricing_limits') + '</h2>' +
        '<p class="small muted">Menjawab: di rentang Robux berapa pembanding menjual tiap jenis produk, dan seberapa sering fitur Gift dipakai?</p></div>' +
        '<div class="seg noprint" id="g-cat-kind"><button data-ck="product" class="' + (S.gCatKind === 'product' ? 'on' : '') + '">Dev. Product</button><button data-ck="pass" class="' + (S.gCatKind === 'pass' ? 'on' : '') + '">Game Pass</button><button data-ck="both" class="' + (S.gCatKind === 'both' ? 'on' : '') + '">Keduanya</button></div></div>';
      var regBtn = '<p class="small noprint"><label><input type="checkbox" id="g-regsim"' + (S.gRegSim ? ' checked' : '') + '> Tampilkan simulasi batas bawah Regional Pricing Indonesia (−70%)</label></p>';
      var svg = renderPriceDumbbellSvg(bp, S.gCatKind, S.gRegSim, false);
      var foot = bp ? '<p class="small muted">Basis: ' + bp.n_games + ' game pembanding (' + (bp.filtered_dummy || 0) + ' item dummy/≥50rb R$ disaring; ' + (bp.truncated_games || 0) + ' game terpotong &gt;500 item). Harga dari API adalah harga dasar global.</p>' : '';
      box.innerHTML = head + regBtn + svg + foot;
      Array.prototype.forEach.call(box.querySelectorAll('#g-cat-kind button'), function (b) {
        b.onclick = function () { S.gCatKind = b.getAttribute('data-ck'); drawGrafikPrice(k); };
      });
      var chk = $('#g-regsim', box);
      if (chk) chk.onchange = function () { S.gRegSim = chk.checked; drawGrafikPrice(k); };
    });
  }

  function renderMultiTrendSvg(labels, present, seriesMap, topGenres, fmtLabel) {
    if (!labels || labels.length < 2) return '<p class="muted small">Belum cukup titik waktu (butuh minimal 2 snapshot).</p>';
    var allV = [];
    topGenres.forEach(function (g) { (seriesMap[g] || []).forEach(function (v) { if (v != null) allV.push(v); }); });
    if (!allV.length) return '<p class="muted small">Tidak ada data seri waktu.</p>';
    var mx = Math.max.apply(null, allV) * 1.12 || 0.5;
    var W = 680, H = 220, P = 42, colors = ['#00665e', '#1d5fa8', '#a3530f', '#7b4bb3', '#c2185b', '#5a6d79'];
    var sx = function (i) { return P + i / (labels.length - 1) * (W - 2 * P); };
    var sy = function (v) { return H - P - Math.max(0, v) / mx * (H - 2 * P); };
    var svg = '<svg viewBox="0 0 ' + W + ' ' + H + '" width="100%" role="img" aria-label="Tren porsi Top Earning">';
    if (present) {
      var colW = (W - 2 * P) / Math.max(1, labels.length - 1);
      present.forEach(function (ok, i) { if (!ok) svg += '<rect x="' + (sx(i) - colW / 2).toFixed(1) + '" y="' + (P - 10) + '" width="' + colW.toFixed(1) + '" height="' + (H - 2 * P + 10) + '" fill="#f3f6f7"/>'; });
    }
    svg += '<line x1="' + P + '" y1="' + (H - P) + '" x2="' + (W - P) + '" y2="' + (H - P) + '" stroke="#9aa"/><line x1="' + P + '" y1="' + (P - 10) + '" x2="' + P + '" y2="' + (H - P) + '" stroke="#9aa"/>';
    [0, mx * 0.5, mx].forEach(function (ty) { svg += '<text x="' + (P - 6) + '" y="' + (sy(ty) + 4).toFixed(1) + '" text-anchor="end" font-size="10" fill="#5a6d79">' + pct(ty, 0) + '</text>'; });
    topGenres.forEach(function (g, gi) {
      var arr = seriesMap[g] || [], col = colors[gi % colors.length], d = '', pen = false;
      var dim = S.gGenre && g !== S.gGenre;
      arr.forEach(function (v, i) {
        if (v == null) { pen = false; return; }
        d += (pen ? 'L' : 'M') + sx(i).toFixed(1) + ' ' + sy(v).toFixed(1) + ' ';
        pen = true;
      });
      svg += '<path d="' + d + '" fill="none" stroke="' + col + '" stroke-width="' + (g === S.gGenre ? 2.6 : 1.7) + '" stroke-opacity="' + (dim ? 0.22 : 0.9) + '"/>';
      arr.forEach(function (v, i) {
        if (v == null) return;
        svg += '<circle cx="' + sx(i).toFixed(1) + '" cy="' + sy(v).toFixed(1) + '" r="3" fill="' + col + '" fill-opacity="' + (dim ? 0.2 : 0.85) + '"' + tip(g, [fmtLabel(labels[i]), 'Porsi berbobot Top Earning: ' + pct(v)]) + '/>';
      });
    });
    svg += '<text x="' + P + '" y="' + (H - 8) + '" font-size="10" fill="#5a6d79">' + esc(fmtLabel(labels[0])) + '</text>';
    svg += '<text x="' + (W - P) + '" y="' + (H - 8) + '" text-anchor="end" font-size="10" fill="#5a6d79">' + esc(fmtLabel(labels[labels.length - 1])) + '</text></svg>';
    svg += '<div class="legend">' + topGenres.map(function (g, gi) { return '<span><i class="swatch" style="background:' + colors[gi % colors.length] + '"></i>' + esc(g) + '</span>'; }).join('') + '</div>';
    return svg;
  }

  function renderDiurnalSvg(diurnal) {
    var hrs = (diurnal && diurnal.hours) || [], tot = (diurnal && diurnal.total) || {}, ns = (diurnal && diurnal.n) || [];
    var meds = tot.median || [];
    var vals = meds.filter(function (v) { return v != null; });
    if (vals.length < 2) return '<p class="muted small">Belum cukup cakupan jam WIB untuk kurva diurnal.</p>';
    var mx = Math.max.apply(null, (tot.max || []).filter(function (v) { return v != null; }).concat(vals)) * 1.12 || 1;
    var W = 680, H = 200, P = 46;
    var sx = function (h) { return P + h / 23 * (W - 2 * P); };
    var sy = function (v) { return H - P - v / mx * (H - 2 * P); };
    var svg = '<svg viewBox="0 0 ' + W + ' ' + H + '" width="100%" role="img" aria-label="Kurva diurnal CCU per jam WIB">';
    svg += '<line x1="' + P + '" y1="' + (H - P) + '" x2="' + (W - P) + '" y2="' + (H - P) + '" stroke="#9aa"/><line x1="' + P + '" y1="' + (P - 8) + '" x2="' + P + '" y2="' + (H - P) + '" stroke="#9aa"/>';
    [0, 3, 6, 9, 12, 15, 18, 21, 23].forEach(function (h) { svg += '<text x="' + sx(h).toFixed(1) + '" y="' + (H - P + 15) + '" text-anchor="middle" font-size="10" fill="#5a6d79">' + (h < 10 ? '0' : '') + h + '</text>'; });
    svg += '<text x="' + (W / 2) + '" y="' + (H - 6) + '" text-anchor="middle" font-size="11" fill="#5a6d79">Jam WIB (00–23) →</text>';
    svg += '<text x="' + (P - 6) + '" y="' + (P + 4) + '" text-anchor="end" font-size="10" fill="#5a6d79">' + nf(mx / 1e6, 1) + 'jt</text>';
    var dMed = '', pen = false;
    hrs.forEach(function (h) {
      var v = meds[h];
      if (v == null) { pen = false; return; }
      var mn = (tot.min || [])[h], mxv = (tot.max || [])[h];
      if (mn != null && mxv != null && mxv > mn) {
        svg += '<line x1="' + sx(h).toFixed(1) + '" y1="' + sy(mn).toFixed(1) + '" x2="' + sx(h).toFixed(1) + '" y2="' + sy(mxv).toFixed(1) + '" stroke="#00665e" stroke-opacity="0.25" stroke-width="6"/>';
      }
      dMed += (pen ? 'L' : 'M') + sx(h).toFixed(1) + ' ' + sy(v).toFixed(1) + ' ';
      pen = true;
    });
    svg += '<path d="' + dMed + '" fill="none" stroke="#00665e" stroke-width="2.2"/>';
    hrs.forEach(function (h) {
      var v = meds[h];
      if (v == null) return;
      var tAttr = tip('Jam ' + (h < 10 ? '0' : '') + h + '.00 WIB', ['Median total CCU terpantau: ' + nf(v), 'Rentang: ' + nf((tot.min || [])[h]) + ' – ' + nf((tot.max || [])[h]), 'Sampel observasi 5-menitan: n = ' + (ns[h] || 0)]);
      svg += '<circle cx="' + sx(h).toFixed(1) + '" cy="' + sy(v).toFixed(1) + '" r="4" fill="#00665e"' + tAttr + '/>';
    });
    svg += '</svg>';
    return svg;
  }

  function drawGrafikTime(k) {
    var box = $('#g-time-box');
    if (!box || S.page !== 'grafik') return;
    ensureCharts().then(function (ch) {
      if (!box || S.page !== 'grafik') return;
      var cs = cats(1, k), topG = Object.keys(cs).sort(function (a, b) { return (cs[b].te_wshare || 0) - (cs[a].te_wshare || 0); }).slice(0, 6);
      if (S.gGenre && topG.indexOf(S.gGenre) < 0) topG[topG.length - 1] = S.gGenre;
      var hasDaily = S.history && S.history.dates && S.history.dates.length >= 2;
      if (S.gTrendMode === 'daily' && !hasDaily) S.gTrendMode = 'hourly';
      var trendSvg = '';
      if (S.gTrendMode === 'daily' && hasDaily) {
        var hMap = {};
        topG.forEach(function (g) { hMap[g] = (((S.history.series || {})[k] || {})[g] || {}).te_wshare || []; });
        trendSvg = renderMultiTrendSvg(S.history.dates, null, hMap, topG, function (d) { return d; });
      } else {
        var hr = ch.hourly || {}, sMap = ((hr.series || {})[k]) || {}, wMap = {};
        topG.forEach(function (g) { wMap[g] = (sMap[g] || {}).te_wshare || []; });
        trendSvg = renderMultiTrendSvg(hr.hours || [], hr.present, wMap, topG, fmtTime);
      }
      var head = '<div class="chart-head"><div><h2>5. Dinamika waktu nyata: tren porsi & kurva diurnal WIB ' + chip('HITUNGAN', provChart(k, ['top-earning'], { title: 'Seri snapshot per jam & kurva diurnal live', lines: ['Bagian atas: te_wshare lintas jam dari arsip snapshot (area abu-abu = jam terlewat, garis tidak disambung paksa).', 'Bagian bawah: median total CCU game terpantau per jam WIB dari live.json (selalu global).'] })) + '</h2>' +
        '<p class="small muted">Menjawab: apakah dominasi kategori stabil antar jam/hari, dan pukul berapa WIB pemain global paling ramai?</p></div>' +
        '<div class="seg noprint" id="g-tr-mode"><button data-trm="hourly" class="' + (S.gTrendMode === 'hourly' ? 'on' : '') + '">Per Jam (48j)</button>' +
        (hasDaily ? '<button data-trm="daily" class="' + (S.gTrendMode === 'daily' ? 'on' : '') + '">Harian (Rollup)</button>' : '') + '</div></div>';
      var diuHtml = '<h3>Kurva diurnal CCU global terpantau per jam WIB</h3>' + renderDiurnalSvg(ch.diurnal) +
        '<p class="small muted">Sumber: games.roblox.com/v1/games (kolom playing, selalu global, bukan total seluruh Roblox). Arahkan kursor ke titik untuk jumlah sampel (n).</p>';
      box.innerHTML = head + trendSvg + diuHtml;
      Array.prototype.forEach.call(box.querySelectorAll('#g-tr-mode button'), function (b) {
        b.onclick = function () { S.gTrendMode = b.getAttribute('data-trm'); drawGrafikTime(k); };
      });
    });
  }

  function afterGrafik() {
    var k = curKey();
    var lv = $('#g-lvl'), gn = $('#g-genre'), csvBtn = $('#g-csv');
    if (lv) lv.onchange = function () { S.gLevel = lv.value; render(true); };
    if (gn) gn.onchange = function () { S.gGenre = gn.value; render(true); };
    if (csvBtn) csvBtn.onclick = function () {
      var cs = cats(Number(S.gLevel), k);
      var rows = Object.keys(cs).sort(function (a, b) { return (cs[b].te_wshare || 0) - (cs[a].te_wshare || 0); }).map(function (g) {
        var m = cs[g];
        return [g, m.te_wshare, m.te_n50, m.te_n100, m.new90_n, m.new180_n, m.creators, m.hhi_norm, m.eff_gap, m.rev_n, m.trend_n, m.ccu_sum];
      });
      downloadCSV('fakta-kategori-' + k.replace('|', '-') + '-L' + S.gLevel + '.csv',
        ['kategori', 'te_wshare', 'te_n50', 'te_n100', 'new90_n', 'new180_n', 'creators', 'hhi_norm', 'eff_gap', 'rev_n', 'trend_n', 'ccu_sum'], rows);
    };
    Array.prototype.forEach.call(document.querySelectorAll('[data-pick-genre]'), function (el) {
      el.onclick = function () {
        var g = el.getAttribute('data-pick-genre');
        S.gGenre = (S.gGenre === g ? '' : g);
        render(true);
      };
    });
    Array.prototype.forEach.call(document.querySelectorAll('#g-cmp-mode button'), function (b) {
      b.onclick = function () { S.gCmpMode = b.getAttribute('data-cmpm'); render(true); };
    });
    Array.prototype.forEach.call(document.querySelectorAll('#g-sc-mode button'), function (b) {
      b.onclick = function () { S.gScatterMode = b.getAttribute('data-scm'); render(true); };
    });
    Array.prototype.forEach.call(document.querySelectorAll('[data-pick-uid]'), function (c) {
      c.onclick = function () {
        S.gSelUid = c.getAttribute('data-pick-uid');
        var picked = $('#g-picked');
        if (picked) picked.innerHTML = gamePickedCard(S.gSelUid, k);
      };
    });
    drawGrafikPrice(k);
    drawGrafikTime(k);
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
    var dailyVals = hist && (hist.te_wshare || []).filter(function (v) { return v != null; });
    h += '<h3>Porsi berbobot harian / 48 jam</h3>' + (dailyVals && dailyVals.length >= 2 ? sparkline(hist.te_wshare, 240, 40) : '<div id="cat-hourly-spark"><span class="muted small">Memuat tren 48 jam…</span></div>');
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

  function afterKategori() {
    var box = $('#cat-hourly-spark');
    if (!box || !S.selCat) return;
    var k = curKey(), g = S.selCat;
    ensureCharts().then(function (ch) {
      if (S.page !== 'kategori' || S.selCat !== g) return;
      var hr = ch.hourly || {}, vals = (((hr.series || {})[k] || {})[g] || {}).te_wshare || [];
      var nums = vals.filter(function (v) { return v != null; });
      if (nums.length < 2) {
        box.innerHTML = '<span class="muted small">Riwayat per jam belum cukup (butuh minimal 2 jam snapshot).</span>';
        return;
      }
      var times = hr.hours || [];
      box.innerHTML = sparkline(vals, 260, 42) + '<div class="small muted">Tren per jam (' + nums.length + ' jam: ' + esc(fmtTime(times[0])) + ' s/d ' + esc(fmtTime(times[times.length - 1])) + ') karena riwayat harian &lt;2 hari.</div>';
    });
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
        h += '<div class="card">' + renderPriceDumbbellSvg(bp, 'product', false, true) + '</div>';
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
