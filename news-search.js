const db = window.db;

// ====================================
// LAPUS LABELS
// ====================================
const LAPUS_LABELS = {
  A: "Pertanian, Kehutanan, dan Perikanan",
  B: "Pertambangan dan Penggalian",
  C: "Industri Pengolahan",
  D: "Pengadaan Listrik dan Gas",
  E: "Pengadaan Air, Pengelolaan Sampah, Limbah dan Daur Ulang",
  F: "Konstruksi",
  G: "Perdagangan Besar dan Eceran; Reparasi Mobil dan Sepeda Motor",
  H: "Transportasi dan Pergudangan",
  I: "Penyediaan Akomodasi dan Makan Minum",
  J: "Informasi dan Komunikasi",
  K: "Jasa Keuangan dan Asuransi",
  L: "Real Estat",
  MN: "Jasa Perusahaan",
  O: "Administrasi Pemerintahan, Pertahanan dan Jaminan Sosial Wajib",
  P: "Jasa Pendidikan",
  Q: "Jasa Kesehatan dan Kegiatan Sosial",
  RSTU: "Jasa Lainnya"
};


const PENGELUARAN_LABELS = {
  '1a': 'Makanan dan Minuman Non Alkohol',
  '1b': 'Minuman Beralkohol dan Rokok',
  '1c': 'Pakaian',
  '1d': 'Perumahan, Air, Listrik, Energi',
  '1e': 'Perabot dan Perlengkapan Rumah Tangga',
  '1f': 'Kesehatan',
  '1g': 'Transportasi',
  '1h': 'Komunikasi',
  '1i': 'Rekreasi dan Budaya',
  '1j': 'Pendidikan',
  '1k': 'Hotel dan Penginapan',
  '1l': 'Barang Pribadi dan Jasa Lainnya',
  '1':  'Pengeluaran Konsumsi Rumah Tangga',
  '2':  'Pengeluaran Konsumsi LNPRT',
  '3':  'Pengeluaran Konsumsi Pemerintah',
  '4':  'Pembentukan Modal Tetap Bruto',
  '5':  'Perubahan Inventori',
  '6':  'Ekspor Luar Negeri',
  '7':  'Impor Luar Negeri'
};

// PENGELUARAN_KABKOTA_LABELS: taksonomi BPS level Kab/Kota (7 kelompok, lebih kasar
// dari 12 kode Provinsi di PENGELUARAN_LABELS di atas). Mapping ke kode Provinsi
// dikonfirmasi cocok secara isi untuk 6/7 kelompok (lihat news-scraper-babel/CLAUDE.md
// item 3) — kelompok 1.f "Hotel dan Restoran" cuma dipetakan dari 1k "Hotel dan
// Penginapan" karena tidak ada kode Provinsi untuk restoran/makan-di-luar sama sekali;
// artikel yang murni soal restoran tidak akan pernah muncul di grup ini sampai BPS
// mengonfirmasi ke mana itu seharusnya masuk.
const PENGELUARAN_KABKOTA_LABELS = {
  '1.a': 'Makanan, Minuman, dan Rokok',
  '1.b': 'Pakaian dan Alas Kaki',
  '1.c': 'Perumahan, Perkakas, Perlengkapan dan Penyelenggaraan Rumah Tangga',
  '1.d': 'Kesehatan dan Pendidikan',
  '1.e': 'Transportasi, Komunikasi, Rekreasi, dan Budaya',
  '1.f': 'Hotel dan Restoran',
  '1.g': 'Lainnya'
};

// Kode Provinsi (PENGELUARAN_LABELS) -> kode Kab/Kota (PENGELUARAN_KABKOTA_LABELS).
// Kode level agregat ('1', '2', ... '7') sengaja tidak dipetakan — taksonomi
// Kab/Kota ini cuma pecahan dari '1' (Pengeluaran Konsumsi Rumah Tangga).
const PENGELUARAN_PROVINSI_TO_KABKOTA = {
  '1a': '1.a', '1b': '1.a',
  '1c': '1.b',
  '1d': '1.c', '1e': '1.c',
  '1f': '1.d', '1j': '1.d',
  '1g': '1.e', '1h': '1.e', '1i': '1.e',
  '1k': '1.f',
  '1l': '1.g'
};

// Level pengeluaran mengikuti filter wilayah yang sudah aktif: satu kab/kota
// dipilih -> skema Kab/Kota (7 kelompok); tanpa filter, atau "Bangka Belitung"
// (opsi provinsi penuh, bukan kab/kota) -> skema Provinsi (12 kode). Sama aturan
// dengan dashboard.js — lihat CLAUDE.md item 3.
function getPengeluaranGranularity(region) {
  return (region && region !== 'Bangka Belitung') ? 'kabkota' : 'provinsi';
}

// Kode agregat non-PKRT ('1'-'7') tidak punya padanan Kab/Kota — jatuhkan ke
// label Provinsi supaya tetap deskriptif.
function pengeluaranLabel(code, granularity) {
  if (granularity === 'kabkota') {
    const kabkotaCode = PENGELUARAN_PROVINSI_TO_KABKOTA[code];
    if (kabkotaCode) return PENGELUARAN_KABKOTA_LABELS[kabkotaCode] || PENGELUARAN_LABELS[code] || code;
  }
  return PENGELUARAN_LABELS[code] || code;
}

// Kode yang ditampilkan (bukan cuma label deskripsinya) juga ikut diterjemahkan ke
// kode kelompok di mode Kab/Kota ('1f' -> '1.d') — awalnya kode asli sengaja
// dipertahankan supaya tidak "lossy", tapi ternyata bikin bingung: user melihat
// kode gaya Provinsi ('1i', '1k') di badge yang justru berlabel "(Kab/Kota)".
// Kode agregat non-PKRT tidak punya padanan, tetap ditampilkan apa adanya.
function pengeluaranDisplayCode(code, granularity) {
  if (granularity === 'kabkota') return PENGELUARAN_PROVINSI_TO_KABKOTA[code] || code;
  return code;
}

// Markup asli filter "Komponen Pengeluaran" (skema Provinsi, ditulis langsung di
// news.html) — ditangkap sekali di sini supaya bisa dikembalikan persis tanpa
// menduplikasi isinya di JS.
let pengeluaranFilterProvinsiHtml = null;

// Granularitas terakhir yang sudah dirender — dipakai supaya rebuild + reset
// pilihan HANYA terjadi kalau granularitasnya benar-benar berubah (Provinsi <->
// Kab/Kota), bukan setiap kali wilayah berganti (mis. Bangka Tengah -> Bangka
// Selatan sama-sama Kab/Kota, daftar 7 opsinya identik — filter yang sudah dipilih
// semestinya tetap, tidak perlu ikut ke-reset).
let previousPengeluaranGranularity = null;

// kabkotaCode -> [kode Provinsi anggotanya], kebalikan dari PENGELUARAN_PROVINSI_TO_KABKOTA.
const PENGELUARAN_KABKOTA_TO_PROVINSI = {};
Object.entries(PENGELUARAN_PROVINSI_TO_KABKOTA).forEach(([code, kabkotaCode]) => {
  (PENGELUARAN_KABKOTA_TO_PROVINSI[kabkotaCode] = PENGELUARAN_KABKOTA_TO_PROVINSI[kabkotaCode] || []).push(code);
});

// Nilai filter "Komponen Pengeluaran" bisa berupa kode Provinsi tunggal (mis. '1f',
// dipilih di mode Provinsi) atau kode kelompok Kab/Kota (mis. '1.d', dipilih di mode
// Kab/Kota). Kode kelompok harus dicocokkan ke SALAH SATU kode Provinsi anggotanya
// (.overlaps — operator array "&&"), beda dari kode tunggal yang dicocokkan persis
// (.contains — operator array "@>").
function applyPengeluaranFilter(query, value) {
  if (!value) return query;
  const kabkotaMembers = PENGELUARAN_KABKOTA_TO_PROVINSI[value];
  return kabkotaMembers
    ? query.overlaps('komponen_pengeluaran', kabkotaMembers)
    : query.contains('komponen_pengeluaran', [value]);
}

// Ubah PILIHAN filter "Komponen Pengeluaran" (bukan cuma tampilan) menurut wilayah
// yang aktif: satu kab/kota dipilih -> 7 opsi kelompok Kab/Kota (1.a-1.g) saja,
// tanpa kode Provinsi di baliknya — karena user Kab/Kota memang menghafal huruf
// a-g itu sendiri, bukan kode Provinsi. Tanpa filter/"Bangka Belitung" -> kembali
// ke 12 kode Provinsi asli. Pilihan sebelumnya di-reset ke "Semua Komponen" saat
// berganti mode karena "1f" (kode tunggal) dan "1.d" (kelompok) beda jenis pilihan
// — lihat applyPengeluaranFilter() soal bagaimana kelompok diterjemahkan ke query.
function renderPengeluaranFilterOptions() {
  const select = document.getElementById('pengeluaran_filter');
  if (pengeluaranFilterProvinsiHtml === null) {
    pengeluaranFilterProvinsiHtml = select.innerHTML;
  }

  const granularity = getPengeluaranGranularity(region.value);
  if (granularity === previousPengeluaranGranularity) return;
  previousPengeluaranGranularity = granularity;

  if (granularity === 'provinsi') {
    select.innerHTML = pengeluaranFilterProvinsiHtml;
  } else {
    let html = '<option value="">Semua Komponen</option>';
    html += '<optgroup label="Subkomponen PKRT (Kab/Kota)">';
    Object.keys(PENGELUARAN_KABKOTA_LABELS).forEach(kabkotaCode => {
      html += `<option value="${kabkotaCode}">${kabkotaCode} - ${PENGELUARAN_KABKOTA_LABELS[kabkotaCode]}</option>`;
    });
    html += '</optgroup>';
    html += '<optgroup label="Komponen Utama">';
    ['1', '2', '3', '4', '5', '6', '7'].forEach(code => {
      html += `<option value="${code}">${code} - ${PENGELUARAN_LABELS[code] || code}</option>`;
    });
    html += '</optgroup>';

    select.innerHTML = html;
  }

  select.value = "";

  const labelEl = document.getElementById('pengeluaran_filter_label');
  if (labelEl) {
    labelEl.textContent = granularity === 'kabkota'
      ? 'PDRB Pengeluaran (Kab/Kota)'
      : 'PDRB Pengeluaran (Provinsi)';
  }
}

let lastParams = {};
// currentRows now holds only the CURRENT PAGE's rows (server-paginated —
// see the perf-fix note above applyCommonFilters()), not the full result
// set. currentPage/totalFound track pagination state that renderResults()
// and renderPager() read, since there's no full in-memory array left to
// derive them from.
let currentRows = [];
let currentPage = 1;
let totalFound = 0;
let hiddenCount = 0;

function getPageSize() {
  return parseInt(sessionStorage.getItem('page_size') || '10', 10);
}

// Defaults populated on first load from the DB
let defaultMinDate = null;
let defaultMaxDate = null;

// LABEL_CUTOFF dihapus 2026-09-30 — sudah tidak dipakai di logika mana pun
// sejak fix 2026-09-24 membuat badge "Dalam Proses Analisis" per-baris murni
// data-driven (lihat isLabeled di renderResults(), cek lu_relevan DAN
// pengeluaran_relevan langsung dari row, bukan dibanding suatu tanggal statis)
// — jadi menyisakan konstanta ini hanya berisiko tampak seperti masih
// dipakai padahal tidak. Untuk konteks kenapa itu aman: per 2026-09-30,
// seluruh baris `news` sudah berstatus jelas (batch 1 ~9k habis discreening/
// dilapus/dipengeluaran; batch 2 ~23k legacy Copilot sudah berlabel sejak
// sebelum tool labeling ini ada) — lihat komentar LABEL_CUTOFF di dashboard.js
// untuk detail lengkap kenapa tidak ada lagi baris yang "belum diproses".


// ====================================
// NEWS SEARCH SKELETON LOADER
// ====================================
function renderNewsSearchSkeleton(count = 4) {
  const card = `
    <div class="news-search-skeleton">
      <div class="skeleton-line skeleton-title"></div>
      <div class="skeleton-line skeleton-meta"></div>
      <div class="skeleton-line skeleton-summary"></div>
      <div class="skeleton-line skeleton-summary"></div>
    </div>
  `;
  return card.repeat(count);
}

// ====================================
// FORMAT DATE
// ====================================
function formatDateIndo(dateString) {
  const d = new Date(dateString);
  // timeZone: "Asia/Jakarta" explicit so this reads correctly regardless of the
  // viewer's browser timezone -- publication_datetime is true UTC as of the
  // 2026-10-04 backfill (see CLAUDE.md "publication_datetime timezone bug").
  return new Intl.DateTimeFormat("id-ID", {
    day: "2-digit",
    month: "long",
    year: "numeric",
    timeZone: "Asia/Jakarta"
  }).format(d);
}


// ====================================
// SCOPE CHIP TOGGLE
// ====================================
function toggleScope(id, btn) {
  const cb = document.getElementById(id);
  cb.checked = !cb.checked;
  btn.classList.toggle('active', cb.checked);
  search(1);
}

// ====================================
// URUTKAN HASIL
// ====================================
// Sorting is applied server-side (see search()'s .order() call) since
// pagination is now server-side too — there's no full in-memory result set
// left to re-sort client-side (see the perf-fix note above search()).
let sortOrder = 'desc';

// ====================================
// PRESET PERIODE (NEWS SEARCH)
// ====================================
function buildNewsPresetOptions() {
  const now      = new Date();
  const thisYear = now.getFullYear();
  const thisMonth = now.getMonth(); // 0-indexed

  const BULAN_NAMA = [
    'Januari','Februari','Maret','April','Mei','Juni',
    'Juli','Agustus','September','Oktober','November','Desember'
  ];

  // ── Triwulan ──────────────────────────────────────────
  const groupTw = document.getElementById('news-preset-group-tw');
  const quarters = [
    { label: `Triwulan I ${thisYear}  (Jan–Mar)`,  from: `${thisYear}-01-01`, to: `${thisYear}-03-31`, endMonth: 2  },
    { label: `Triwulan II ${thisYear} (Apr–Jun)`,  from: `${thisYear}-04-01`, to: `${thisYear}-06-30`, endMonth: 5  },
    { label: `Triwulan III ${thisYear} (Jul–Sep)`, from: `${thisYear}-07-01`, to: `${thisYear}-09-30`, endMonth: 8  },
    { label: `Triwulan IV ${thisYear} (Okt–Des)`,  from: `${thisYear}-10-01`, to: `${thisYear}-12-31`, endMonth: 11 }
  ];
  quarters.forEach(q => {
    const opt = document.createElement('option');
    opt.value = `tw|${q.from}|${q.to}`;
    opt.textContent = q.label;
    if (thisMonth < q.endMonth - 2) opt.disabled = true;
    groupTw.appendChild(opt);
  });

  // ── Bulanan: Januari s.d. bulan ini ──────────────────
  const groupBln = document.getElementById('news-preset-group-bln');
  for (let m = 0; m <= thisMonth; m++) {
    const opt     = document.createElement('option');
    const mm      = String(m + 1).padStart(2, '0');
    const lastDay = new Date(thisYear, m + 1, 0).getDate();
    opt.value     = `bln|${thisYear}-${mm}-01|${thisYear}-${mm}-${lastDay}`;
    opt.textContent = `${BULAN_NAMA[m]} ${thisYear}`;
    groupBln.appendChild(opt);
  }
}

function applyNewsPreset() {
  const val      = document.getElementById('news_preset').value;
  const maxDate = defaultMaxDate || new Date().toISOString().split('T')[0];
  const now     = new Date();
  const y       = now.getFullYear();

  if (!val) return;

  let from, to;

  if (val === '30d') {
    const d = new Date(); d.setDate(d.getDate() - 30);
    from = d.toISOString().split('T')[0];
    to   = maxDate;
  } else if (val === 'year') {
    from = `${y}-01-01`;
    to   = maxDate;
  } else {
    const [, f, t] = val.split('|');
    from = f;
    to   = t > maxDate ? maxDate : t;
  }

  date_from.value = from;
  date_to.value   = to;
  search(1);
}

// ====================================
// FILTER KATA KUNCI (AND antar kata, OR antar kolom scope)
// ====================================
function splitKeywordWords(keyword) {
  // %,()  are stripped: % is an ILIKE wildcard, and ,() have special
  // meaning inside PostgREST's .or() filter DSL used by applyKeywordFilter.
  const cleaned = (keyword || '').replace(/[%,()]/g, '');
  const tokens = [];
  const re = /"([^"]+)"|(\S+)/g;
  let match;
  while ((match = re.exec(cleaned)) !== null) {
    const token = (match[1] || match[2] || '').trim().replace(/\s+/g, ' ');
    if (token) tokens.push(token);
  }
  return tokens;
}

function applyKeywordFilter(query, params) {
  if (!params.keyword) return query;

  const words = splitKeywordWords(params.keyword);

  words.forEach(word => {
    const parts = [];
    if (params.f_title)   parts.push(`title.ilike.%${word}%`);
    if (params.f_summary) parts.push(`summary.ilike.%${word}%`);
    if (params.f_full)    parts.push(`content.ilike.%${word}%`);
    if (parts.length) query = query.or(parts.join(','));
  });

  return query;
}

function escapeHtml(str) {
  const div = document.createElement('div');
  div.textContent = str;
  return div.innerHTML;
}

function escapeRegExp(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function highlightKeyword(text, words) {
  const escaped = escapeHtml(String(text ?? ''));
  if (!words || !words.length) return escaped;
  const pattern = words.map(escapeRegExp).join('|');
  if (!pattern) return escaped;
  const re = new RegExp(`(${pattern})`, 'gi');
  return escaped.replace(re, '<mark class="keyword-highlight">$1</mark>');
}

// ====================================
// FILTER BERSAMA (dipakai query halaman utama, hitung tersembunyi PDRB, dan ekspor)
// ====================================
// Perf fix (2026-09-24): search() used to fetch EVERY row matching the
// active filter (select('*'), batched 1000-at-a-time, no LIMIT) into
// `currentRows`, then renderPage() sliced/sorted that full in-memory array
// client-side purely to paginate. Measured against production: the default
// "30 Hari Terakhir" filter alone shipped ~16.2MB of JSON — worse than the
// Beranda bug fixed earlier the same day, since `select('*')` includes the
// full article body (`content`) for every matching row, not just a handful
// of short columns. Filtering, sorting, AND pagination now all happen in
// Postgres via .range()/.order() on the query itself; only the current
// page's rows (typically 10-50) are ever fetched for display. This helper
// applies the filters shared by all 3 query sites (the main paginated
// fetch, the PDRB "hidden count" query, and the full-result-set export)
// so they can't drift out of sync with each other.
function applyCommonFilters(query, params, { includePdrb = true } = {}) {
  if (params.region)       query = query.eq('region_final', params.region);
  if (params.lapus)        query = query.contains('kategori_lapus', [params.lapus]);
  query = applyPengeluaranFilter(query, params.pengeluaran);
  if (params.indikator_bps) query = query.contains('indikator_bps', [params.indikator_bps]);
  if (includePdrb && params.pdrb_relevan) query = query.or('lu_relevan.eq.Ya,pengeluaran_relevan.eq.Ya');
  // +07:00 explicit so "Dari"/"Sampai" (plain <input type="date"> values, meant
  // as WIB calendar days) compare correctly against publication_datetime, which
  // is true UTC as of the 2026-10-04 backfill (see CLAUDE.md "publication_datetime
  // timezone bug") -- an offset-less date string would be parsed using Postgres'
  // session timezone (UTC), silently shifting both ends of the range by 7 hours.
  if (params.date_from)    query = query.gte('publication_datetime', params.date_from + 'T00:00:00+07:00');
  if (params.date_to)      query = query.lte('publication_datetime', params.date_to + 'T23:59:59+07:00');
  const eventTimes = params.event_time ? params.event_time.split(',') : [];
  if (eventTimes.length > 0 && eventTimes.length < 3) query = query.in('event_time', eventTimes);
  query = applyKeywordFilter(query, params);
  return query;
}

// ====================================
// CARI
// ====================================
// `page` now genuinely selects which page to fetch from the server (it used
// to be accepted but ignored — every call re-fetched everything and always
// showed page 1; separate direct renderPage(i) calls handled in-memory page
// flips). See the perf-fix note on applyCommonFilters() above.
async function search(page = 1) {

  if (
    !f_title.checked &&
    !f_summary.checked &&
    !f_full.checked
  ) {
    showAlert("Pilih minimal satu kolom pencarian (Judul, Ringkasan, atau Artikel Lengkap).");
    return;
  }

  if (
    date_to.value &&
    date_from.value &&
    date_to.value < date_from.value
  ) {
    date_to.value = date_from.value;
  }

  lastParams = {
    keyword: keyword.value,
    region: region.value,
    lapus: lapus.value,
    pengeluaran: document.getElementById('pengeluaran_filter').value,
    indikator_bps: document.getElementById('indikator_bps_filter').value,
    pdrb_relevan: pdrb_only.checked,
    event_time: Array.from(
      document.querySelectorAll(".event_filter:checked")
    ).map(cb => cb.value).join(","),
    date_from: date_from.value,
    date_to: date_to.value,
    f_title: f_title.checked,
    f_summary: f_summary.checked,
    f_full: f_full.checked
  };

  result.innerHTML = renderNewsSearchSkeleton();
  currentPage = page;

  const pageSize = getPageSize();
  const from = (page - 1) * pageSize;
  const to = from + pageSize - 1;

  let mainQuery = db.from('news')
    .select('*', { count: 'exact' })
    .order('publication_datetime', { ascending: sortOrder === 'asc' })
    .range(from, to);
  mainQuery = applyCommonFilters(mainQuery, lastParams);

  let hiddenQuery = null;
  if (lastParams.pdrb_relevan) {
    hiddenQuery = db.from('news').select('*', { count: 'exact', head: true });
    hiddenQuery = applyCommonFilters(hiddenQuery, lastParams, { includePdrb: false });
  }

  const [mainResult, hiddenResult] = await Promise.all([
    mainQuery,
    hiddenQuery || Promise.resolve({ count: 0 })
  ]);

  const { data: rows, count, error } = mainResult;

  if (error) {
    console.error(error);
    result.innerHTML = `<div class="news-card">Gagal memuat data.</div>`;
    return;
  }

  totalFound = count || 0;
  hiddenCount = lastParams.pdrb_relevan
    ? Math.max(0, (hiddenResult.count || 0) - totalFound)
    : 0;

  currentRows = rows || [];
  renderResults();

  const { data: { session } } = await db.auth.getSession();
  if (session) {
    db.from('user_events').insert({
      user_id: session.user.id,
      event_type: 'search',
      payload: lastParams
    }).then(({ error }) => { if (error) console.error(error); });
  }
}


// Arah (Naik/Turun/Netral): badan singkat — cuma ikon panah + tooltip, bukan
// badge penuh seperti Lapus/Peng — supaya tidak menambah beban visual di
// card yang sudah padat. Kosong (belum ada arah, mis. relevan = Tidak, atau
// belum ikut diproses) tidak render apa-apa. Warna mengikuti arti: naik
// hijau, turun merah, netral abu-abu (badge-green/red/gray sudah ada di
// style.css, tapi ARAH_ICON dipakai sebagai teks badge, bukan warna latar,
// jadi cukup pinjam kelas .tooltip + span kecil terpisah dari badge utama
// supaya tooltip-nya tidak bentrok/nested dengan tooltip badge Lapus/Peng).
const ARAH_ICON = { Naik: '↑', Turun: '↓', Netral: '→' };
const ARAH_COLOR = { Naik: '#166534', Turun: '#dc2626', Netral: 'var(--muted)' };
function arahBadge(arah) {
  if (!arah || !ARAH_ICON[arah]) return '';
  return `
    <span
      class="tooltip"
      style="display:inline-flex;align-items:center;font-weight:700;font-size:15px;color:${ARAH_COLOR[arah]};padding:0 2px;"
      data-tooltip="Arah: ${arah}"
    >${ARAH_ICON[arah]}</span>
  `;
}

// ====================================
// TAMPILKAN HALAMAN
// ====================================
// Renders currentRows as-is (already just the current page's rows, fetched
// server-side by search() — see the perf-fix note above applyCommonFilters()).
// currentPage/totalFound are set by search() right before calling this.
function renderResults() {

  const pageSize = getPageSize();
  const totalPages = Math.max(1, Math.ceil(totalFound / pageSize));
  const rows = currentRows;

  const showingStart = totalFound === 0 ? 0 : (currentPage - 1) * pageSize + 1;
  const showingEnd = (currentPage - 1) * pageSize + rows.length;

  const keywordWords = splitKeywordWords(lastParams.keyword);

  const keywordNotice = lastParams.keyword
    ? ` • Kata kunci: "<b>${highlightKeyword(lastParams.keyword, keywordWords)}</b>"`
    : '';

  // Skema komponen pengeluaran (Provinsi/Kab-Kota) mengikuti filter wilayah aktif —
  // sama aturan dengan dashboard.js. Dihitung sekali di sini (semua kartu pada satu
  // hasil pencarian berbagi granularitas yang sama, filter wilayah single-select),
  // ditampilkan per-kartu di badge "Peng: ..." bukan di meta-bar — lihat pemakaian
  // di bawah pada bagian render kartu.
  const pengGranularity = getPengeluaranGranularity(lastParams.region);
  const pengLevelLabel  = pengGranularity === 'kabkota' ? 'Kab/Kota' : 'Provinsi';

  meta.innerHTML = `
    Ditemukan <b>${totalFound.toLocaleString('id-ID')}</b> artikel • Halaman <b>${currentPage}</b> dari <b>${totalPages.toLocaleString('id-ID')}</b> • Menampilkan <b>${showingStart.toLocaleString('id-ID')}</b>–<b>${showingEnd.toLocaleString('id-ID')}</b>${keywordNotice}
  `;

  const pdrbNotice = document.getElementById('pdrb-notice');
  pdrbNotice.innerHTML = hiddenCount > 0
    ? `<div class="pdrb-notice-bar"><b>${hiddenCount.toLocaleString('id-ID')}</b> berita non-PDRB tersembunyi — <a href="#" onclick="showAllPdrb(event)">Nonaktifkan filter PDRB</a></div>`
    : '';

  if (!rows.length) {
    const hasKeyword = !!lastParams.keyword;
    const hasFilters = !!(
      lastParams.region || lastParams.lapus || lastParams.pengeluaran || lastParams.pdrb_relevan
    );

    let hint = 'Coba ubah kata kunci atau perlonggar filter pencarian.';
    if (hasKeyword && hasFilters) {
      hint = `Tidak ada artikel yang cocok dengan kata kunci "<b>${escapeHtml(lastParams.keyword)}</b>" dan filter yang aktif. Coba kurangi filter atau ubah kata kunci.`;
    } else if (hasKeyword) {
      hint = `Tidak ada artikel yang memuat semua kata dari "<b>${escapeHtml(lastParams.keyword)}</b>". Coba kata kunci yang lebih singkat atau berbeda.`;
    } else if (hasFilters) {
      hint = 'Coba perlonggar filter yang aktif (wilayah, lapangan usaha, komponen pengeluaran, atau Hanya PDRB Relevan).';
    }

    result.innerHTML = `
      <div class="news-card no-results-card">
        <div class="no-results-icon">🔍</div>
        <div class="no-results-title">Tidak ada hasil ditemukan</div>
        <div class="no-results-hint">${hint}</div>
      </div>
    `;
    pager.innerHTML = "";
    return;
  }

  let html = "";

  rows.forEach((r) => {

    const formattedDate = formatDateIndo(r.publication_datetime);
    const citationText = `${r.title} (${r.source}, ${formattedDate})`;
    const summaryText = `${r.title}\n${r.summary}`;

    const highlightedTitle = highlightKeyword(r.title, keywordWords);
    const highlightedSummary = highlightKeyword(r.summary || "-", keywordWords);
    const highlightedContent = highlightKeyword(r.content || "-", keywordWords);

    // Relevansi PDRB: Ya jika relevan LU atau Pengeluaran
    // NULL berarti belum dilabel sama sekali. Lapus dan Pengeluaran dilabel
    // secara paralel oleh intern berbeda (lihat CLAUDE.md "PDRB labeling tool"),
    // jadi salah satu bisa sudah terisi sementara yang lain masih null — cek
    // keduanya, bukan cuma lu_relevan, supaya badge "Dalam Proses Analisis"
    // tidak muncul berdampingan dengan badge Peng/Lapus yang sudah ada isinya.
    const isLabeled = (r.lu_relevan !== null && r.lu_relevan !== undefined)
      || (r.pengeluaran_relevan !== null && r.pengeluaran_relevan !== undefined);
    const isRelevant = r.lu_relevan === 'Ya' || r.pengeluaran_relevan === 'Ya';

    // Lapangan Usaha: array → join untuk display, tooltip label panjang
    const lapusArr = r.kategori_lapus || [];
    const lapusShort = lapusArr.join(', ') || '-';
    const lapusLong = lapusArr.map(k => `${k} - ${LAPUS_LABELS[k] || k}`).join('\n');

    // Indikator BPS lain (selain PDRB). Nilainya sudah teks siap-tampil (bukan kode
    // yang perlu di-lookup seperti kategori_lapus), jadi tidak perlu LABELS map. "Tidak
    // Ada" di-filter keluar — badge hanya muncul kalau memang ada indikator nyata.
    // Nama indikator jauh lebih panjang dari kode Lapus ("A, G"), jadi kalau >1 badge
    // hanya menampilkan nilai pertama + jumlah sisanya supaya lebar badge tetap stabil
    // di tengah kartu yang sudah padat badge lain — daftar lengkap tetap di tooltip.
    const indikatorArr = (r.indikator_bps || []).filter(v => v !== 'Tidak Ada');
    const indikatorDisplay = indikatorArr.length > 1
      ? `${indikatorArr[0]} +${indikatorArr.length - 1} lainnya`
      : indikatorArr[0];

    // Komponen Pengeluaran. Skema (Provinsi/Kab-Kota) ikut ditandai di label badge
    // dan tooltip — lihat getPengeluaranGranularity() soal aturan Provinsi vs Kab/Kota.
    // Kode yang ditampilkan diterjemahkan ke kode kelompok di mode Kab/Kota
    // (pengeluaranDisplayCode) — kalau 2 kode artikel jatuh ke kelompok yang sama
    // (mis. 1f & 1j -> 1.d), dedupe pakai Map supaya tidak muncul kelompok dobel.
    const pengArr  = r.komponen_pengeluaran || [];
    const pengGroups = new Map();
    pengArr.forEach(k => {
      const displayCode = pengeluaranDisplayCode(k, pengGranularity);
      if (!pengGroups.has(displayCode)) pengGroups.set(displayCode, pengeluaranLabel(k, pengGranularity));
    });
    const pengShort = pengGroups.size ? [...pengGroups.keys()].join(', ') : '-';
    const pengLong  = [...pengGroups.entries()].map(([code, label]) => `${code} - ${label}`).join('\n');
    const pengSchemeLine = pengGranularity === 'kabkota'
      ? `Skema: Kab/Kota — ${lastParams.region} (7 kelompok resmi BPS, lebih ringkas dari rincian Provinsi).`
      : 'Skema: Provinsi (12 kategori resmi BPS).';

    html += `
      <article class="news-card">

        <div class="news-header">
          <div>
            <h3 class="news-title">
              <a href="${r.url}" target="_blank">
                ${highlightedTitle}
              </a>
            </h3>
            <div class="news-meta">
              ${formattedDate}
              •
              ${r.region_final || r.region || "-"}
              •
              ${r.source}
            </div>
          </div>
        </div>

        <div class="news-summary">
          ${highlightedSummary}
          <span
            class="tooltip info-icon"
            data-tooltip="Ringkasan dibuat menggunakan AI. Harap verifikasi jika diperlukan."
          >
            i
          </span>
        </div>

        <div class="badges">

          <span
            class="badge tooltip ${isLabeled ? (isRelevant ? "badge-green" : "badge-gray") : "badge-gray"}"
            data-tooltip="${isLabeled
              ? `PDRB: ${isRelevant ? 'YA' : 'TIDAK'} · LU: ${r.lu_relevan || '-'} · Pengeluaran: ${r.pengeluaran_relevan || '-'}. Label otomatis dari AI — gunakan sebagai panduan awal, bukan keputusan final.`
              : "Belum dianalisis. Label akan tersedia pada batch berikutnya."}"
          >
            ${isLabeled ? `PDRB: ${isRelevant ? "YA" : "TIDAK"}` : "Dalam Proses Analisis"}
          </span>

          ${lapusArr.length > 0 ? `
            <span
              class="badge badge-blue tooltip"
              data-tooltip="${lapusLong} — Dibuat menggunakan model Machine Learning terlatih. Harap verifikasi jika diperlukan."
            >
              Lapus: ${lapusShort}
            </span>
          ` : ""}
          ${arahBadge(r.arah_lapus)}

          ${pengArr.length > 0 ? `
            <span
              class="badge badge-blue tooltip"
              data-tooltip="${pengLong}\n${pengSchemeLine} Dibuat menggunakan klasifikasi AI. Harap verifikasi jika diperlukan."
              style="background:#fef3c7;color:#92400e;"
            >
              Peng: ${pengShort} (${pengLevelLabel})
            </span>
          ` : ""}
          ${arahBadge(r.arah_pengeluaran)}

          ${r.event_time ? `
            <span
              class="badge badge-gray tooltip"
              data-tooltip="Status kejadian ditentukan AI dari isi artikel saat ditulis — bukan relatif terhadap tanggal publikasi atau hari ini, dan bisa berbeda antar-artikel untuk topik yang sama."
            >
              ${r.event_time}
            </span>
          ` : ""}

          ${indikatorArr.length > 0 ? `
            <span
              class="badge tooltip"
              style="background:#e0e7ff;color:#3730a3;"
              data-tooltip="${indikatorArr.join(', ')} — Indikator BPS lain (selain PDRB) yang disebut artikel ini. Dihasilkan klasifikasi AI. Harap verifikasi jika diperlukan."
            >
              Indikator: ${indikatorDisplay}
            </span>
          ` : ""}

        </div>

        <div class="card-actions">

          <button
            class="card-btn"
            onclick='copyText(${JSON.stringify(citationText)}, this)'
          >
            Salin Kutipan
          </button>

          <button
            class="card-btn"
            onclick='copyText(${JSON.stringify(summaryText)}, this)'
          >
            Salin Ringkasan
          </button>

          <button
            class="card-btn"
            onclick="toggleArticle(this)"
            data-url="${r.url}"
          >
            Artikel Lengkap
          </button>

        </div>

        <div class="full-article">${highlightedContent}</div>

      </article>
    `;
  });

  result.innerHTML = html;
  renderPager(currentPage, totalPages);
  updateUrl(currentPage);

  requestAnimationFrame(() => {
    const pagerEl = document.querySelector('.pager.fixed-bottom');
    const pagerHeight = pagerEl ? pagerEl.getBoundingClientRect().height : 0;
    const paddingBottom = pagerHeight + 16 + 8;
    result.style.paddingBottom = paddingBottom + 'px';
    console.log('Parent element: #result (.cards-container)');
    console.log('Pager height (getBoundingClientRect):', pagerHeight + 'px');
    console.log('Final padding-bottom applied:', paddingBottom + 'px');
  });

  window.scrollTo({ top: 0, behavior: "smooth" });
}


function updateUrl(page) {
  try {
    const url = new URL(window.location);
    const params = url.searchParams;
    params.set('page', page);
    params.set('page_size', getPageSize());
    history.replaceState(null, '', url.pathname + '?' + params.toString());
  } catch (e) {
    // ignore
  }
}


// ====================================
// NAVIGASI HALAMAN
// ====================================
// Each button now calls search(i) rather than a pure in-memory renderPage(i)
// — pagination is server-side (see the perf-fix note above
// applyCommonFilters()), so flipping pages fetches that page fresh.
function renderPager(page, totalPages) {

  let html = "";

  if (page > 1) {
    html += `<button onclick="search(1)" title="Halaman Pertama">«</button>`;
    html += `<button onclick="search(${page - 1})" title="Sebelumnya">‹</button>`;
  }

  for (let i = 1; i <= totalPages; i++) {
    if (i >= page - 2 && i <= page + 2) {
      html += `
        <button
          class="${i === page ? 'active' : ''}"
          onclick="search(${i})"
        >
          ${i}
        </button>
      `;
    }
  }

  if (page < totalPages) {
    html += `<button onclick="search(${page + 1})" title="Berikutnya">›</button>`;
    html += `<button onclick="search(${totalPages})" title="Halaman Terakhir">»</button>`;
  }

  if (totalPages > 5) {
    html += `
      <span class="pager-jump">
        <label for="jump_page_input">ke hal.</label>
        <input
          type="number"
          id="jump_page_input"
          min="1"
          max="${totalPages}"
          placeholder="${page}"
          onkeydown="if (event.key === 'Enter') jumpToPage(${totalPages})"
        >
        <button type="button" onclick="jumpToPage(${totalPages})" title="Ke halaman ini" aria-label="Ke halaman ini">→</button>
      </span>
    `;
  }

  pager.innerHTML = html;
}

function jumpToPage(totalPages) {
  const input = document.getElementById('jump_page_input');
  let target = parseInt(input.value, 10);
  if (!target || target < 1) target = 1;
  if (target > totalPages) target = totalPages;
  search(target);
}


// ====================================
// SALIN TEKS
// ====================================
function copyText(text, btn) {
  navigator.clipboard.writeText(text);
  const original = btn.textContent;
  btn.textContent = "✓ Tersalin!";
  btn.disabled = true;
  setTimeout(() => {
    btn.textContent = original;
    btn.disabled = false;
  }, 1500);
}


// ====================================
// TAMPILKAN/SEMBUNYIKAN ARTIKEL
// ====================================
function toggleArticle(btn) {
  const article = btn.parentElement.nextElementSibling;
  article.classList.toggle("show");
  btn.textContent = article.classList.contains("show")
    ? "Sembunyikan"
    : "Artikel Lengkap";

  if (article.classList.contains("show")) {
    (async () => {
      const { data: { session } } = await db.auth.getSession();
      if (session) {
        db.from('user_events').insert({
          user_id: session.user.id,
          event_type: 'article_expand',
          payload: { url: btn.dataset.url }
        }).then(({ error }) => { if (error) console.error(error); });
      }
    })();
  }
}


// ====================================
// TAMPILKAN SEMUA (NONAKTIFKAN FILTER PDRB)
// ====================================
function showAllPdrb(e) {
  e.preventDefault();
  pdrb_only.checked = false;
  localStorage.setItem("babelens_pdrb_filter", "false");
  search(1);
}


// ====================================
// RESET
// ====================================
function resetSearch() {

  keyword.value = "";
  updateKeywordClearVisibility();
  region.value = "";
  renderPengeluaranFilterOptions();
  lapus.value = "";
  document.getElementById('pengeluaran_filter').value = "";
  document.getElementById('indikator_bps_filter').value = "";
  document.getElementById('news_preset').value = "30d";  pdrb_only.checked = false;
  localStorage.setItem("babelens_pdrb_filter", "false");
  f_title.checked = true;
  f_summary.checked = true;
  f_full.checked = false;
  // Sync chips ke state checkbox
  document.querySelectorAll('.scope-chip').forEach(chip => {
    const cb = document.getElementById(chip.dataset.cb);
    if (cb) chip.classList.toggle('active', cb.checked);
  });

  sortOrder = 'desc';
  document.getElementById('sort_select').value = 'desc';

  document.querySelectorAll(".event_filter").forEach(cb => cb.checked = true);

  const maxD = defaultMaxDate || new Date().toISOString().split('T')[0];
  const minD = (() => {
    const d = new Date(maxD);
    d.setDate(d.getDate() - 30);
    return d.toISOString().split('T')[0];
  })();

  date_from.value = minD;
  date_to.value   = maxD;

  search(1);
}


// ====================================
// EVENT OTOMATIS PENCARIAN
// ====================================
["region", "lapus", "pengeluaran_filter", "indikator_bps_filter", "date_from", "date_to"]
  .forEach(id => {
    document.getElementById(id).addEventListener("change", () => {
      if (id === "region") renderPengeluaranFilterOptions();
      search(1);
    });
  });

document.getElementById('news_preset').addEventListener('change', applyNewsPreset);

document.getElementById('sort_select').addEventListener('change', function () {
  sortOrder = this.value;
  search(1);
});

pdrb_only.addEventListener("change", () => {
  localStorage.setItem("babelens_pdrb_filter", pdrb_only.checked);
  search(1);
});

document.querySelectorAll(".event_filter").forEach(cb => {
  cb.addEventListener("change", () => search(1));
});

/* Page size change handler: calculates the first visible article index based on the current page and old page size, updates the page size in sessionStorage, then fetches the new page (server-side — see the perf-fix note above applyCommonFilters()) so the same articles remain visible. After rendering, it scrolls to the article that was at the top of the viewport before the change. */
document.getElementById("page_size_select").addEventListener("change", async function () {
  const oldPageSize = getPageSize();
  const firstVisibleIndex = (currentPage - 1) * oldPageSize;

  const newPageSize = parseInt(this.value, 10);
  sessionStorage.setItem('page_size', this.value);

  const newPage = Math.floor(firstVisibleIndex / newPageSize) + 1;
  await search(newPage);

  const cardIndex = firstVisibleIndex % newPageSize;
  const cards = result.querySelectorAll('article.news-card');
  if (cardIndex > 0 && cards[cardIndex]) {
    cards[cardIndex].scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
});

keyword.addEventListener("keydown", e => {
  if (e.key === "Enter") search(1);
});

const keywordClearBtn = document.getElementById('keyword_clear');
const keywordSearchBtn = document.getElementById('keyword_search_btn');

function updateKeywordClearVisibility() {
  keywordClearBtn.classList.toggle('visible', keyword.value.length > 0);
}

keyword.addEventListener('input', updateKeywordClearVisibility);
updateKeywordClearVisibility();

keywordClearBtn.addEventListener('click', () => {
  keyword.value = '';
  updateKeywordClearVisibility();
  keyword.focus();
  search(1);
});

keywordSearchBtn.addEventListener('click', () => search(1));

function updatePagerVisibility() {
  const pager = document.getElementById("pager");
  if (!pager) return;
  const show = window.scrollY >= 300;
  pager.classList.toggle("visible", show);
  // Lets a mobile-only CSS rule (style.css, @media max-width:960px) push
  // #feedback-wrapper above the floating pager so they don't overlap —
  // see the "Tombol pager melayang" fix.
  document.body.classList.toggle("pager-visible", show);
}

window.addEventListener("scroll", updatePagerVisibility);
window.addEventListener("load", updatePagerVisibility);

// ====================================
// VALIDASI TANGGAL
// ====================================
date_from.addEventListener("change", function () {
  if (this.value) {
    date_to.min = this.value;
    if (date_to.value && date_to.value < this.value) {
      date_to.value = "";
    }
  }
});

date_to.addEventListener("change", function () {
  if (this.value && this.value < date_from.value) {
    this.value = "";
  }
});


// ====================================
// MUAT PERTAMA KALI
// ====================================
// DOMContentLoaded (bukan window.onload): jangan menunggu font/gambar sebelum mencari.
document.addEventListener('DOMContentLoaded', async () => {

  const { data } = await db.from('news')
    .select('publication_datetime')
    .order('publication_datetime', { ascending: false })
    .limit(1);

  let maxDate, minDate;

  if (data && data.length > 0) {
    const latest = new Date(data[0].publication_datetime);
    const earliest = new Date(latest);
    earliest.setDate(earliest.getDate() - 30);
    maxDate = latest.toISOString().split('T')[0];
    minDate = earliest.toISOString().split('T')[0];
  } else {
    const today = new Date();
    maxDate = today.toISOString().split('T')[0];
    const fallback = new Date();
    fallback.setDate(fallback.getDate() - 30);
    minDate = fallback.toISOString().split('T')[0];
  }

  defaultMinDate = minDate;
  defaultMaxDate = maxDate;

  date_from.value = minDate;
  date_to.value   = maxDate;
  date_from.max = maxDate;
  date_to.max = maxDate;

  const datasetMin = "2025-10-01";
  date_from.min = datasetMin;
  date_to.min = date_from.value || datasetMin;

  document.getElementById("page_size_select").value = getPageSize();

  buildNewsPresetOptions();

  pdrb_only.checked = localStorage.getItem("babelens_pdrb_filter") === "true";

  // Browser bisa mengembalikan nilai <select> sebelumnya saat reload (bfcache/
  // autofill) tanpa memicu event "change" — pastikan grouping filter pengeluaran
  // tetap sinkron dengan wilayah yang benar-benar aktif saat halaman dimuat.
  renderPengeluaranFilterOptions();

  document.querySelectorAll('#feedback-stars span').forEach(s => {
    s.addEventListener('click', () => {
      feedbackRating = parseInt(s.dataset.value);
      updateStars(feedbackRating);
    });
  });

  search(1);
});


// ====================================
// EKSPOR KE EXCEL
// ====================================
// Export needs every row matching the active filter, not just the current
// page — currentRows only holds one page now (see the perf-fix note above
// applyCommonFilters()), so this runs its own fetch. It still has to page
// through the full result set (Supabase caps rows per request), but skips
// the heaviest column (`content`, the full article body) since export never
// uses it — only the columns actually referenced in exportData below.
const EXPORT_COLUMNS = [
  'title', 'publication_datetime', 'source', 'region_final', 'category',
  'event_time', 'lu_relevan', 'pengeluaran_relevan', 'kategori_lapus',
  'arah_lapus', 'komponen_pengeluaran', 'arah_pengeluaran', 'indikator_bps',
  'summary', 'url'
].join(', ');

async function fetchAllRowsForExport() {
  const BATCH = 1000;
  let allRows = [];
  let from = 0;

  while (true) {
    let query = db.from('news')
      .select(EXPORT_COLUMNS)
      .order('publication_datetime', { ascending: sortOrder === 'asc' })
      .range(from, from + BATCH - 1);
    query = applyCommonFilters(query, lastParams);

    const { data: rows, error } = await query;
    if (error) {
      console.error(error);
      return null;
    }

    allRows = allRows.concat(rows || []);
    if (!rows || rows.length < BATCH) break;
    from += BATCH;
  }

  return allRows;
}

async function exportToExcel() {

  if (!totalFound) {
    showAlert("Tidak ada data untuk diekspor.");
    return;
  }

  const exportBtn = document.querySelector('.export-btn');
  const originalLabel = exportBtn ? exportBtn.textContent : null;
  if (exportBtn) {
    exportBtn.disabled = true;
    exportBtn.textContent = 'Mengunduh...';
  }

  const exportRows = await fetchAllRowsForExport();

  if (exportBtn) {
    exportBtn.disabled = false;
    exportBtn.textContent = originalLabel;
  }

  if (exportRows === null) {
    showAlert("Gagal mengambil data untuk diekspor. Coba lagi.");
    return;
  }

  // Skema pengeluaran (Provinsi/Kab-Kota) mengikuti filter wilayah aktif, sama
  // aturan dengan dashboard.js dan meta-bar pencarian. Ditandai di NAMA KOLOM
  // (bukan baris judul terpisah) supaya keterangannya tetap melekat ke data kalau
  // user menyortir/menyalin sebagian baris di Excel.
  const pengGranularity = getPengeluaranGranularity(lastParams.region);
  const pengColSuffix = pengGranularity === 'kabkota' ? ' (Kab/Kota)' : ' (Provinsi)';
  const pengColName    = `Komp. Pengeluaran${pengColSuffix}`;
  const pengColName2   = `Komp. Pengeluaran 2${pengColSuffix}`;

  const exportData = exportRows.map((r, i) => {
    const isRelevant = r.lu_relevan === 'Ya' || r.pengeluaran_relevan === 'Ya';
    const lapusArr = r.kategori_lapus || [];
    const pengArr  = r.komponen_pengeluaran || [];

    const lapusLabel = code => code ? `${code} - ${LAPUS_LABELS[code] || code}` : "-";

    // Dedupe ke kode kelompok Kab/Kota sebelum dipecah ke 2 kolom — kalau kedua kode
    // Provinsi artikel jatuh ke kelompok yang sama (mis. 1g & 1i -> 1.e), harusnya
    // cuma muncul sekali di kolom pertama, bukan diulang di kolom kedua. Sama pola
    // dengan dedupe di badge kartu (renderResults()) — lihat pengeluaranDisplayCode().
    const pengGroups = new Map();
    pengArr.forEach(k => {
      const displayCode = pengeluaranDisplayCode(k, pengGranularity);
      if (!pengGroups.has(displayCode)) pengGroups.set(displayCode, pengeluaranLabel(k, pengGranularity));
    });
    const pengEntries = [...pengGroups.entries()];
    const pengLabel = entry => entry ? `${entry[0]} - ${entry[1]}` : "-";

    return {
      "No": i + 1,
      "Judul": r.title || "-",
      "Tanggal": r.publication_datetime ? formatDateIndo(r.publication_datetime) : "-",
      "Sumber": r.source || "-",
      "Wilayah": r.region_final || "-",
      "Kategori": r.category || "-",
      "Status Kejadian": r.event_time || "-",
      "PDRB Relevan": isRelevant ? "YA" : "TIDAK",
      "LU Relevan": r.lu_relevan || "-",
      "Lap. Usaha": lapusLabel(lapusArr[0]),
      "Lap. Usaha 2": lapusLabel(lapusArr[1]),
      "Arah Lap. Usaha": r.arah_lapus || "-",
      "Pengeluaran Relevan": r.pengeluaran_relevan || "-",
      [pengColName]: pengLabel(pengEntries[0]),
      [pengColName2]: pengLabel(pengEntries[1]),
      "Arah Pengeluaran": r.arah_pengeluaran || "-",
      "Indikator BPS Lain": (r.indikator_bps || []).filter(v => v !== 'Tidak Ada').join(', ') || "-",
      "Ringkasan": r.summary || "-",
      "URL": r.url || "-",
      "Kutipan": r.title
        ? `${r.title} (${r.source || "-"}, ${r.publication_datetime ? formatDateIndo(r.publication_datetime) : "-"})`
        : "-",
    };
  });

  const ws = XLSX.utils.json_to_sheet(exportData);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, "Babelens");

  ws['!cols'] = [
    { wch: 5  },  // No
    { wch: 50 },  // Judul
    { wch: 18 },  // Tanggal
    { wch: 20 },  // Sumber
    { wch: 20 },  // Wilayah
    { wch: 20 },  // Kategori
    { wch: 18 },  // Status Kejadian
    { wch: 15 },  // PDRB Relevan
    { wch: 12 },  // LU Relevan
    { wch: 45 },  // Lap. Usaha
    { wch: 45 },  // Lap. Usaha 2
    { wch: 14 },  // Arah Lap. Usaha
    { wch: 18 },  // Pengeluaran Relevan
    { wch: 40 },  // Komp. Pengeluaran
    { wch: 40 },  // Komp. Pengeluaran 2
    { wch: 14 },  // Arah Pengeluaran
    { wch: 40 },  // Indikator BPS Lain
    { wch: 60 },  // Ringkasan
    { wch: 40 },  // URL
    { wch: 80 },  // Kutipan
  ];

  const filename = `babelens_${date_from.value}_${date_to.value}.xlsx`;
  XLSX.writeFile(wb, filename);

  (async () => {
    const { data: { session } } = await db.auth.getSession();
    if (session) {
      db.from('user_events').insert({
        user_id: session.user.id,
        event_type: 'export_excel',
        payload: { row_count: exportRows.length, filters: lastParams }
      }).then(({ error }) => { if (error) console.error(error); });
    }
  })();
}


// ====================================
// UMPAN BALIK
// ====================================
let feedbackRating = 0;

function openFeedback() {
  feedbackRating = 0;
  document.getElementById('feedback-message').value = '';
  document.getElementById('feedback-status').textContent = '';
  document.getElementById('feedback-submit').disabled = false;
  updateStars(0);
  document.getElementById('feedback-overlay').classList.add('open');
}

function closeFeedback(e, force = false) {
  if (force || (e && e.target === document.getElementById('feedback-overlay'))) {
    document.getElementById('feedback-overlay').classList.remove('open');
  }
}

function updateStars(value) {
  document.querySelectorAll('#feedback-stars span').forEach(s => {
    s.classList.toggle('active', parseInt(s.dataset.value) <= value);
  });
}

async function submitFeedback() {
  if (!feedbackRating) {
    document.getElementById('feedback-status').textContent = 'Pilih rating bintang dulu.';
    return;
  }

  const submitBtn = document.getElementById('feedback-submit');
  submitBtn.disabled = true;
  document.getElementById('feedback-status').textContent = 'Mengirim...';

  const { data: { session } } = await db.auth.getSession();

  const { error } = await db.from('feedback').insert({
    user_id: session?.user?.id || null,
    rating: feedbackRating,
    message: document.getElementById('feedback-message').value.trim() || null,
    page: 'news'
  });

  if (error) {
    document.getElementById('feedback-status').textContent = 'Gagal mengirim. Coba lagi.';
    console.error('Feedback error:', JSON.stringify(error));
    submitBtn.disabled = false;
  } else {
    document.getElementById('feedback-status').innerHTML =
      '✓ Masukan kamu sudah kami terima. Terima kasih telah membantu Babelens menjadi lebih baik!';
    document.getElementById('feedback-submit').disabled = true;
    setTimeout(() => closeFeedback(null, true), 3000);
  }
}