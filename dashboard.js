const db = window.db;

// LABEL_CUTOFF dihapus 2026-09-30 (butuh update manual tiap batch pelabelan,
// gampang basi — nilainya masih 2026-07-18 sampai baru diketahui salah).
// Diverifikasi langsung ke Supabase (bukan cuma tabel antrean): dari 32.046
// baris `news`, TIDAK ADA baris yang benar-benar belum tersentuh pelabelan.
// Batch 1 (~9k, ditangani tool ini) sudah 100% habis discreening/dilapus/
// dipengeluaran; batch 2 (~23k legacy Copilot) sudah punya label sejak
// sebelum tool ini ada. Baris yang lu_relevan/pengeluaran_relevan-nya masih
// null semuanya batch 1 yang Tidak Lolos Pengecekan Awal — keputusan final
// by design (submit_label() tidak menulis "Tidak" ke kolom itu untuk batch 1,
// beda dari alur relabel batch 2), bukan "belum diproses", dan tersebar di
// seluruh rentang tanggal — bukan konsentrasi di bulan-bulan terbaru — jadi
// tidak ada lagi alasan membatasi tanggal akhir dashboard ke suatu cutoff.
// `todayStr()` di bawah cuma mencegah user memilih tanggal akhir di masa
// depan (mis. preset Triwulan IV sebelum Triwulan IV dimulai), tidak
// terkait status pelabelan sama sekali — jadi tidak perlu di-maintain.
// Kalau pola "belum diproses tersebar di rentang tanggal manapun" ini
// berubah lagi di masa depan (mis. ada gap pelabelan baru), pertimbangkan
// endpoint yang mengembalikan cutoff aktual dari data, bukan konstanta statis.
//
// PENTING: pakai komponen tanggal LOKAL (getFullYear/Month/Date), BUKAN
// toISOString() (yang berbasis UTC) — ditemukan & diperbaiki 2026-09-30
// lewat pengujian nyata: browser pengguna di WIB (UTC+7) jam 00:00-06:59
// punya tanggal lokal sudah "besok" sementara toISOString() masih
// mengembalikan tanggal UTC "kemarin", sehingga dash_to salah mundur satu
// hari setiap dini hari — pola bug yang sama dengan catatan WIB-vs-UTC di
// labeling_my_progress() (lihat CLAUDE.md, "Per-labeler progress").
function todayStr() {
  const d = new Date();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${mm}-${dd}`;
}
const DATASET_START = '2025-10-01'; // tanggal data paling awal di Supabase

const CHART_COLORS = {
  pdrbRelevant:    '#16a34a',
  pdrbNotRelevant: '#9ca3af',
  lapus:           '#6366f1',   // indigo — sektor produksi/lapangan usaha
  pengeluaran:     '#d97706',   // amber  — sisi pengeluaran/konsumsi
  wilayah:         '#0d9488',   // teal   — geografis
  status: {
    'Sudah Terjadi':    '#1d4ed8',
    'Sedang Terjadi':   '#60a5fa',
    'Akan Terjadi':     '#bfdbfe',
    'Tidak Disebutkan': '#e2e8f0'
  },
  neutral: '#d1d5db'
};

// Perf fix (2026-09-24): dashboard used to fetch every raw `news` row
// matching the active filter (no LIMIT) and aggregate client-side — this
// shipped several MB of JSON per load and grew daily as `news` grew. All
// aggregation now happens in Postgres via the dashboard_summary() RPC
// (see supabase/migrations/20260924110000_dashboard_summary_rpc.sql);
// `summary` holds its jsonb result (total/pdrb/lapus/pengeluaran/wilayah/
// status/monthly), replacing the old rawData/lastFilteredData row arrays
// every render function used to re-aggregate from scratch.
let summary = null;

// ====================================
// LABEL MAPS
// ====================================
const LAPUS_LABELS = {
  A:    'Pertanian, Kehutanan, dan Perikanan',
  B:    'Pertambangan dan Penggalian',
  C:    'Industri Pengolahan',
  D:    'Pengadaan Listrik dan Gas',
  E:    'Pengadaan Air, Pengelolaan Sampah, Limbah dan Daur Ulang',
  F:    'Konstruksi',
  G:    'Perdagangan Besar dan Eceran; Reparasi Mobil dan Sepeda Motor',
  H:    'Transportasi dan Pergudangan',
  I:    'Penyediaan Akomodasi dan Makan Minum',
  J:    'Informasi dan Komunikasi',
  K:    'Jasa Keuangan dan Asuransi',
  L:    'Real Estat',
  MN:   'Jasa Perusahaan',
  O:    'Administrasi Pemerintahan, Pertahanan dan Jaminan Sosial Wajib',
  P:    'Jasa Pendidikan',
  Q:    'Jasa Kesehatan dan Kegiatan Sosial',
  RSTU: 'Jasa Lainnya'
};

const LAPUS_SHORT_LABELS = {
  A:    'Pertanian & Perikanan',
  B:    'Pertambangan',
  C:    'Industri Pengolahan',
  D:    'Listrik & Gas',
  E:    'Air & Limbah',
  F:    'Konstruksi',
  G:    'Perdagangan & Reparasi',
  H:    'Transportasi',
  I:    'Akomodasi & Kuliner',
  J:    'Informasi & Komunikasi',
  K:    'Jasa Keuangan',
  L:    'Real Estat',
  MN:   'Jasa Perusahaan',
  O:    'Adm. Pemerintahan',
  P:    'Jasa Pendidikan',
  Q:    'Jasa Kesehatan',
  RSTU: 'Jasa Lainnya'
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

const PENGELUARAN_SHORT_LABELS = {
  '1a': 'Makanan & Minuman',
  '1b': 'Alkohol & Rokok',
  '1c': 'Pakaian',
  '1d': 'Perumahan & Energi',
  '1e': 'Perabot RT',
  '1f': 'Kesehatan',
  '1g': 'Transportasi',
  '1h': 'Komunikasi',
  '1i': 'Rekreasi & Budaya',
  '1j': 'Pendidikan',
  '1k': 'Hotel & Penginapan',
  '1l': 'Barang Pribadi',
  '1':  'Konsumsi RT',
  '2':  'Konsumsi LNPRT',
  '3':  'Konsumsi Pemerintah',
  '4':  'PMTB',
  '5':  'Perubahan Inventori',
  '6':  'Ekspor LN',
  '7':  'Impor LN'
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

// ====================================
// HELPERS
// ====================================
// Re-groups an already-aggregated {code: count} object (from
// dashboard_summary()'s "pengeluaran" field, always at Provinsi
// granularity) into the coarser Kab/Kota scheme by summing counts —
// mathematically identical to counting raw rows per Kab/Kota code, since
// PENGELUARAN_PROVINSI_TO_KABKOTA only ever merges Provinsi codes together,
// never splits one.
function regroupPengeluaran(counts, granularity) {
  if (granularity !== 'kabkota') return counts;
  return Object.entries(counts).reduce((acc, [code, n]) => {
    const key = PENGELUARAN_PROVINSI_TO_KABKOTA[code] || code;
    acc[key] = (acc[key] || 0) + n;
    return acc;
  }, {});
}

// Kode agregat non-PKRT ('1'-'7': Konsumsi LNPRT, Pemerintah, PMTB, dst.) tidak
// punya padanan di taksonomi Kab/Kota (yang cuma pecahan dari kode '1' PKRT) —
// jatuhkan ke label Provinsi supaya tetap deskriptif, bukan cuma menampilkan kode
// mentah ("3 · 3") di mode Kab/Kota.
function pengeluaranLabel(code, granularity) {
  if (granularity === 'kabkota') return PENGELUARAN_KABKOTA_LABELS[code] || PENGELUARAN_LABELS[code] || code;
  return PENGELUARAN_LABELS[code] || code;
}
function pengeluaranShortLabel(code, granularity) {
  if (granularity === 'kabkota') return PENGELUARAN_KABKOTA_LABELS[code] || PENGELUARAN_SHORT_LABELS[code] || code;
  return PENGELUARAN_SHORT_LABELS[code] || code;
}

// Level pengeluaran mengikuti filter wilayah yang sudah ada: satu kab/kota dipilih
// -> skema resmi BPS Kab/Kota (7 kelompok, lebih ringkas); tanpa filter, atau
// "Bangka Belitung" (opsi provinsi penuh di #dash_region, bukan kab/kota) -> skema
// Provinsi (12 kode, lebih rinci). Lihat CLAUDE.md item 3 soal kenapa granularitasnya
// beda (bukan soal role user, murni skema BPS resmi).
function getPengeluaranGranularity(region) {
  return (region && region !== 'Bangka Belitung') ? 'kabkota' : 'provinsi';
}

// Update judul chart + modal + tooltip info supaya perubahan skema (12 kode jadi
// 7 kelompok) terlihat disengaja, bukan seperti data hilang/bug.
function updatePengeluaranLevelUI(granularity, region) {
  const titleEl      = document.getElementById('pengeluaran-chart-title');
  const infoEl       = document.getElementById('pengeluaran-level-info');
  const modalTitleEl = document.getElementById('peng-modal-title');

  const suffix = granularity === 'kabkota'
    ? `(tingkat Kab/Kota — ${region})`
    : '(tingkat Provinsi)';
  const tooltipText = granularity === 'kabkota'
    ? `Menampilkan skema resmi BPS level Kab/Kota (7 kelompok) karena Anda memfilter ke wilayah "${region}". Skema ini lebih ringkas dari rincian tingkat Provinsi (12 kategori).`
    : 'Menampilkan skema resmi BPS level Provinsi (12 kategori). Pilih satu wilayah Kab/Kota di filter untuk melihat rincian sesuai skema resmi BPS di level tersebut.';

  if (titleEl)      titleEl.textContent = `5 Komponen Pengeluaran Terbanyak ${suffix}`;
  if (infoEl)       infoEl.dataset.tooltip = tooltipText;
  if (modalTitleEl) modalTitleEl.textContent = `Semua Komponen Pengeluaran ${suffix}`;
}

const fmt = n => n.toLocaleString('id-ID');

// ====================================
// INIT
// ====================================
// DOMContentLoaded (bukan window.onload): jangan menunggu font/gambar sebelum meminta data.
// Script `defer` sudah jalan semua sebelum event ini.
document.addEventListener('DOMContentLoaded', async () => {
  document.getElementById('dash_from').value = `${new Date().getFullYear()}-01-01`;
  document.getElementById('dash_from').min   = DATASET_START;
  document.getElementById('dash_to').value   = todayStr();

  document.getElementById('dash_region').addEventListener('change', applyFiltersAndRender);
  document.getElementById('dash_pdrb_only').addEventListener('change', applyFiltersAndRender);
  document.getElementById('dash_preset').addEventListener('change', applyPreset);
  document.getElementById('dash-status-retry').addEventListener('click', loadDashboard);

  buildPresetOptions();
  loadRunningText();
  loadDashboard();
});

// ====================================
// RUNNING TEXT
// ====================================
function escHtml(v) {
  return String(v == null ? '' : v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

async function loadRunningText() {
  const today = new Date();
  const yesterday = new Date(today);
  yesterday.setDate(yesterday.getDate() - 1);
  const yesterdayStr = yesterday.toISOString().slice(0, 10);

  const KEYWORDS = [
    'timah', 'lada', 'kaolin', 'sawit', 'ekspor', 'investasi',
    'ekonomi', 'pariwisata', 'inflasi', 'umkm', 'tambang', 'perikanan'
  ];

  // Cache 5 menit di sessionStorage (2026-12-07): navigasi balik ke Beranda tidak
  // mengulang 2 query. Kedua query dijalankan paralel (dulu berurutan);
  // prioritas 1 dipakai bila ada isinya, kalau tidak jatuh ke keyword.
  const TICKER_KEY = 'babelens_ticker_v1:' + yesterdayStr;
  let data = null;
  try {
    const rec = JSON.parse(sessionStorage.getItem(TICKER_KEY) || 'null');
    if (rec && Date.now() - rec.t < 5 * 60 * 1000) data = rec.d;
  } catch (e) {}

  if (!data) {
    const kwFilter = KEYWORDS.map(k => `title.ilike.%${k}%`).join(',');
    const [prio, kw] = await Promise.all([
      // Prioritas 1: artikel PDRB relevan (hari ini & kemarin)
      db.from('news')
        .select('title, url')
        .gte('publication_datetime', yesterdayStr)
        .or('lu_relevan.eq.Ya,pengeluaran_relevan.eq.Ya')
        .order('publication_datetime', { ascending: false })
        .limit(10),
      // Fallback: filter keyword strategis pada judul
      db.from('news')
        .select('title, url')
        .gte('publication_datetime', yesterdayStr)
        .or(kwFilter)
        .order('publication_datetime', { ascending: false })
        .limit(10)
    ]);
    data = (prio.data && prio.data.length) ? prio.data : (kw.data || []);
    if (!prio.error && !kw.error) {
      try { sessionStorage.setItem(TICKER_KEY, JSON.stringify({ t: Date.now(), d: data })); } catch (e) {}
    }
  }

  const bar   = document.getElementById('running-text-bar');
  const inner = document.getElementById('running-text-inner');

  if (!data || data.length === 0) {
    bar.style.display = 'none';
    return;
  }

  const sep      = '<span class="running-text-sep">·</span>';
  const itemsHtml = data
    .map(item => `<a class="running-text-item" href="${escHtml(item.url)}" target="_blank" rel="noopener">${escHtml(item.title)}</a>`)
    .join(sep);

  // Duplikat untuk seamless loop (animasi geser -50%)
  inner.innerHTML = itemsHtml + sep + itemsHtml;

  // Kecepatan berdasarkan panjang total karakter judul
  const totalChars = data.reduce((sum, item) => sum + item.title.length, 0);
  const duration   = Math.max(60, Math.round(totalChars * 0.35));
  inner.style.animationDuration = `${duration}s`;

  bar.style.display = 'flex';
}

// ====================================
// PRESET PERIODE
// ====================================
const BULAN_NAMA = [
  'Januari','Februari','Maret','April','Mei','Juni',
  'Juli','Agustus','September','Oktober','November','Desember'
];

function buildPresetOptions() {
  const now        = new Date();
  const thisYear   = now.getFullYear();
  const thisMonth  = now.getMonth(); // 0-indexed

  // ── Triwulan ──────────────────────────────────────────
  const groupTw = document.getElementById('preset-group-tw');
  const quarters = [
    { label: `Triwulan I ${thisYear}  (Jan–Mar)`,  from: `${thisYear}-01-01`, to: `${thisYear}-03-31`, endMonth: 2  },
    { label: `Triwulan II ${thisYear} (Apr–Jun)`,  from: `${thisYear}-04-01`, to: `${thisYear}-06-30`, endMonth: 5  },
    { label: `Triwulan III ${thisYear} (Jul–Sep)`, from: `${thisYear}-07-01`, to: `${thisYear}-09-30`, endMonth: 8  },
    { label: `Triwulan IV ${thisYear} (Okt–Des)`,  from: `${thisYear}-10-01`, to: `${thisYear}-12-31`, endMonth: 11 }
  ];

  quarters.forEach(q => {
    const opt     = document.createElement('option');
    opt.value     = `tw|${q.from}|${q.to}`;
    opt.textContent = q.label;
    // Disable triwulan yang belum dimulai
    if (thisMonth < q.endMonth - 2) opt.disabled = true;
    groupTw.appendChild(opt);
  });

  // ── Bulanan ───────────────────────────────────────────
  const groupBln = document.getElementById('preset-group-bln');
  // Tampilkan bulan dari Januari tahun ini sampai bulan ini
  for (let m = 0; m <= thisMonth; m++) {
    const opt       = document.createElement('option');
    const mm        = String(m + 1).padStart(2, '0');
    const lastDay   = new Date(thisYear, m + 1, 0).getDate();
    opt.value       = `bln|${thisYear}-${mm}-01|${thisYear}-${mm}-${lastDay}`;
    opt.textContent = `${BULAN_NAMA[m]} ${thisYear}`;
    groupBln.appendChild(opt);
  }
}

function applyPreset() {
  const val      = document.getElementById('dash_preset').value;
  const dashFrom = document.getElementById('dash_from');
  const dashTo   = document.getElementById('dash_to');

  if (!val) return;

  const now      = new Date();
  const thisYear = now.getFullYear();

  const today = todayStr();
  if (val === 'year') {
    dashFrom.value = `${thisYear}-01-01`;
    dashTo.value   = today;
  } else if (val === 'all') {
    dashFrom.value = DATASET_START;
    dashTo.value   = today;
  } else {
    // format: "tw|from|to" atau "bln|from|to"
    const [, from, to] = val.split('|');
    dashFrom.value = from;
    // Batasi tanggal akhir ke hari ini kalau periode (mis. triwulan berjalan) melewatinya
    dashTo.value   = to > today ? today : to;
  }

  loadDashboard();
}

// ====================================
// LOAD DASHBOARD
// ====================================
// Reads all 4 filters (date range, region, PDRB-only) and calls the
// dashboard_summary() RPC, which does the filtering AND aggregation in
// Postgres in one round trip — see the perf-fix note near `let summary`
// above. Every filter control (date "Terapkan", region dropdown, PDRB-only
// checkbox, period preset) triggers this same function; there is no more
// separate client-side re-filter step.
// Stale-while-revalidate (2026-12-07): hasil terakhir per kombinasi filter
// disimpan di localStorage dan langsung ditampilkan, lalu data segar diambil di
// latar belakang dan menimpanya. Kunjungan ulang / filter yang pernah dipakai
// jadi instan walau server lambat. Cache hanya berisi agregat publik (sama
// dengan yang dilihat pengunjung belum-login), jadi aman disimpan.
const SUMMARY_CACHE_PREFIX = 'babelens_dash_v1:';
const SUMMARY_CACHE_MAX_AGE_MS = 24 * 60 * 60 * 1000;
const SUMMARY_CACHE_MAX_KEYS = 30;

function readSummaryCache(key) {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    const rec = JSON.parse(raw);
    if (rec && rec.d && Date.now() - rec.t < SUMMARY_CACHE_MAX_AGE_MS) return rec.d;
    localStorage.removeItem(key);
  } catch (e) { /* storage tidak tersedia / rusak: abaikan, anggap tanpa cache */ }
  return null;
}

function writeSummaryCache(key, data) {
  try {
    localStorage.setItem(key, JSON.stringify({ t: Date.now(), d: data }));
    const keys = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && k.startsWith(SUMMARY_CACHE_PREFIX)) {
        let t = 0;
        try { t = JSON.parse(localStorage.getItem(k)).t || 0; } catch (e) {}
        keys.push([k, t]);
      }
    }
    if (keys.length > SUMMARY_CACHE_MAX_KEYS) {
      keys.sort((a, b) => a[1] - b[1]);
      keys.slice(0, keys.length - SUMMARY_CACHE_MAX_KEYS).forEach(([k]) => localStorage.removeItem(k));
    }
  } catch (e) { /* quota penuh / mode privat: lewati */ }
}

function renderDashboardAll(data, region) {
  summary = data;
  updateWilayahVisibility(region);
  renderStats(data, region);
  renderTren(data);
  renderLapus(data);
  renderPengeluaran(data);
  renderWilayah(data);
  renderStatus(data);
}

// Nomor permintaan: respons yang datang terlambat (filter sudah diganti lagi)
// dibuang supaya tidak menimpa tampilan yang lebih baru.
let loadSeq = 0;

async function loadDashboard() {
  const dateFrom = document.getElementById('dash_from').value;
  const dateTo   = document.getElementById('dash_to').value;
  const region   = document.getElementById('dash_region').value;
  const pdrbOnly = document.getElementById('dash_pdrb_only').checked;

  const seq = ++loadSeq;
  const cacheKey = `${SUMMARY_CACHE_PREFIX}${dateFrom}|${dateTo}|${region}|${pdrbOnly}`;

  const cached = readSummaryCache(cacheKey);
  if (cached) renderDashboardAll(cached, region);

  const params = {
    p_date_from: dateFrom || null,
    p_date_to:   dateTo   || null,
    p_region:    region   || null,
    p_pdrb_only: pdrbOnly
  };

  // Retry otomatis (2026-12-07): kegagalan sesaat (timeout anon 3 dtk, jaringan)
  // tidak lagi membuat dashboard kosong tanpa pesan.
  const RETRY_DELAYS_MS = [1000, 2500];
  let data = null;
  let failed = false;
  if (!cached) setDashStatus('loading', 'Memuat data dashboard…');
  for (let attempt = 0; attempt <= RETRY_DELAYS_MS.length; attempt++) {
    let res;
    try {
      res = await db.rpc('dashboard_summary', params);
    } catch (e) {
      res = { data: null, error: e };
    }
    if (seq !== loadSeq) return;
    if (!res.error && res.data) { data = res.data; break; }
    console.warn('[dashboard] RPC gagal (percobaan ' + (attempt + 1) + ')', res.error);
    if (attempt < RETRY_DELAYS_MS.length) {
      if (!cached) setDashStatus('loading', 'Memuat data dashboard… (mencoba lagi)');
      await new Promise(r => setTimeout(r, RETRY_DELAYS_MS[attempt]));
      if (seq !== loadSeq) return;
    } else {
      failed = true;
    }
  }

  if (failed) {
    setDashStatus('error', cached
      ? 'Tidak bisa memperbarui data. Yang tampil adalah data tersimpan dari kunjungan sebelumnya.'
      : 'Data dashboard gagal dimuat. Periksa koneksi lalu coba lagi.');
    return;
  }

  setDashStatus(null);
  writeSummaryCache(cacheKey, data);
  renderDashboardAll(data, region);
}

// Banner status di atas dashboard: 'loading' | 'error' | null (sembunyikan).
function setDashStatus(kind, text) {
  const box = document.getElementById('dash-status');
  if (!box) return;
  if (!kind) { box.hidden = true; return; }
  box.className = 'dash-status ' + (kind === 'error' ? 'is-error' : 'is-loading');
  document.getElementById('dash-status-text').textContent = text;
  box.hidden = false;
}

// Kept as an alias so existing "change" listeners (region, PDRB-only) don't
// need renaming — filtering now happens server-side inside loadDashboard()
// itself, so there's nothing left to do client-side after fetching.
function applyFiltersAndRender() {
  loadDashboard();
}

// ====================================
// WILAYAH VISIBILITY
// ====================================
function updateWilayahVisibility(region) {
  const wrapWilayah = document.getElementById('wrap-wilayah');
  const wrapTren    = document.getElementById('wrap-tren');

  if (region) {
    // Region spesifik: sembunyikan chart wilayah, tren melebar
    wrapWilayah.classList.add('hidden');
    wrapTren.classList.add('tren-expanded');
  } else {
    wrapWilayah.classList.remove('hidden');
    wrapTren.classList.remove('tren-expanded');
  }

  // Resize chart tren setelah layout berubah
  setTimeout(() => {
    echarts.getInstanceByDom(document.getElementById('chart-tren'))?.resize();
    echarts.getInstanceByDom(document.getElementById('chart-wilayah'))?.resize();
  }, 60);
}

// ====================================
// STAT CARDS
// ====================================
function renderStats(summary, region) {
  const total       = summary.total;
  const pdrb        = summary.pdrb;
  const luRelevan   = summary.lu_relevan_count;
  const pengRelevan = summary.pengeluaran_relevan_count;
  const lapusCount  = Object.keys(summary.lapus).length;
  const granularity = getPengeluaranGranularity(region);
  const pengCount   = Object.keys(regroupPengeluaran(summary.pengeluaran, granularity)).length;
  const wilayahCount = Object.keys(summary.wilayah).length;

  document.getElementById('stat-total').textContent       = total.toLocaleString('id-ID');
  document.getElementById('stat-pdrb').textContent        = pdrb.toLocaleString('id-ID');
  document.getElementById('stat-pdrb-pct').textContent    = total
    ? `${(pdrb / total * 100).toLocaleString('id-ID', { maximumFractionDigits: 1 })}%`
    : '';
  document.getElementById('stat-lapus').textContent       = lapusCount;
  document.getElementById('stat-pengeluaran').textContent = pengCount;
  document.getElementById('stat-wilayah').textContent     = wilayahCount;

  const pengInfoEl = document.getElementById('stat-pengeluaran-info');
  if (pengInfoEl) {
    pengInfoEl.dataset.tooltip = granularity === 'kabkota'
      ? `Jumlah kategori pengeluaran yang ada beritanya, skema BPS Kab/Kota (${region}): 7 kelompok subkomponen PKRT (Pengeluaran Konsumsi Rumah Tangga, kode 1.a–1.g) + 7 komponen utama PDRB (kode 1–7), maksimal 14. Bisa kurang jika ada kategori yang belum ada beritanya pada filter ini.`
      : `Jumlah kategori pengeluaran yang ada beritanya, skema BPS Provinsi: 12 subkomponen PKRT (Pengeluaran Konsumsi Rumah Tangga, kode 1a–1l) + 7 komponen utama PDRB (kode 1–7), maksimal 19. Bisa kurang jika ada kategori yang belum ada beritanya pada filter ini.`;
  }

  const infoEl = document.getElementById('stat-pdrb-info');
  if (infoEl) {
    const pctOfTotal = n => total
      ? `${(n / total * 100).toLocaleString('id-ID', { maximumFractionDigits: 1 })}%`
      : '0%';
    infoEl.dataset.tooltip =
      `Lapangan Usaha: ${luRelevan.toLocaleString('id-ID')} artikel (${pctOfTotal(luRelevan)} dari total) — `
      + `Pengeluaran: ${pengRelevan.toLocaleString('id-ID')} artikel (${pctOfTotal(pengRelevan)} dari total). `
      + `Total PDRB Relevan bukan penjumlahan keduanya karena satu artikel bisa relevan di keduanya sekaligus.`;
  }
}

// ====================================
// CHART: JUMLAH BERITA PER BULAN
// ====================================
function renderTren(summary) {
  // summary.monthly: { "YYYY-MM": { total, relevant } }, already aggregated
  // server-side by dashboard_summary().
  const monthly = summary.monthly;

  const BULAN_ID = ['Januari','Februari','Maret','April','Mei','Juni',
                    'Juli','Agustus','September','Oktober','November','Desember'];

  const BULAN_SINGKAT = ['Jan','Feb','Mar','Apr','Mei','Jun','Jul','Agu','Sep','Okt','Nov','Des'];

  const keys           = Object.keys(monthly).sort();
  const indoLabels     = keys.map(k => {
    const [year, month] = k.split('-');
    return `${BULAN_ID[parseInt(month, 10) - 1]}\n${year}`;
  });
  // Label singkat 1-baris untuk layar sempit — dipakai di bawah (bug 2026-09-30:
  // interval:0 dulu memaksa semua label penuh tampil meski tidak muat, jadi
  // bertabrakan begitu jumlah bulan data tumbuh lewat 7-8 bar di ~390px lebar
  // mobile, mis. setelah LABEL_CUTOFF dihapus dan rentang default tahun ini
  // bisa mencapai 9+ bulan).
  const shortLabels    = keys.map(k => {
    const [year, month] = k.split('-');
    return `${BULAN_SINGKAT[parseInt(month, 10) - 1]} '${year.slice(2)}`;
  });
  const relevantValues    = keys.map(k => monthly[k].relevant || 0);
  const notRelevantValues = keys.map(k => (monthly[k].total || 0) - (monthly[k].relevant || 0));
  const totalValues       = keys.map(k => monthly[k].total || 0);

  const maxTotal     = Math.max(...totalValues, 1);
  const minLabelValue = maxTotal * 0.05;

  const el    = document.getElementById('chart-tren');
  const chart = echarts.getInstanceByDom(el) || echarts.init(el);

  // Pilih label penuh 2-baris (lebar cukup) atau singkat 1-baris dirotasi
  // (sempit) berdasarkan lebar kontainer aktual saat ini — lihat catatan
  // shortLabels di atas.
  function xAxisLabelOption() {
    const narrow = el.clientWidth < 500;
    return narrow
      ? { fontSize: 10, interval: 0, rotate: 45 }
      : { fontSize: 11, interval: 0, rotate: 0 };
  }
  function currentLabels() {
    return el.clientWidth < 500 ? shortLabels : indoLabels;
  }

  chart.setOption({
    tooltip: {
      trigger: 'axis',
      axisPointer: { type: 'shadow' },
      formatter: params => {
        const idx  = params[0].dataIndex;
        const rel  = relevantValues[idx];
        const tot  = totalValues[idx];
        const pct  = tot > 0 ? ((rel / tot) * 100).toFixed(1) : '0';
        const label = indoLabels[idx].replace('\n', ' ');
        return `<b>${label}</b><br/>`
          + `Relevan: <b>${fmt(rel)}</b> (${pct}%)<br/>`
          + `Tidak: <b>${fmt(notRelevantValues[idx])}</b><br/>`
          + `Total: <b>${fmt(tot)}</b>`;
      }
    },
    legend: { show: false },
    xAxis: { type: 'category', data: currentLabels(), axisLabel: xAxisLabelOption() },
    yAxis: { type: 'value', axisLabel: { show: false }, splitLine: { show: false } },
    series: [
      {
        name: 'PDRB Relevan',
        type: 'bar',
        stack: 'total',
        data: relevantValues,
        itemStyle: { color: CHART_COLORS.pdrbRelevant, borderRadius: [4, 4, 0, 0] },
        label: {
          show: true,
          position: 'insideTop',
          fontSize: 11,
          formatter: p => (p.value === 0 || p.value < minLabelValue) ? '' : fmt(p.value)
        }
      },
      {
        name: 'Tidak Relevan',
        type: 'bar',
        stack: 'total',
        data: notRelevantValues,
        itemStyle: { color: CHART_COLORS.pdrbNotRelevant, borderRadius: [4, 4, 0, 0] },
        label: { show: false }
      },
      {
        // Invisible series hanya untuk menampilkan total label di atas bar
        name: 'Total',
        type: 'bar',
        stack: 'total',
        data: totalValues.map(() => 0),
        itemStyle: { color: 'transparent' },
        tooltip: { show: false },
        label: {
          show: true,
          position: 'top',
          fontSize: 10,
          color: '#9ca3af',
          formatter: p => fmt(totalValues[p.dataIndex])
        }
      }
    ],
    grid: { left: 10, right: 20, bottom: 30, top: 24 }
  });
  window.addEventListener('resize', () => {
    chart.resize();
    chart.setOption({ xAxis: { data: currentLabels(), axisLabel: xAxisLabelOption() } });
  });
}

// ====================================
// CHART: LAPANGAN USAHA (TOP 5)
// ====================================
function renderLapus(summary) {
  const sorted = Object.entries(summary.lapus).sort((a, b) => b[1] - a[1]).slice(0, 5);

  const el    = document.getElementById('chart-lapus');
  const chart = echarts.getInstanceByDom(el) || echarts.init(el);

  const labelRatio = 0.45;
  const labelWidth = Math.round(chart.getWidth() * labelRatio) - 10;

  chart.setOption({
    tooltip: {
      trigger: 'axis',
      axisPointer: { type: 'shadow' },
      formatter: p => {
        const code = p[0].name;
        return `${LAPUS_LABELS[code] || code} (${code})<br/><b>${fmt(p[0].value)}</b>`;
      }
    },
    xAxis: { type: 'value', axisLabel: { show: false }, splitLine: { show: false } },
    yAxis: {
      type: 'category',
      data: sorted.map(x => x[0]).reverse(),
      axisLabel: {
        formatter: code => `${code} · ${LAPUS_SHORT_LABELS[code] || code}`,
        fontSize: 11,
        width: labelWidth,
        overflow: 'truncate',
        ellipsis: '...'
      }
    },
    series: [{
      type: 'bar',
      data: sorted.map(x => x[1]).reverse(),
      itemStyle: { color: CHART_COLORS.lapus, borderRadius: [0, 4, 4, 0] },
      label: { show: true, position: 'right', fontSize: 11, formatter: p => fmt(p.value) }
    }],
    grid: { left: `${Math.round(labelRatio * 100)}%`, right: 60, bottom: 10, top: 10 }
  });
  window.addEventListener('resize', () => chart.resize());
}

// ====================================
// CHART: KOMPONEN PENGELUARAN (TOP 5)
// ====================================
function renderPengeluaran(summary) {
  const region      = document.getElementById('dash_region').value;
  const granularity = getPengeluaranGranularity(region);
  updatePengeluaranLevelUI(granularity, region);

  const counts = regroupPengeluaran(summary.pengeluaran, granularity);
  const sorted = Object.entries(counts).sort((a, b) => b[1] - a[1]).slice(0, 5);

  const el    = document.getElementById('chart-pengeluaran');
  const chart = echarts.getInstanceByDom(el) || echarts.init(el);

  const labelRatio = 0.45;
  const labelWidth = Math.round(chart.getWidth() * labelRatio) - 10;

  chart.setOption({
    tooltip: {
      trigger: 'axis',
      axisPointer: { type: 'shadow' },
      formatter: p => {
        const code = p[0].name;
        return `${pengeluaranLabel(code, granularity)} (${code})<br/><b>${fmt(p[0].value)}</b>`;
      }
    },
    xAxis: { type: 'value', axisLabel: { show: false }, splitLine: { show: false } },
    yAxis: {
      type: 'category',
      data: sorted.map(x => x[0]).reverse(),
      axisLabel: {
        formatter: code => `${code} · ${pengeluaranShortLabel(code, granularity)}`,
        fontSize: 11,
        width: labelWidth,
        overflow: 'truncate',
        ellipsis: '...'
      }
    },
    series: [{
      type: 'bar',
      data: sorted.map(x => x[1]).reverse(),
      itemStyle: { color: CHART_COLORS.pengeluaran, borderRadius: [0, 4, 4, 0] },
      label: { show: true, position: 'right', fontSize: 11, formatter: p => fmt(p.value) }
    }],
    grid: { left: `${Math.round(labelRatio * 100)}%`, right: 60, bottom: 10, top: 10 }
  });
  window.addEventListener('resize', () => chart.resize());
}

// ====================================
// CHART: DISTRIBUSI WILAYAH
// ====================================
function renderWilayah(summary) {
  const sorted = Object.entries(summary.wilayah).sort((a, b) => b[1] - a[1]);

  const el    = document.getElementById('chart-wilayah');
  const chart = echarts.getInstanceByDom(el) || echarts.init(el);

  const wilayahLabelRatio = 0.42;
  const wilayahLabelWidth = Math.round(chart.getWidth() * wilayahLabelRatio) - 10;

  chart.setOption({
    tooltip: {
      trigger: 'axis',
      axisPointer: { type: 'shadow' },
      formatter: p => `${p[0].name}<br/><b>${fmt(p[0].value)}</b>`
    },
    xAxis: { type: 'value', axisLabel: { show: false }, splitLine: { show: false } },
    yAxis: {
      type: 'category',
      data: sorted.map(x => x[0]).reverse(),
      axisLabel: {
        fontSize: 10,
        width: wilayahLabelWidth,
        overflow: 'truncate',
        ellipsis: '...'
      }
    },
    series: [{
      type: 'bar',
      data: sorted.map(x => x[1]).reverse(),
      itemStyle: { color: CHART_COLORS.wilayah, borderRadius: [0, 4, 4, 0] },
      label: { show: true, position: 'right', fontSize: 10, formatter: p => fmt(p.value) }
    }],
    grid: { left: `${Math.round(wilayahLabelRatio * 100)}%`, right: 55, bottom: 10, top: 10 }
  });
  window.addEventListener('resize', () => chart.resize());
}

// ====================================
// CHART: STATUS KEJADIAN
// ====================================
function renderStatus(summary) {
  const counts    = summary.status;
  const colors    = CHART_COLORS.status;
  const ORDER     = ['Sudah Terjadi', 'Sedang Terjadi', 'Akan Terjadi', 'Tidak Disebutkan'];
  const labels    = ORDER.filter(k => counts[k] !== undefined);
  const values    = labels.map(k => counts[k] || 0);
  const barColors = labels.map(k => colors[k] || CHART_COLORS.neutral);

  const el    = document.getElementById('chart-status');
  const chart = echarts.getInstanceByDom(el) || echarts.init(el);
  chart.setOption({
    tooltip: {
      trigger: 'axis',
      axisPointer: { type: 'shadow' },
      formatter: p => `${p[0].name}<br/><b>${fmt(p[0].value)}</b>`
    },
    xAxis: { type: 'value', show: false, splitLine: { show: false } },
    yAxis: {
      type: 'category',
      data: labels.map(l => l.replace(' ', '\n')),
      axisLabel: { fontSize: 11, lineHeight: 16 }
    },
    series: [{
      type: 'bar',
      data: values.map((v, i) => ({ value: v, itemStyle: { color: barColors[i] } })),
      label: { show: true, position: 'right', fontSize: 11, formatter: p => fmt(p.value) },
      itemStyle: { borderRadius: [0, 4, 4, 0] }
    }],
    grid: { left: 68, right: 50, bottom: 10, top: 10, containLabel: false }
  });
  window.addEventListener('resize', () => chart.resize());
}

// ====================================
// LAPUS MODAL
// ====================================
let lapusModalChart = null;

function openLapusModal() {
  document.getElementById('lapus-modal').classList.add('open');

  const counts = summary.lapus;
  const sorted = Object.entries(counts).sort((a, b) => b[1] - a[1]);

  const el = document.getElementById('chart-lapus-all');
  if (!lapusModalChart) lapusModalChart = echarts.init(el);

  // Tinggi dinamis: 36px per bar, minimum 300px
  el.style.height = Math.max(300, sorted.length * 36) + 'px';

  const labelRatio = 0.4;
  const labelWidth = Math.round(lapusModalChart.getWidth() * labelRatio) - 10;

  lapusModalChart.setOption({
    tooltip: {
      trigger: 'axis',
      axisPointer: { type: 'shadow' },
      formatter: p => {
        const code = p[0].name;
        return `${LAPUS_LABELS[code] || code} (${code})<br/><b>${fmt(p[0].value)}</b>`;
      }
    },
    xAxis: { type: 'value', axisLabel: { show: false }, splitLine: { show: false } },
    yAxis: {
      type: 'category',
      data: sorted.map(x => x[0]).reverse(),
      axisLabel: {
        fontSize: 12,
        formatter: code => `${code} · ${LAPUS_SHORT_LABELS[code] || code}`,
        overflow: 'truncate',
        ellipsis: '...',
        width: 160
      }
    },
    series: [{
      type: 'bar',
      data: sorted.map(x => x[1]).reverse(),
      itemStyle: { color: CHART_COLORS.lapus, borderRadius: [0, 4, 4, 0] },
      label: { show: true, position: 'right', fontSize: 12, formatter: p => fmt(p.value) }
    }],
    grid: { left: 8, right: 60, bottom: 10, top: 10, containLabel: true }
  });
  requestAnimationFrame(() => lapusModalChart.resize());
}

function closeLapusModal(e) {
  if (e.target === document.getElementById('lapus-modal'))
    document.getElementById('lapus-modal').classList.remove('open');
}

function closeLapusModalDirect() {
  document.getElementById('lapus-modal').classList.remove('open');
}

// ====================================
// PENGELUARAN MODAL
// ====================================
let pengModalChart = null;

function openPengModal() {
  document.getElementById('peng-modal').classList.add('open');

  const region      = document.getElementById('dash_region').value;
  const granularity = getPengeluaranGranularity(region);
  updatePengeluaranLevelUI(granularity, region);

  const counts = regroupPengeluaran(summary.pengeluaran, granularity);
  const sorted = Object.entries(counts).sort((a, b) => b[1] - a[1]);

  const el = document.getElementById('chart-peng-all');
  if (!pengModalChart) pengModalChart = echarts.init(el);

  // Tinggi dinamis: 36px per bar, minimum 300px
  el.style.height = Math.max(300, sorted.length * 36) + 'px';

  const labelRatio = 0.4;
  const labelWidth = Math.round(pengModalChart.getWidth() * labelRatio) - 10;

  pengModalChart.setOption({
    tooltip: {
      trigger: 'axis',
      axisPointer: { type: 'shadow' },
      formatter: p => {
        const code = p[0].name;
        return `${pengeluaranLabel(code, granularity)} (${code})<br/><b>${fmt(p[0].value)}</b>`;
      }
    },
    xAxis: { type: 'value', axisLabel: { show: false }, splitLine: { show: false } },
    yAxis: {
      type: 'category',
      data: sorted.map(x => x[0]).reverse(),
      axisLabel: {
        fontSize: 12,
        formatter: code => `${code} · ${pengeluaranShortLabel(code, granularity)}`,
        overflow: 'truncate',
        ellipsis: '...',
        width: 160
      }
    },
    series: [{
      type: 'bar',
      data: sorted.map(x => x[1]).reverse(),
      itemStyle: { color: CHART_COLORS.pengeluaran, borderRadius: [0, 4, 4, 0] },
      label: { show: true, position: 'right', fontSize: 12, formatter: p => fmt(p.value) }
    }],
    grid: { left: 8, right: 60, bottom: 10, top: 10, containLabel: true }
  });
  requestAnimationFrame(() => pengModalChart.resize());
}

function closePengModal(e) {
  if (e.target === document.getElementById('peng-modal'))
    document.getElementById('peng-modal').classList.remove('open');
}

function closePengModalDirect() {
  document.getElementById('peng-modal').classList.remove('open');
}