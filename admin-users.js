const ADMIN_FN_URL = 'https://cyqqohycenkoludiefgq.supabase.co/functions/v1/admin-users';

let adminUsersCache = [];
let adminActiveTab = 'recent';
const adminUsersFilter = { search: '', role: 'semua', status: 'semua' };
const adminUsersSort = { col: null, dir: 'asc' };

function renderSortIndicator(containerSelector, sortState) {
  document.querySelectorAll(`${containerSelector} thead th[data-sort]`).forEach(th => {
    th.classList.remove('sorted-asc', 'sorted-desc');
    if (sortState.col && th.dataset.sort === sortState.col) {
      th.classList.add(sortState.dir === 'asc' ? 'sorted-asc' : 'sorted-desc');
    }
  });
}

function adminUserStatusSortKey(u) {
  return [
    u.banned ? 'Nonaktif' : 'Aktif',
    u.is_admin ? 'Admin' : '',
    u.is_labeler ? 'Labeler' : '',
    u.must_change_password ? 'BelumGantiPassword' : ''
  ].join('|');
}

function compareAdminUsers(a, b, col) {
  switch (col) {
    case 'nip':
      return (a.nip_lama || '').localeCompare(b.nip_lama || '');
    case 'nama':
      return (a.nama || '').localeCompare(b.nama || '', 'id', { sensitivity: 'base' });
    case 'email':
      return (a.google_email || '').localeCompare(b.google_email || '', 'id', { sensitivity: 'base' });
    case 'status':
      return adminUserStatusSortKey(a).localeCompare(adminUserStatusSortKey(b));
    case 'login': {
      const va = a.last_activity ? new Date(a.last_activity).getTime() : -Infinity;
      const vb = b.last_activity ? new Date(b.last_activity).getTime() : -Infinity;
      return va - vb;
    }
    default:
      return 0;
  }
}

function sortAdminUsers(list) {
  if (!adminUsersSort.col) return list;
  const sorted = [...list].sort((a, b) => compareAdminUsers(a, b, adminUsersSort.col));
  if (adminUsersSort.dir === 'desc') sorted.reverse();
  return sorted;
}

function onAdminUsersSortClick(col) {
  if (adminUsersSort.col === col) {
    adminUsersSort.dir = adminUsersSort.dir === 'asc' ? 'desc' : 'asc';
  } else {
    adminUsersSort.col = col;
    adminUsersSort.dir = 'asc';
  }
  renderActiveTab();
}

document.addEventListener('DOMContentLoaded', () => {
  const thead = document.querySelector('#admin-users-view thead');
  if (!thead) return;
  thead.addEventListener('click', (e) => {
    const th = e.target.closest('th[data-sort]');
    if (!th) return;
    onAdminUsersSortClick(th.dataset.sort);
  });
});

function escapeHtml(str) {
  const div = document.createElement('div');
  div.textContent = str ?? '';
  return div.innerHTML;
}

async function callAdminFn(action, payload = {}) {
  const { data: { session } } = await window.db.auth.getSession();
  if (!session) throw new Error('Sesi tidak valid');
  const res = await fetch(ADMIN_FN_URL, {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${session.access_token}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({ action, ...payload })
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body?.error || 'Terjadi kesalahan');
  return body;
}

function formatLastActivity(iso) {
  if (!iso) return 'Belum pernah';
  const d = new Date(iso);
  return d.toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric' })
    + ' ' + d.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' });
}

function renderAdminUsers(users) {
  const tbody = document.getElementById('admin-users-tbody');
  renderSortIndicator('#admin-users-view', adminUsersSort);
  if (!users.length) {
    tbody.innerHTML = '<tr><td colspan="6">Tidak ada data.</td></tr>';
    return;
  }
  tbody.innerHTML = users.map(u => {
    const statusBadges = [
      u.is_admin ? '<span class="badge badge-blue">Admin</span>' : '',
      u.is_labeler ? '<span class="badge" style="background:#ede9fe;color:#6d28d9;">Labeler</span>' : '',
      u.must_change_password ? '<span class="badge badge-gray">Belum ganti password</span>' : '',
      u.banned ? '<span class="badge" style="background:#fee2e2;color:#dc2626;">Nonaktif</span>' : '<span class="badge badge-green">Aktif</span>'
    ].filter(Boolean).join(' ');

    return `
      <tr>
        <td>${escapeHtml(u.nip_lama)}</td>
        <td>${escapeHtml(u.nama)}</td>
        <td>${u.google_email ? escapeHtml(u.google_email) : '<span class="admin-muted">Belum terhubung</span>'}</td>
        <td>${statusBadges}</td>
        <td>${formatLastActivity(u.last_activity)}</td>
        <td>
          <div class="admin-actions">
            <button class="card-btn" data-edit-user-id="${u.id}">Edit</button>
            <button class="card-btn" onclick="resetUserPassword('${u.id}')">Reset Password</button>
            <button class="card-btn ${u.banned ? '' : 'danger'}" onclick="toggleUserBan('${u.id}', ${!u.banned})">${u.banned ? 'Aktifkan' : 'Nonaktifkan'}</button>
          </div>
        </td>
      </tr>
    `;
  }).join('');
}

function matchesAdminUsersFilter(u) {
  const { search, role, status } = adminUsersFilter;
  if (search) {
    const haystack = `${u.nama || ''} ${u.nip_lama || ''}`.toLowerCase();
    if (!haystack.includes(search)) return false;
  }
  if (role === 'admin' && !u.is_admin) return false;
  if (role === 'labeler' && !u.is_labeler) return false;
  if (role === 'biasa' && (u.is_admin || u.is_labeler)) return false;
  if (status === 'aktif' && u.banned) return false;
  if (status === 'nonaktif' && !u.banned) return false;
  if (status === 'belum_ganti_password' && !u.must_change_password) return false;
  return true;
}

function onAdminFilterChange() {
  adminUsersFilter.search = document.getElementById('admin-search').value.trim().toLowerCase();
  adminUsersFilter.role = document.getElementById('admin-filter-role').value;
  adminUsersFilter.status = document.getElementById('admin-filter-status').value;
  renderActiveTab();
}

function renderActiveTab() {
  let base;
  if (adminActiveTab === 'recent') {
    base = adminUsersCache
      .filter(u => u.last_activity)
      .sort((a, b) => new Date(b.last_activity) - new Date(a.last_activity));
  } else {
    base = [...adminUsersCache]
      .sort((a, b) => (a.nama || '').localeCompare(b.nama || '', 'id', { sensitivity: 'base' }));
  }
  renderAdminUsers(sortAdminUsers(base.filter(matchesAdminUsersFilter)));
}

function switchAdminTab(tab) {
  adminActiveTab = tab;
  document.getElementById('tab-btn-recent').classList.toggle('active', tab === 'recent');
  document.getElementById('tab-btn-all').classList.toggle('active', tab === 'all');
  document.getElementById('tab-btn-labeling').classList.toggle('active', tab === 'labeling');
  document.getElementById('tab-btn-detail').classList.toggle('active', tab === 'detail');
  document.getElementById('tab-btn-prompts').classList.toggle('active', tab === 'prompts');
  document.getElementById('tab-btn-usage').classList.toggle('active', tab === 'usage');

  const usersFilters = document.getElementById('admin-users-filters');
  const usersView = document.getElementById('admin-users-view');
  const labelingFilters = document.getElementById('admin-labeling-filters');
  const labelingView = document.getElementById('admin-labeling-view');
  const detailView = document.getElementById('admin-detail-view');
  const promptsView = document.getElementById('admin-prompts-view');
  const usageView = document.getElementById('admin-usage-view');

  usersFilters.hidden = tab !== 'recent' && tab !== 'all';
  usersView.hidden = tab !== 'recent' && tab !== 'all';
  labelingFilters.hidden = tab !== 'labeling';
  labelingView.hidden = tab !== 'labeling';
  detailView.hidden = tab !== 'detail';
  promptsView.hidden = tab !== 'prompts';
  usageView.hidden = tab !== 'usage';

  if (tab === 'labeling') {
    loadLabelingReport();
  } else if (tab === 'detail') {
    Promise.all([
      ensureLabelerOptionsLoaded(),
      ensurePromptVersiOptionsLoaded(detailState.jenis)
    ]).then(() => {
      syncDetailFilterInputs();
      loadDetailRows();
    });
  } else if (tab === 'prompts') {
    loadAllPrompts();
  } else if (tab === 'usage') {
    initUsageTab();
  } else {
    renderActiveTab();
  }
}

const JENIS_LABELS = { screener: 'Pengecekan Awal', lapus: 'Lapangan Usaha', pengeluaran: 'Pengeluaran' };
const LABELING_PAGE_BY_JENIS = { screener: 'labeling-screener.html', lapus: 'labeling-lapus.html', pengeluaran: 'labeling-pengeluaran.html' };

function formatReportDate(iso) {
  const d = new Date(iso);
  return d.toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric' });
}

// Specifically for news.publication_datetime (Detail Baris' "Tanggal" column +
// its Excel export) -- NOT for labeling_log/label_prompts created_at, which stay
// on formatReportDate() above. timeZone: 'Asia/Jakarta' explicit so this reads
// correctly regardless of the viewer's browser timezone -- publication_datetime
// is true UTC as of the 2026-10-04 backfill (see CLAUDE.md "publication_datetime
// timezone bug"). Same reasoning as news-search.js's formatDateIndo() and
// labeling-common.js's labelingFormatDate() -- keep the 3 in sync.
function formatPublicationDate(iso) {
  if (!iso) return '-';
  const d = new Date(iso);
  if (isNaN(d.getTime())) return '-';
  return d.toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Jakarta' });
}

// Monitoring produktivitas intern (LABELING_TOOL_PLAN.md bagian 7): jumlah submit per
// intern/jenis/hari, dihitung dari labeling_log. Nama diambil dari adminUsersCache
// (dimuat lewat Edge Function admin-users) karena RLS profiles tidak mengizinkan
// klien admin membaca profil user lain langsung — labeling_log sendiri sudah
// mengizinkan admin membaca semua baris (lihat migrasi labeling_tool_schema).
let labelingSourceFilter = 'labeling'; // '' | 'labeling' | 'review' (sinkron dengan <option selected> di HTML)

function onLabelingSourceFilterChange() {
  labelingSourceFilter = document.getElementById('labeling-source-filter').value;
  renderLabelingReportRows();
}

let labelingGroupMode = 'total'; // 'date' | 'total' (sinkron dengan <option selected> di HTML)

function labelingDefaultSort() {
  return labelingGroupMode === 'total' ? { col: 'total', dir: 'desc' } : { col: 'date', dir: 'desc' };
}

function onLabelingGroupChange() {
  labelingGroupMode = document.getElementById('labeling-group-filter').value;
  Object.assign(labelingSort, labelingDefaultSort());
  renderLabelingReportRows();
}

const LABELING_JENIS_COLS = ['screener', 'lapus', 'pengeluaran'];
const LABELING_SOURCE_LABELS = { labeling: 'Labeling', review: 'Review' };

async function loadLabelingReport() {
  const tbody = document.getElementById('admin-labeling-tbody');
  tbody.innerHTML = '<tr><td colspan="7">Memuat data...</td></tr>';

  try {
    if (!adminUsersCache.length) {
      const { users } = await callAdminFn('list');
      adminUsersCache = users || [];
    }
    const nameById = {};
    adminUsersCache.forEach(u => { nameById[u.id] = u.nama; });

    const since = new Date();
    since.setDate(since.getDate() - 30);

    const { data, error } = await window.db
      .from('labeling_log')
      .select('labeler_id, jenis, source, created_at')
      .gte('created_at', since.toISOString())
      .order('created_at', { ascending: false });

    if (error) throw error;

    const counts = {}; // key: date|labeler_id|jenis|source -> count
    (data || []).forEach(row => {
      const dateKey = new Date(row.created_at).toLocaleDateString('en-CA'); // YYYY-MM-DD lokal, sortable
      const source = row.source || 'labeling';
      const key = `${dateKey}|||${row.labeler_id}|||${row.jenis}|||${source}`;
      counts[key] = (counts[key] || 0) + 1;
    });

    // Satu entri per tanggal/labeler/sumber, dengan hitungan per jenis (dipivot jadi kolom).
    const byKey = {};
    Object.entries(counts).forEach(([key, count]) => {
      const [dateKey, labelerId, jenis, source] = key.split('|||');
      const k = `${dateKey}|||${labelerId}|||${source}`;
      if (!byKey[k]) {
        byKey[k] = {
          dateKey, labelerId, source,
          date: formatReportDate(`${dateKey}T12:00:00`),
          nama: nameById[labelerId] || labelerId,
          screener: 0, lapus: 0, pengeluaran: 0, total: 0
        };
      }
      if (LABELING_JENIS_COLS.includes(jenis)) byKey[k][jenis] += count;
      byKey[k].total += count;
    });
    labelingReportRows = Object.values(byKey);
    renderLabelingReportRows();
  } catch (err) {
    tbody.innerHTML = `<tr><td colspan="7">Gagal memuat data: ${escapeHtml(err.message)}</td></tr>`;
  }
}

let labelingReportRows = [];
const labelingSort = { col: 'total', dir: 'desc' };

function compareLabelingRows(a, b, col) {
  switch (col) {
    case 'date':
      return a.dateKey.localeCompare(b.dateKey);
    case 'nama':
      return (a.nama || '').localeCompare(b.nama || '', 'id', { sensitivity: 'base' });
    case 'source':
      return (LABELING_SOURCE_LABELS[a.source] || a.source).localeCompare(LABELING_SOURCE_LABELS[b.source] || b.source, 'id');
    case 'screener':
    case 'lapus':
    case 'pengeluaran':
    case 'total':
      return a[col] - b[col];
    default:
      return 0;
  }
}

function renderLabelingReportRows() {
  const tbody = document.getElementById('admin-labeling-tbody');
  renderSortIndicator('#admin-labeling-view', labelingSort);
  const totalMode = labelingGroupMode === 'total';
  const dateTh = document.getElementById('labeling-th-date');
  if (dateTh) dateTh.hidden = totalMode;
  const colCount = totalMode ? 6 : 7;
  let rows = labelingSourceFilter
    ? labelingReportRows.filter(r => r.source === labelingSourceFilter)
    : labelingReportRows;
  if (totalMode) {
    // Kumpulkan semua tanggal jadi satu baris per nama/sumber.
    const agg = {};
    rows.forEach(r => {
      const key = `${r.labelerId}|||${r.source}`;
      if (!agg[key]) agg[key] = { ...r, dateKey: '', date: null, screener: 0, lapus: 0, pengeluaran: 0, total: 0 };
      LABELING_JENIS_COLS.forEach(j => { agg[key][j] += r[j]; });
      agg[key].total += r.total;
    });
    rows = Object.values(agg);
  }
  if (!rows.length) {
    tbody.innerHTML = `<tr><td colspan="${colCount}">Belum ada aktivitas labeling dalam 30 hari terakhir.</td></tr>`;
    return;
  }
  const sortCol = totalMode && labelingSort.col === 'date' ? 'total' : labelingSort.col;
  const sorted = [...rows].sort((a, b) => {
    const primary = compareLabelingRows(a, b, sortCol);
    if (primary !== 0) return labelingSort.dir === 'asc' ? primary : -primary;
    return (b.total - a.total) || (a.nama || '').localeCompare(b.nama || '', 'id');
  });
  const jenisCell = (r, jenis) => r[jenis]
    ? `<td><button class="admin-link-btn" data-labeler-id="${escapeHtml(r.labelerId)}" data-jenis="${jenis}">${r[jenis]}</button></td>`
    : '<td>0</td>';
  tbody.innerHTML = sorted.map(r => `
      <tr>
        ${totalMode ? '' : `<td>${escapeHtml(r.date)}</td>`}
        <td><button class="admin-link-btn" data-labeler-id="${escapeHtml(r.labelerId)}" data-jenis="screener">${escapeHtml(r.nama)}</button></td>
        <td>${r.source === 'review' ? '<span class="badge badge-gray">Review</span>' : '<span class="badge badge-green">Labeling</span>'}</td>
        ${jenisCell(r, 'screener')}
        ${jenisCell(r, 'lapus')}
        ${jenisCell(r, 'pengeluaran')}
        <td><strong>${r.total}</strong></td>
      </tr>
    `).join('');
}

function onLabelingSortClick(col) {
  if (labelingSort.col === col) {
    labelingSort.dir = labelingSort.dir === 'asc' ? 'desc' : 'asc';
  } else {
    labelingSort.col = col;
    labelingSort.dir = (col === 'nama' || col === 'source') ? 'asc' : 'desc';
  }
  renderLabelingReportRows();
}

document.addEventListener('DOMContentLoaded', () => {
  const thead = document.querySelector('#admin-labeling-view thead');
  if (!thead) return;
  thead.addEventListener('click', (e) => {
    const th = e.target.closest('th[data-sort]');
    if (!th) return;
    onLabelingSortClick(th.dataset.sort);
  });
});

// Delegated so it survives every loadLabelingReport() re-render, and so intern
// names (may contain quotes/apostrophes) never need inline-onclick escaping.
document.addEventListener('DOMContentLoaded', () => {
  const tbody = document.getElementById('admin-labeling-tbody');
  if (!tbody) return;
  tbody.addEventListener('click', (e) => {
    const btn = e.target.closest('.admin-link-btn');
    if (!btn) return;
    openDetailForLabeler(btn.dataset.labelerId, btn.dataset.jenis);
  });
});

// --- Detail Baris tab: per-`news`-row labeling status, server-side filtered and
// paginated via the admin_labeling_detail RPC (see supabase/migrations/
// 20260913140000_labeling_admin_detail.sql) so this stays fast as `news` grows. ---

const detailState = {
  jenis: 'screener', status: 'semua', labelerId: null, page: 1, pageSize: 20, total: 0,
  sortCol: 'tanggal', sortDir: 'desc',
  label: '', source: '', dateFrom: null, dateTo: null, promptVersi: '',
  submittedFrom: null, submittedTo: null,
  batch: '', // '' | 'batch1' | 'batch2' — filters admin_labeling_detail()'s p_batch
  showAll: false
};
let labelerOptions = [];
let labelerOptionsLoaded = false;

// admin_labeling_detail() clamps p_page_size to 100 server-side, so "tampilkan
// semua" / Excel export (both want every filtered row, not just one page) have
// to page through it in 100-row batches and accumulate client-side rather than
// asking for one giant page. Past this many matching rows, "Tampilkan Semua"
// asks for confirmation first (it means dozens of extra round trips plus a
// very tall table) — Excel export doesn't prompt, since the whole point of
// exporting is usually to get everything into one file regardless of size.
const DETAIL_FETCH_PAGE_SIZE = 100;
const DETAIL_SHOW_ALL_CONFIRM_THRESHOLD = 2000;

// Loops admin_labeling_detail() with the *current* filters until every
// matching row has been fetched. Used by both "Tampilkan Semua" and the
// Excel export so they can never disagree about what "semua" means.
async function fetchAllDetailRows(onProgress) {
  let page = 1;
  let total = Infinity;
  const rows = [];
  while (rows.length < total) {
    const { data, error } = await window.db.rpc('admin_labeling_detail', {
      p_jenis: detailState.jenis,
      p_status: detailState.status,
      p_labeler_id: detailState.labelerId,
      p_page: page,
      p_page_size: DETAIL_FETCH_PAGE_SIZE,
      p_sort_col: detailState.sortCol,
      p_sort_dir: detailState.sortDir,
      p_label: detailState.label || null,
      p_source: detailState.source || null,
      p_date_from: detailState.dateFrom || null,
      p_date_to: detailState.dateTo || null,
      p_prompt_versi: detailState.promptVersi || null,
      p_submitted_from: detailState.submittedFrom || null,
      p_submitted_to: detailState.submittedTo || null,
      p_batch: detailState.batch || null
    });
    if (error) throw error;
    total = data.total || 0;
    rows.push(...(data.rows || []));
    if (!data.rows || !data.rows.length) break; // safety net against an infinite loop
    if (onProgress) onProgress(rows.length, total);
    page++;
  }
  return { rows, total };
}

// Label vocab is a closed, per-jenis set (matches labelingFormatExistingLabel()'s
// values in labeling-common.js) — no need for a distinct-values query.
const DETAIL_LABEL_OPTIONS = {
  screener: ['Lolos', 'Tidak Lolos'],
  lapus: ['Ya', 'Tidak'],
  pengeluaran: ['Ya', 'Tidak']
};

function renderDetailLabelOptions() {
  const select = document.getElementById('detail-label-filter');
  const options = DETAIL_LABEL_OPTIONS[detailState.jenis] || [];
  select.innerHTML = '<option value="">Semua</option>' +
    options.map(o => `<option value="${escapeHtml(o)}">${escapeHtml(o)}</option>`).join('');
  select.value = detailState.label || '';
}

// Populates the "Labeler" <select> once (profiles isn't admin-readable directly via
// RLS, see loadLabelingReport()'s comment, hence the admin_list_labelers RPC).
async function ensureLabelerOptionsLoaded() {
  if (labelerOptionsLoaded) return;
  try {
    const { data, error } = await window.db.rpc('admin_list_labelers');
    if (error) throw error;
    labelerOptions = data || [];
    const select = document.getElementById('detail-labeler-select');
    select.innerHTML = '<option value="">Semua Labeler</option>' +
      labelerOptions.map(l => `<option value="${escapeHtml(l.id)}">${escapeHtml(l.nama)}</option>`).join('');
    labelerOptionsLoaded = true;
  } catch (err) {
    console.error('Gagal memuat daftar intern:', err);
  }
}

// Lets a link (e.g. from the daily labeling-progress Discord report) land
// directly on a pre-filtered Detail Baris view — mirrors openDetailForLabeler()'s
// pattern but driven by the URL instead of a click. Only ever reached after
// requireAuth()'s admin check has already passed (see the inline bootstrap
// script in admin-users.html), so no separate auth check is needed here.
function applyDetailDeepLinkFromUrl() {
  const params = new URLSearchParams(window.location.search);
  if (params.get('tab') !== 'detail') return;

  const jenis = params.get('jenis');
  if (jenis && ['screener', 'lapus', 'pengeluaran'].includes(jenis)) {
    detailState.jenis = jenis;
  }
  const labelerId = params.get('labeler');
  if (labelerId) detailState.labelerId = labelerId;

  const submitted = params.get('submitted');
  if (submitted) {
    detailState.submittedFrom = submitted;
    detailState.submittedTo = submitted;
  } else {
    if (params.get('submitted_from')) detailState.submittedFrom = params.get('submitted_from');
    if (params.get('submitted_to')) detailState.submittedTo = params.get('submitted_to');
  }
  detailState.status = 'sudah';
  detailState.page = 1;

  switchAdminTab('detail');
}

function openDetailForLabeler(labelerId, jenis) {
  detailState.labelerId = labelerId;
  detailState.jenis = jenis;
  detailState.status = 'sudah';
  detailState.label = '';
  detailState.promptVersi = '';
  detailState.source = '';
  detailState.dateFrom = null;
  detailState.dateTo = null;
  detailState.submittedFrom = null;
  detailState.submittedTo = null;
  detailState.page = 1;
  switchAdminTab('detail');
}

// Prompt-version filter options: label_prompts' SELECT policy already allows
// any authenticated user to read every row (active or not), same as the
// "Kelola Prompt" tab's own read — but loaded independently here (not reused
// from promptHistoryByJenis) since Detail Baris can be opened before the
// Kelola Prompt tab has ever loaded.
let promptVersiOptionsByJenis = { screener: null, lapus: null, pengeluaran: null };

async function ensurePromptVersiOptionsLoaded(jenis) {
  if (!promptVersiOptionsByJenis[jenis]) {
    try {
      const { data, error } = await window.db
        .from('label_prompts')
        .select('versi, created_at')
        .eq('jenis', jenis)
        .order('created_at', { ascending: false });
      if (error) throw error;
      promptVersiOptionsByJenis[jenis] = data || [];
    } catch (err) {
      console.error('Gagal memuat daftar versi prompt:', err);
      promptVersiOptionsByJenis[jenis] = [];
    }
  }
  renderPromptVersiOptions();
}

function renderPromptVersiOptions() {
  const select = document.getElementById('detail-prompt-versi-filter');
  const options = promptVersiOptionsByJenis[detailState.jenis] || [];
  select.innerHTML = '<option value="">Semua</option>' +
    options.map(o => `<option value="${escapeHtml(o.versi)}">${escapeHtml(o.versi)}</option>`).join('');
  select.value = detailState.promptVersi || '';
}

function onDetailFilterChange() {
  const newJenis = document.getElementById('detail-jenis').value;
  if (newJenis !== detailState.jenis) {
    detailState.jenis = newJenis;
    detailState.label = ''; // label vocab differs per jenis, so a stale value can't carry over
    detailState.promptVersi = ''; // prompt versions differ per jenis too
    renderDetailLabelOptions();
    ensurePromptVersiOptionsLoaded(newJenis);
  }
  detailState.batch = document.getElementById('detail-batch').value;
  detailState.status = document.getElementById('detail-status').value;
  detailState.label = document.getElementById('detail-label-filter').value;
  detailState.promptVersi = document.getElementById('detail-prompt-versi-filter').value;
  detailState.source = document.getElementById('detail-source').value.trim();
  detailState.dateFrom = document.getElementById('detail-date-from').value || null;
  detailState.dateTo = document.getElementById('detail-date-to').value || null;
  detailState.submittedFrom = document.getElementById('detail-submitted-from').value || null;
  detailState.submittedTo = document.getElementById('detail-submitted-to').value || null;
  detailState.labelerId = document.getElementById('detail-labeler-select').value || null;
  detailState.page = 1;
  loadDetailRows();
}

let detailSourceDebounceTimer = null;
function onDetailSourceInput() {
  clearTimeout(detailSourceDebounceTimer);
  detailSourceDebounceTimer = setTimeout(onDetailFilterChange, 350);
}

function onDetailSortClick(col) {
  if (detailState.sortCol === col) {
    detailState.sortDir = detailState.sortDir === 'asc' ? 'desc' : 'asc';
  } else {
    detailState.sortCol = col;
    detailState.sortDir = (col === 'tanggal' || col === 'no') ? 'desc' : 'asc';
  }
  detailState.page = 1;
  loadDetailRows();
}

document.addEventListener('DOMContentLoaded', () => {
  const thead = document.querySelector('#admin-detail-view table thead');
  if (!thead) return;
  thead.addEventListener('click', (e) => {
    const th = e.target.closest('th[data-sort]');
    if (!th) return;
    onDetailSortClick(th.dataset.sort);
  });
});

function changeDetailPage(delta) {
  if (detailState.showAll) return;
  const maxPage = Math.max(1, Math.ceil(detailState.total / detailState.pageSize));
  const next = detailState.page + delta;
  if (next < 1 || next > maxPage) return;
  detailState.page = next;
  loadDetailRows();
}

function syncDetailFilterInputs() {
  document.getElementById('detail-jenis').value = detailState.jenis;
  document.getElementById('detail-batch').value = detailState.batch || '';
  document.getElementById('detail-status').value = detailState.status;
  renderDetailLabelOptions();
  renderPromptVersiOptions();
  document.getElementById('detail-source').value = detailState.source || '';
  document.getElementById('detail-date-from').value = detailState.dateFrom || '';
  document.getElementById('detail-date-to').value = detailState.dateTo || '';
  document.getElementById('detail-submitted-from').value = detailState.submittedFrom || '';
  document.getElementById('detail-submitted-to').value = detailState.submittedTo || '';
  document.getElementById('detail-labeler-select').value = detailState.labelerId || '';
  document.getElementById('detail-show-all-btn').textContent = detailState.showAll ? '📄 Kembali ke Halaman' : '📄 Tampilkan Semua';
}

async function loadDetailRows() {
  const tbody = document.getElementById('admin-detail-tbody');
  tbody.innerHTML = '<tr><td colspan="8">Memuat data...</td></tr>';

  try {
    if (detailState.showAll) {
      const { rows, total } = await fetchAllDetailRows((loaded, total) => {
        tbody.innerHTML = `<tr><td colspan="8">Memuat semua data... (${loaded.toLocaleString('id-ID')} / ${total.toLocaleString('id-ID')})</td></tr>`;
      });
      detailState.total = total;
      renderSortIndicator('#admin-detail-view', { col: detailState.sortCol, dir: detailState.sortDir });
      renderDetailRows(rows);
      renderDetailPagination();
      return;
    }

    const { data, error } = await window.db.rpc('admin_labeling_detail', {
      p_jenis: detailState.jenis,
      p_status: detailState.status,
      p_labeler_id: detailState.labelerId,
      p_page: detailState.page,
      p_page_size: detailState.pageSize,
      p_sort_col: detailState.sortCol,
      p_sort_dir: detailState.sortDir,
      p_label: detailState.label || null,
      p_source: detailState.source || null,
      p_date_from: detailState.dateFrom || null,
      p_date_to: detailState.dateTo || null,
      p_prompt_versi: detailState.promptVersi || null,
      p_submitted_from: detailState.submittedFrom || null,
      p_submitted_to: detailState.submittedTo || null,
      p_batch: detailState.batch || null
    });
    if (error) throw error;
    detailState.total = data.total || 0;
    renderSortIndicator('#admin-detail-view', { col: detailState.sortCol, dir: detailState.sortDir });
    renderDetailRows(data.rows || []);
    renderDetailPagination();
  } catch (err) {
    tbody.innerHTML = `<tr><td colspan="8">Gagal memuat data: ${escapeHtml(err.message)}</td></tr>`;
  }
}

function renderDetailRows(rows) {
  const tbody = document.getElementById('admin-detail-tbody');
  if (!rows.length) {
    tbody.innerHTML = '<tr><td colspan="8">Tidak ada baris yang cocok dengan filter ini.</td></tr>';
    return;
  }
  tbody.innerHTML = rows.map(r => {
    const statusBadge = r.is_flagged
      ? '<span class="badge" style="background:#fee2e2;color:#dc2626;">🚩 Ditandai</span>'
      : r.label_value == null
        ? '<span class="badge badge-gray">Belum dilabel</span>'
        : r.needs_relabel
          ? '<span class="badge" style="background:#fef3c7;color:#b45309;">Perlu direlabel</span>'
          : '<span class="badge badge-green">Sudah dilabel</span>';
    // Only meaningful for Screener: this is the same "already has lapus/pengeluaran
    // data from the pre-tool manual pass" group the Screener queue itself already
    // deprioritizes (see claim_next_news_for_labeling) — shown here so admins see
    // the same distinction, not just the labeler-facing queue order.
    const legacyBadge = (detailState.jenis === 'screener' && r.legacy_labeled)
      ? ' <span class="badge badge-gray" title="Sudah punya data lapus/pengeluaran dari proses manual dulu">🗂️ Data Lama</span>'
      : '';
    const labelingUrl = `${LABELING_PAGE_BY_JENIS[detailState.jenis]}?news_id=${r.id}`;
    const titleLink = `<a class="admin-link-btn admin-detail-title-link" href="${escapeHtml(labelingUrl)}" target="_blank" rel="noopener" title="${escapeHtml(r.title || '-')}">${escapeHtml(r.title || '-')}</a>`;
    const titleCell = r.is_flagged && r.flag_reason
      ? `${titleLink}<div class="admin-muted admin-detail-note" title="${escapeHtml(r.flag_reason)}">Alasan: ${escapeHtml(r.flag_reason)}</div>`
      : titleLink;
    // Click (not hover) to reveal "alasan" — a hover tooltip risks the same
    // clipping bug already documented for `.tooltip::after` inside a scrolling
    // ancestor (this table wrapper has overflow). Revealed as a separate
    // colspan row below (not inline under the label cell) so it can never
    // change this row's column widths under the fixed table layout.
    const alasanRowId = `detail-alasan-${detailState.jenis}-${r.id}`;
    const hasAlasan = !!r.alasan;
    const labelCell = hasAlasan
      ? `<span class="admin-link-btn" style="cursor:pointer" onclick="toggleDetailAlasan('${alasanRowId}')" title="Klik untuk lihat/sembunyikan alasan">${escapeHtml(r.label_value ?? '-')} 💬</span>`
      : escapeHtml(r.label_value ?? '-');
    const mainRow = `
      <tr>
        <td>${r.id}</td>
        <td>${escapeHtml(formatPublicationDate(r.publication_datetime))}</td>
        <td class="admin-detail-title">${titleCell}</td>
        <td>${escapeHtml(r.source || '-')}</td>
        <td>${labelCell}</td>
        <td>${escapeHtml(r.prompt_versi || '-')}</td>
        <td>${escapeHtml(r.labeler_nama || '-')}</td>
        <td>${statusBadge}${legacyBadge}</td>
      </tr>
    `;
    const expandRow = hasAlasan ? `
      <tr id="${alasanRowId}" class="admin-detail-expand-row" hidden>
        <td colspan="8">
          <div class="admin-detail-expand">
            <div class="admin-detail-expand-block">
              <strong>Alasan label</strong>
              <p>${escapeHtml(r.alasan)}</p>
            </div>
            <div class="admin-detail-expand-block">
              <strong>Ringkasan berita</strong>
              <p>${r.summary ? escapeHtml(r.summary) : '<span class="admin-muted">Belum ada ringkasan.</span>'}</p>
            </div>
            <div class="admin-detail-expand-actions">
              <a class="card-btn" href="${escapeHtml(labelingUrl)}" target="_blank" rel="noopener">🔍 Review Label</a>
            </div>
          </div>
        </td>
      </tr>
    ` : '';
    return mainRow + expandRow;
  }).join('');
}

function toggleDetailAlasan(id) {
  const el = document.getElementById(id);
  if (el) el.hidden = !el.hidden;
}

function renderDetailPagination() {
  const prevBtn = document.getElementById('detail-prev-btn');
  const nextBtn = document.getElementById('detail-next-btn');
  if (detailState.showAll) {
    document.getElementById('detail-page-info').textContent = `Menampilkan semua ${detailState.total.toLocaleString('id-ID')} baris`;
    prevBtn.disabled = true;
    nextBtn.disabled = true;
    return;
  }
  const maxPage = Math.max(1, Math.ceil(detailState.total / detailState.pageSize));
  document.getElementById('detail-page-info').textContent = `Halaman ${detailState.page} dari ${maxPage} (${detailState.total.toLocaleString('id-ID')} baris)`;
  prevBtn.disabled = detailState.page <= 1;
  nextBtn.disabled = detailState.page >= maxPage;
}

// Toggles between the normal server-paginated view and fetching every
// filtered row up front (see fetchAllDetailRows()). Past
// DETAIL_SHOW_ALL_CONFIRM_THRESHOLD rows this confirms first, since it means
// dozens of extra RPC round trips and a much taller table to render.
async function toggleDetailShowAll() {
  const btn = document.getElementById('detail-show-all-btn');
  if (detailState.showAll) {
    detailState.showAll = false;
    detailState.page = 1;
    btn.textContent = '📄 Tampilkan Semua';
    loadDetailRows();
    return;
  }
  if (detailState.total > DETAIL_SHOW_ALL_CONFIRM_THRESHOLD) {
    const ok = confirm(`Ini akan memuat semua ${detailState.total.toLocaleString('id-ID')} baris sekaligus dan mungkin lambat. Lanjutkan?`);
    if (!ok) return;
  }
  detailState.showAll = true;
  btn.textContent = '📄 Kembali ke Halaman';
  loadDetailRows();
}

// Excel export always fetches every filtered row itself (via
// fetchAllDetailRows(), same helper "Tampilkan Semua" uses) rather than
// reusing whatever's currently rendered — otherwise exporting while on page
// 3 of a paginated view would silently only export that one page. No
// row-count confirmation here (unlike "Tampilkan Semua") since exporting
// everything is the whole point of the button.
async function exportDetailToExcel() {
  const btn = document.getElementById('detail-export-btn');
  const originalText = btn.textContent;
  btn.disabled = true;
  try {
    const { rows, total } = await fetchAllDetailRows((loaded, total) => {
      btn.textContent = `⬇️ Memuat (${loaded.toLocaleString('id-ID')}/${total.toLocaleString('id-ID')})...`;
    });
    if (!total) {
      alert('Tidak ada data untuk diekspor.');
      return;
    }
    btn.textContent = '⬇️ Membuat file...';

    const exportData = rows.map((r, i) => ({
      'No': i + 1,
      'ID Berita': r.id,
      'Tanggal': r.publication_datetime ? formatPublicationDate(r.publication_datetime) : '-',
      'Judul': r.title || '-',
      'Sumber': r.source || '-',
      'Label': r.label_value ?? '-',
      'Alasan': r.alasan || '-',
      'Versi Prompt': r.prompt_versi || '-',
      'Dikerjakan Oleh': r.labeler_nama || '-',
      'Status': r.is_flagged ? 'Ditandai' : (r.label_value == null ? 'Belum dilabel' : (r.needs_relabel ? 'Perlu direlabel' : 'Sudah dilabel')),
      'Alasan Ditandai': r.is_flagged ? (r.flag_reason || '-') : '-',
      'Ringkasan Berita': r.summary || '-'
    }));

    const ws = XLSX.utils.json_to_sheet(exportData);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Detail Baris');
    ws['!cols'] = [
      { wch: 5 },   // No
      { wch: 10 },  // ID Berita
      { wch: 14 },  // Tanggal
      { wch: 50 },  // Judul
      { wch: 20 },  // Sumber
      { wch: 12 },  // Label
      { wch: 45 },  // Alasan
      { wch: 20 },  // Versi Prompt
      { wch: 20 },  // Dikerjakan Oleh
      { wch: 16 },  // Status
      { wch: 40 },  // Alasan Ditandai
      { wch: 60 },  // Ringkasan Berita
    ];

    const today = new Date().toISOString().slice(0, 10);
    XLSX.writeFile(wb, `babelens_detail_baris_${detailState.jenis}_${today}.xlsx`);
  } catch (err) {
    alert('Gagal membuat file Excel: ' + err.message);
    console.error(err);
  } finally {
    btn.disabled = false;
    btn.textContent = originalText;
  }
}

// --- Kelola Prompt tab: view/edit label_prompts. "Simpan Versi Baru" always
// creates a new row via admin_update_label_prompt() rather than editing the
// active row's isi_prompt in place — see that RPC's migration for why (breaks
// admin_labeling_detail()'s "perlu_relabel" audit trail otherwise). Reading is a
// plain client query since label_prompts' SELECT policy already allows any
// authenticated user to read every row, active or not. ---

const PROMPT_JENIS_LIST = ['screener', 'lapus', 'pengeluaran'];
let promptHistoryByJenis = { screener: [], lapus: [], pengeluaran: [] };

async function loadAllPrompts() {
  await Promise.all(PROMPT_JENIS_LIST.map(loadPromptHistory));
}

async function loadPromptHistory(jenis) {
  const metaEl = document.getElementById(`prompt-meta-${jenis}`);
  try {
    const { data, error } = await window.db
      .from('label_prompts')
      .select('id, versi, isi_prompt, is_active, created_at')
      .eq('jenis', jenis)
      .order('created_at', { ascending: false });
    if (error) throw error;
    promptHistoryByJenis[jenis] = data || [];
    renderPromptEditor(jenis);
  } catch (err) {
    metaEl.textContent = 'Gagal memuat: ' + err.message;
  }
}

function renderPromptEditor(jenis) {
  const rows = promptHistoryByJenis[jenis] || [];
  const metaEl = document.getElementById(`prompt-meta-${jenis}`);
  const select = document.getElementById(`prompt-history-${jenis}`);
  const textarea = document.getElementById(`prompt-textarea-${jenis}`);

  if (!rows.length) {
    metaEl.textContent = 'Belum ada prompt untuk jenis ini.';
    select.innerHTML = '';
    textarea.value = '';
    return;
  }

  const active = rows.find(r => r.is_active) || rows[0];
  metaEl.textContent = rows.find(r => r.is_active)
    ? `Versi aktif: ${active.versi} • Dibuat ${formatReportDate(active.created_at)}`
    : `Tidak ada versi aktif — menampilkan versi terbaru (${active.versi}).`;

  select.innerHTML = rows.map(r =>
    `<option value="${escapeHtml(r.id)}">${escapeHtml(r.versi)} (${escapeHtml(formatReportDate(r.created_at))})${r.is_active ? ' • Aktif' : ''}</option>`
  ).join('');
  select.value = active.id;
  textarea.value = active.isi_prompt;
}

function onPromptHistorySelect(jenis) {
  const select = document.getElementById(`prompt-history-${jenis}`);
  const textarea = document.getElementById(`prompt-textarea-${jenis}`);
  const row = (promptHistoryByJenis[jenis] || []).find(r => r.id === select.value);
  if (row) textarea.value = row.isi_prompt;
}

async function savePrompt(jenis) {
  const textarea = document.getElementById(`prompt-textarea-${jenis}`);
  const versiInput = document.getElementById(`prompt-versi-${jenis}`);
  const statusEl = document.getElementById(`prompt-status-${jenis}`);
  const isiPrompt = textarea.value;

  if (!isiPrompt.trim()) {
    statusEl.textContent = 'Isi prompt tidak boleh kosong.';
    statusEl.className = 'labeling-validation-msg error';
    return;
  }
  if (!confirm(`Simpan versi baru untuk prompt "${JENIS_LABELS[jenis]}"? Versi ini akan langsung aktif dipakai labeler; versi lama tetap tersimpan di riwayat.`)) {
    return;
  }

  statusEl.textContent = 'Menyimpan...';
  statusEl.className = 'labeling-validation-msg';
  try {
    const { data, error } = await window.db.rpc('admin_update_label_prompt', {
      p_jenis: jenis,
      p_isi_prompt: isiPrompt,
      p_versi: versiInput.value.trim() || null
    });
    if (error) throw error;
    versiInput.value = '';
    statusEl.textContent = `Tersimpan sebagai versi "${data.versi}".`;
    await loadPromptHistory(jenis);
  } catch (err) {
    statusEl.textContent = 'Gagal menyimpan: ' + err.message;
    statusEl.className = 'labeling-validation-msg error';
  }
}

// Delegated (like the labeling-report name links) so re-renders of the users
// table never need re-binding, and so it survives switching between the
// "Sudah Pernah Login" / "Seluruh Pegawai" tabs sharing the same tbody.
document.addEventListener('DOMContentLoaded', () => {
  const tbody = document.getElementById('admin-users-tbody');
  if (!tbody) return;
  tbody.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-edit-user-id]');
    if (!btn) return;
    openEditModal(btn.dataset.editUserId);
  });
});

function openEditModal(userId) {
  const user = adminUsersCache.find(u => u.id === userId);
  if (!user) return;
  document.getElementById('edit-user-id').value = userId;
  document.getElementById('edit-nip').value = user.nip_lama || '';
  document.getElementById('edit-nama').value = user.nama || '';
  document.getElementById('edit-is-labeler').checked = !!user.is_labeler;
  document.getElementById('edit-status').textContent = '';
  document.getElementById('admin-edit-modal-overlay').classList.add('open');
}

function closeEditModal(event, force) {
  if (force || !event || event.target.id === 'admin-edit-modal-overlay') {
    document.getElementById('admin-edit-modal-overlay').classList.remove('open');
  }
}

async function submitEditUser() {
  const userId = document.getElementById('edit-user-id').value;
  const nip = document.getElementById('edit-nip').value.trim();
  const nama = document.getElementById('edit-nama').value.trim();
  const isLabeler = document.getElementById('edit-is-labeler').checked;
  const statusEl = document.getElementById('edit-status');

  if (!/^\d{9}$/.test(nip)) {
    statusEl.textContent = 'NIP harus 9 digit angka.';
    return;
  }
  if (!nama) {
    statusEl.textContent = 'Nama wajib diisi.';
    return;
  }

  statusEl.textContent = 'Menyimpan...';
  try {
    await callAdminFn('update-profile', { user_id: userId, nip_lama: nip, nama, is_labeler: isLabeler });
    statusEl.textContent = 'Berhasil disimpan.';
    adminUsersCache = [];
    await loadAdminUsers();
    setTimeout(() => closeEditModal(null, true), 600);
  } catch (err) {
    statusEl.textContent = 'Gagal: ' + err.message;
  }
}

async function loadAdminUsers() {
  const tbody = document.getElementById('admin-users-tbody');
  try {
    const { users } = await callAdminFn('list');
    adminUsersCache = users || [];
    renderActiveTab();
  } catch (err) {
    tbody.innerHTML = `<tr><td colspan="6">Gagal memuat data: ${escapeHtml(err.message)}</td></tr>`;
  }
}

async function resetUserPassword(userId) {
  if (!confirm('Reset password pengguna ini ke password default? Pengguna akan diminta mengganti password saat login berikutnya.')) return;
  try {
    const result = await callAdminFn('reset-password', { user_id: userId });
    alert(`Password direset ke: ${result.default_password}`);
  } catch (err) {
    alert('Gagal reset password: ' + err.message);
  }
}

async function toggleUserBan(userId, ban) {
  const confirmMsg = ban ? 'Nonaktifkan akun ini?' : 'Aktifkan kembali akun ini?';
  if (!confirm(confirmMsg)) return;
  try {
    await callAdminFn('toggle-ban', { user_id: userId, ban });
    loadAdminUsers();
  } catch (err) {
    alert('Gagal memperbarui status akun: ' + err.message);
  }
}

function openAdminModal() {
  document.getElementById('admin-new-nip').value = '';
  document.getElementById('admin-new-nama').value = '';
  document.getElementById('admin-new-is-labeler').checked = false;
  document.getElementById('admin-status').textContent = '';
  document.getElementById('admin-modal-overlay').classList.add('open');
}

function closeAdminModal(event, force) {
  if (force || !event || event.target.id === 'admin-modal-overlay') {
    document.getElementById('admin-modal-overlay').classList.remove('open');
  }
}

async function submitNewUser() {
  const nip = document.getElementById('admin-new-nip').value.trim();
  const nama = document.getElementById('admin-new-nama').value.trim();
  const isLabeler = document.getElementById('admin-new-is-labeler').checked;
  const statusEl = document.getElementById('admin-status');

  if (!/^\d{9}$/.test(nip)) {
    statusEl.textContent = 'NIP harus 9 digit angka.';
    return;
  }
  if (!nama) {
    statusEl.textContent = 'Nama wajib diisi.';
    return;
  }

  statusEl.textContent = 'Menyimpan...';
  try {
    const result = await callAdminFn('create', { nip_lama: nip, nama, is_labeler: isLabeler });
    statusEl.textContent = `Berhasil dibuat. Password default: ${result.default_password}`;
    loadAdminUsers();
  } catch (err) {
    statusEl.textContent = 'Gagal: ' + err.message;
  }
}


// ============================================================
// Statistik Penggunaan (bahan laporan bulanan monitoring TI)
// Sumber: RPC admin_usage_stats() -- definisi lengkap di migrasi
// 20261217100000_admin_usage_stats.sql. Semua angka dihitung di database;
// di sini hanya filter, render, dan ekspor.
// ============================================================
const usageState = {
  data: null,
  inited: false,
  periodSort: { col: 'period', dir: 'asc' },
  userSort: { col: 'pemanfaatan', dir: 'desc' },
  reqSeq: 0
};

function usageYmd(d) {
  return d.toLocaleDateString('en-CA'); // YYYY-MM-DD lokal (admin berada di WIB)
}

function usageRangeFromPreset(preset) {
  const today = new Date();
  const y = today.getFullYear();
  const m = today.getMonth();
  if (preset === 'last_month') return { from: new Date(y, m - 1, 1), to: new Date(y, m, 0) };
  if (preset === 'this_month') return { from: new Date(y, m, 1), to: today };
  if (preset === '7d') return { from: new Date(y, m, today.getDate() - 6), to: today };
  if (preset === '30d') return { from: new Date(y, m, today.getDate() - 29), to: today };
  return null;
}

function initUsageTab() {
  if (!usageState.inited) {
    usageState.inited = true;
    document.querySelectorAll('#usage-period-table thead th[data-sort]').forEach(th => {
      th.addEventListener('click', () => onUsageSortClick('period', th.dataset.sort));
    });
    document.querySelectorAll('#usage-user-table thead th[data-sort]').forEach(th => {
      th.addEventListener('click', () => onUsageSortClick('user', th.dataset.sort));
    });
    window.addEventListener('resize', () => {
      const el = document.getElementById('usage-trend-chart');
      const inst = el && window.echarts ? echarts.getInstanceByDom(el) : null;
      if (inst) inst.resize();
    });
    onUsageRangeChange();
  } else {
    loadUsageStats();
  }
}

function onUsageRangeChange() {
  const preset = document.getElementById('usage-range').value;
  const fromEl = document.getElementById('usage-from');
  const toEl = document.getElementById('usage-to');
  const r = usageRangeFromPreset(preset);
  if (r) {
    fromEl.value = usageYmd(r.from);
    toEl.value = usageYmd(r.to);
  }
  fromEl.disabled = toEl.disabled = preset !== 'custom';
  loadUsageStats();
}

function onUsageCustomDate() {
  document.getElementById('usage-range').value = 'custom';
  document.getElementById('usage-from').disabled = false;
  document.getElementById('usage-to').disabled = false;
  loadUsageStats();
}

function usageParams() {
  return {
    p_from: document.getElementById('usage-from').value,
    p_to: document.getElementById('usage-to').value,
    p_group: document.getElementById('usage-group').value,
    p_mode: document.getElementById('usage-mode').value,
    p_fitur: document.getElementById('usage-fitur').value,
    p_role: document.getElementById('usage-role').value
  };
}

function fmtNum(n) {
  return Number(n || 0).toLocaleString('id-ID');
}

async function loadUsageStats() {
  const params = usageParams();
  const status = document.getElementById('usage-status');
  if (!params.p_from || !params.p_to || params.p_to < params.p_from) {
    status.textContent = 'Rentang tanggal tidak valid.';
    return;
  }
  const seq = ++usageState.reqSeq;
  status.textContent = 'Memuat data...';
  try {
    const { data, error } = await window.db.rpc('admin_usage_stats', params);
    if (error) throw error;
    if (seq !== usageState.reqSeq) return; // respons usang (filter diganti saat memuat)
    usageState.data = data;
    usageState.params = params;
    const notFinal = params.p_to >= usageYmd(new Date());
    status.textContent = notFinal
      ? 'Periode ini belum berakhir, angka belum final.'
      : '';
    renderUsage();
  } catch (err) {
    if (seq !== usageState.reqSeq) return;
    status.textContent = 'Gagal memuat data: ' + (err.message || err);
  }
}

function usagePeriodLabel(period, group) {
  if (group === 'total') return 'Seluruh rentang';
  if (group === 'month') {
    return new Date(period + '-01T12:00:00').toLocaleDateString('id-ID', { month: 'long', year: 'numeric' });
  }
  if (group === 'week') {
    const start = new Date(period + 'T12:00:00');
    const end = new Date(start); end.setDate(end.getDate() + 6);
    return `${formatReportDate(start.toISOString())} – ${formatReportDate(end.toISOString())}`;
  }
  return formatReportDate(period + 'T12:00:00');
}

function renderUsage() {
  const d = usageState.data;
  if (!d) return;
  document.getElementById('usage-pengguna').textContent = fmtNum(d.summary.pengguna);
  document.getElementById('usage-pemanfaatan').textContent = fmtNum(d.summary.pemanfaatan);
  document.getElementById('usage-pencarian').textContent = fmtNum(d.summary.pencarian);
  document.getElementById('usage-unduh').textContent = fmtNum(d.summary.unduh);
  document.getElementById('usage-artikel').textContent = fmtNum(d.summary.artikel);
  renderUsageTrend();
  renderUsagePeriods();
  renderUsageUsers();
}

function renderUsageTrend() {
  const el = document.getElementById('usage-trend-chart');
  const trend = (usageState.data && usageState.data.trend) || [];
  const year = trend.length ? trend[0].bulan.slice(0, 4) : '';
  document.getElementById('usage-trend-year').textContent = year;
  if (!window.echarts) { el.textContent = 'Grafik tidak dapat dimuat.'; return; }
  const chart = echarts.getInstanceByDom(el) || echarts.init(el);
  const bulan = trend.map(t => new Date(t.bulan + '-01T12:00:00').toLocaleDateString('id-ID', { month: 'short' }));
  chart.setOption({
    tooltip: { trigger: 'axis' },
    legend: { data: ['Pemanfaatan', 'Pengguna'] },
    grid: { left: 48, right: 48, top: 40, bottom: 28 },
    xAxis: { type: 'category', data: bulan },
    yAxis: [
      { type: 'value', name: 'Pemanfaatan', minInterval: 1 },
      { type: 'value', name: 'Pengguna', minInterval: 1, splitLine: { show: false } }
    ],
    series: [
      { name: 'Pemanfaatan', type: 'bar', data: trend.map(t => t.pemanfaatan), itemStyle: { color: '#2563eb' } },
      { name: 'Pengguna', type: 'line', yAxisIndex: 1, data: trend.map(t => t.pengguna), itemStyle: { color: '#f59e0b' } }
    ]
  }, true);
  chart.resize();
}

function usageSortRows(rows, sort) {
  const dir = sort.dir === 'asc' ? 1 : -1;
  return [...rows].sort((a, b) => {
    const x = a[sort.col], y = b[sort.col];
    if (typeof x === 'number' && typeof y === 'number') return (x - y) * dir;
    return String(x ?? '').localeCompare(String(y ?? ''), 'id', { sensitivity: 'base', numeric: true }) * dir;
  });
}

function onUsageSortClick(which, col) {
  const sort = which === 'period' ? usageState.periodSort : usageState.userSort;
  if (sort.col === col) sort.dir = sort.dir === 'asc' ? 'desc' : 'asc';
  else { sort.col = col; sort.dir = col === 'nama' || col === 'period' || col === 'nip' ? 'asc' : 'desc'; }
  if (which === 'period') renderUsagePeriods(); else renderUsageUsers();
}

function renderUsagePeriods() {
  const tbody = document.getElementById('usage-period-tbody');
  const rows = usageSortRows((usageState.data && usageState.data.periods) || [], usageState.periodSort);
  const group = usageState.params ? usageState.params.p_group : 'day';
  tbody.innerHTML = rows.length
    ? rows.map(r => `<tr>
        <td>${escapeHtml(usagePeriodLabel(r.period, group))}</td>
        <td>${fmtNum(r.pengguna)}</td><td><strong>${fmtNum(r.pemanfaatan)}</strong></td>
        <td>${fmtNum(r.pencarian)}</td><td>${fmtNum(r.unduh)}</td><td>${fmtNum(r.artikel)}</td>
      </tr>`).join('')
    : '<tr><td colspan="6">Tidak ada data pada rentang ini.</td></tr>';
  renderSortIndicator('#usage-period-table', usageState.periodSort);
}

function renderUsageUsers() {
  const tbody = document.getElementById('usage-user-tbody');
  const q = (document.getElementById('usage-user-search').value || '').trim().toLowerCase();
  let rows = ((usageState.data && usageState.data.users) || []).map(u => ({ ...u, nama: u.nama || '(tanpa nama)', nip: u.nip || '' }));
  if (q) rows = rows.filter(u => u.nama.toLowerCase().includes(q) || String(u.nip).toLowerCase().includes(q));
  rows = usageSortRows(rows, usageState.userSort);
  tbody.innerHTML = rows.length
    ? rows.map(u => `<tr>
        <td>${escapeHtml(u.nama)}${u.is_admin ? ' <span class="badge badge-gray">Admin</span>' : ''}</td>
        <td>${escapeHtml(String(u.nip || '-'))}</td>
        <td>${fmtNum(u.pencarian)}</td><td>${fmtNum(u.unduh)}</td><td>${fmtNum(u.artikel)}</td>
        <td><strong>${fmtNum(u.pemanfaatan)}</strong></td>
        <td>${u.last_at ? formatReportDate(u.last_at) : '-'}</td>
      </tr>`).join('')
    : '<tr><td colspan="7">Tidak ada pengguna yang cocok.</td></tr>';
  renderSortIndicator('#usage-user-table', usageState.userSort);
}

function exportUsageToExcel() {
  const d = usageState.data;
  const p = usageState.params;
  if (!d || !p) { alert('Belum ada data untuk diekspor.'); return; }
  const modeLabel = { all: 'Semua pencarian (resmi)', '5m': 'Jeda > 5 menit', '30m': 'Jeda > 30 menit' }[p.p_mode];
  const fiturLabel = { all: 'Semua fitur', search: 'Pencarian', export: 'Unduh Excel', artikel: 'Buka artikel' }[p.p_fitur];
  const roleLabel = { all: 'Semua (admin ikut)', nonadmin: 'Non-admin', admin: 'Admin' }[p.p_role];

  const ringkasan = [
    { Keterangan: 'Rentang', Nilai: `${p.p_from} s.d. ${p.p_to}` },
    { Keterangan: 'Cara hitung pencarian', Nilai: modeLabel },
    { Keterangan: 'Fitur', Nilai: fiturLabel },
    { Keterangan: 'Peran', Nilai: roleLabel },
    { Keterangan: 'Jumlah Pengguna', Nilai: d.summary.pengguna },
    { Keterangan: 'Jumlah Pemanfaatan', Nilai: d.summary.pemanfaatan },
    { Keterangan: 'Pencarian', Nilai: d.summary.pencarian },
    { Keterangan: 'Unduh Excel', Nilai: d.summary.unduh },
    { Keterangan: 'Buka Artikel', Nilai: d.summary.artikel },
    { Keterangan: 'Definisi', Nilai: 'Pengguna = akun login unik dengan aktivitas. Pemanfaatan = pencarian + unduh Excel + buka artikel. Tidak termasuk login dan kunjungan Beranda. Waktu WIB.' }
  ];
  const periode = (d.periods || []).map(r => ({
    'Periode': usagePeriodLabel(r.period, p.p_group),
    'Pengguna': r.pengguna, 'Pemanfaatan': r.pemanfaatan,
    'Pencarian': r.pencarian, 'Unduh Excel': r.unduh, 'Buka Artikel': r.artikel
  }));
  const pengguna = (d.users || []).map(u => ({
    'Nama': u.nama || '-', 'NIP': u.nip || '-', 'Admin': u.is_admin ? 'Ya' : 'Tidak',
    'Pencarian': u.pencarian, 'Unduh Excel': u.unduh, 'Buka Artikel': u.artikel,
    'Total': u.pemanfaatan, 'Aktivitas Terakhir': u.last_at ? formatReportDate(u.last_at) : '-'
  }));
  const tren = (d.trend || []).map(t => ({ 'Bulan': t.bulan, 'Pengguna': t.pengguna, 'Pemanfaatan': t.pemanfaatan }));

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(ringkasan), 'Ringkasan');
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(periode), 'Per Periode');
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(pengguna), 'Per Pengguna');
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(tren), 'Tren Bulanan');
  XLSX.writeFile(wb, `Statistik-Penggunaan-Babelens_${p.p_from}_${p.p_to}.xlsx`);
}
