/**
 * ============================================================================
 * MENU 3: GALERI FOTO PRESENSI (js/galeri.js)
 * ============================================================================
 * Fitur:
 * - Grid rapi rasio aspek tepat 3:4 portrait (aspect-[3/4] object-cover)
 * - Kartu foto: Foto live, Nama Guru, NIP, Kategori/Sub-kategori, Tanggal & Jam
 * - Lightbox layar penuh dengan navigasi keyboard (Esc, Panah Kiri/Kanan) & unduh
 * - Urutan default: terbaru di paling atas
 * - Pencarian (nama/NIP/keterangan), filter kategori, filter rentang tanggal, sortir
 * - Paginasi ketat: maksimal tepat 30 foto per halaman
 */

(function (global) {
  'use strict';

  const ITEMS_PER_PAGE = 30;

  const state = {
    containerId: 'menu-galeri',
    search: '',
    kategori: 'Semua',
    tanggalMulai: '',
    tanggalSelesai: '',
    sortBy: 'terbaru', // terbaru | terlama | nama_asc | nama_desc
    currentPage: 1,
    filteredData: [],
    lightboxIndex: -1,
    boundKeyHandler: null
  };

  /* ==========================================================================
   * 1. DATA ADAPTER & NORMALISASI
   * ========================================================================== */

  function safeParseJSON(key, fallback = []) {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch {
      return fallback;
    }
  }

  function getRawPresensi() {
    if (global.AppDB && typeof global.AppDB.getPresensi === 'function') {
      return global.AppDB.getPresensi() || [];
    }
    if (global.AppState && Array.isArray(global.AppState.presensi)) {
      return global.AppState.presensi;
    }
    const keys = ['presensi_data', 'data_presensi', 'absensi_guru', 'presensi'];
    for (const key of keys) {
      const data = safeParseJSON(key, null);
      if (Array.isArray(data)) return data;
    }
    return [];
  }

  function getGuruMap() {
    let list = [];
    if (global.AppDB && typeof global.AppDB.getGuru === 'function') {
      list = global.AppDB.getGuru() || [];
    } else if (global.AppState && Array.isArray(global.AppState.guru)) {
      list = global.AppState.guru;
    } else {
      const keys = ['guru_data', 'data_guru', 'daftar_guru', 'guru'];
      for (const key of keys) {
        const data = safeParseJSON(key, null);
        if (Array.isArray(data)) {
          list = data;
          break;
        }
      }
    }

    const map = new Map();
    list.forEach((g) => {
      if (g.id !== undefined) map.set(String(g.id), g);
      if (g.nip) map.set(String(g.nip).trim(), g);
      if (g.nama) map.set(String(g.nama).trim().toLowerCase(), g);
    });
    return map;
  }

  function normalizeKategori(rawKat, rawSub) {
    const val = String(rawKat || '').trim().toLowerCase();
    const sub = String(rawSub || '').trim();

    if (val.includes('hadir') || val === 'datang' || val === 'pulang') {
      let resolvedSub = sub;
      if (!resolvedSub) {
        if (val.includes('datang')) resolvedSub = 'Datang';
        else if (val.includes('pulang')) resolvedSub = 'Pulang';
      }
      return { kategori: 'Hadir', subKategori: resolvedSub };
    }
    if (val.includes('sakit')) return { kategori: 'Sakit', subKategori: sub };
    if (val.includes('izin')) return { kategori: 'Izin', subKategori: sub };
    if (val.includes('dinas') || val === 'dl') return { kategori: 'Dinas Luar', subKategori: sub };
    return { kategori: rawKat || 'Lainnya', subKategori: sub };
  }

  function extractDateAndTime(item) {
    let tanggal = item.tanggal || item.date || '';
    let jam = item.jam || item.waktu || item.time || '';
    let timestamp = 0;

    if (item.timestamp) {
      const parsed = new Date(item.timestamp);
      if (!Number.isNaN(parsed.getTime())) {
        timestamp = parsed.getTime();
        if (!tanggal) tanggal = toISODate(parsed);
        if (!jam) jam = toTimeHHMM(parsed);
      }
    }

    if (!timestamp && tanggal) {
      const cleanDate = String(tanggal).slice(0, 10);
      const cleanTime = jam ? String(jam).replace('.', ':').slice(0, 8) : '00:00:00';
      const normalizedTime = cleanTime.length === 5 ? `${cleanTime}:00` : cleanTime;
      const parsed = new Date(`${cleanDate}T${normalizedTime}`);
      timestamp = Number.isNaN(parsed.getTime()) ? Date.parse(cleanDate) || 0 : parsed.getTime();
      tanggal = cleanDate;
    }

    return {
      tanggal: tanggal || '-',
      jam: jam ? String(jam).slice(0, 5) : '--:--',
      timestamp
    };
  }

  function getNormalizedPhotoRecords() {
    const rawList = getRawPresensi();
    const guruMap = getGuruMap();

    return rawList
      .map((item, idx) => {
        const foto = item.foto || item.photo || item.foto_url || item.image || item.bukti_foto || '';
        const refGuru =
          guruMap.get(String(item.guru_id ?? item.guruId ?? '')) ||
          guruMap.get(String(item.nip ?? '').trim()) ||
          guruMap.get(String(item.nama ?? item.nama_guru ?? item.namaGuru ?? '').trim().toLowerCase());

        const nama =
          item.nama_guru ||
          item.namaGuru ||
          item.nama ||
          (refGuru ? refGuru.nama || refGuru.nama_guru : 'Tanpa Nama');
        const nip =
          item.nip ||
          item.nip_guru ||
          (refGuru ? refGuru.nip : '-');

        const { kategori, subKategori } = normalizeKategori(
          item.kategori || item.status,
          item.sub_kategori || item.subKategori || item.jenis || item.tipe
        );

        const { tanggal, jam, timestamp } = extractDateAndTime(item);

        return {
          id: item.id || `foto-${idx}-${timestamp}`,
          foto,
          nama: String(nama).trim(),
          nip: String(nip || '-').trim(),
          kategori,
          subKategori,
          keterangan: String(item.keterangan || item.catatan || '').trim(),
          tanggal,
          jam,
          timestamp
        };
      })
      .filter((record) => Boolean(record.foto && record.foto.trim().length > 0));
  }

  /* ==========================================================================
   * 2. UTILITAS FORMAT & HELPER
   * ========================================================================== */

  function toISODate(dateObj) {
    const y = dateObj.getFullYear();
    const m = String(dateObj.getMonth() + 1).padStart(2, '0');
    const d = String(dateObj.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }

  function toTimeHHMM(dateObj) {
    const h = String(dateObj.getHours()).padStart(2, '0');
    const m = String(dateObj.getMinutes()).padStart(2, '0');
    return `${h}:${m}`;
  }

  function formatTanggalIndo(isoDate) {
    if (!isoDate || isoDate === '-') return '-';
    const [y, m, d] = isoDate.split('-').map(Number);
    if (!y || !m || !d) return isoDate;
    const bulan = [
      'Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun',
      'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'
    ];
    return `${String(d).padStart(2, '0')} ${bulan[m - 1]} ${y}`;
  }

  function escapeHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function getBadgeClasses(kategori, subKategori) {
    if (kategori === 'Hadir') {
      if (String(subKategori).toLowerCase().includes('pulang')) {
        return 'bg-teal-600/95 text-white';
      }
      return 'bg-emerald-600/95 text-white';
    }
    if (kategori === 'Sakit') return 'bg-rose-600/95 text-white';
    if (kategori === 'Izin') return 'bg-amber-500/95 text-white';
    if (kategori === 'Dinas Luar') return 'bg-indigo-600/95 text-white';
    return 'bg-slate-600/95 text-white';
  }

  /* ==========================================================================
   * 3. FILTER, SORTIR & PAGINASI
   * ========================================================================== */

  function applyFilterAndSort() {
    const all = getNormalizedPhotoRecords();
    const keyword = state.search.trim().toLowerCase();

    const filtered = all.filter((item) => {
      if (state.kategori !== 'Semua' && item.kategori !== state.kategori) {
        return false;
      }
      if (state.tanggalMulai && item.tanggal < state.tanggalMulai) {
        return false;
      }
      if (state.tanggalSelesai && item.tanggal > state.tanggalSelesai) {
        return false;
      }
      if (keyword) {
        const haystack = [
          item.nama,
          item.nip,
          item.kategori,
          item.subKategori,
          item.keterangan
        ]
          .join(' ')
          .toLowerCase();
        if (!haystack.includes(keyword)) return false;
      }
      return true;
    });

    filtered.sort((a, b) => {
      switch (state.sortBy) {
        case 'terlama':
          return a.timestamp - b.timestamp;
        case 'nama_asc':
          return a.nama.localeCompare(b.nama, 'id') || b.timestamp - a.timestamp;
        case 'nama_desc':
          return b.nama.localeCompare(a.nama, 'id') || b.timestamp - a.timestamp;
        case 'terbaru':
        default:
          return b.timestamp - a.timestamp;
      }
    });

    state.filteredData = filtered;

    const totalPages = Math.max(1, Math.ceil(filtered.length / ITEMS_PER_PAGE));
    if (state.currentPage > totalPages) {
      state.currentPage = totalPages;
    }
    if (state.currentPage < 1) {
      state.currentPage = 1;
    }
  }

  function buildPageNumbers(current, total) {
    if (total <= 7) {
      return Array.from({ length: total }, (_, i) => i + 1);
    }
    const pages = [1];
    if (current > 3) pages.push('...');
    const start = Math.max(2, current - 1);
    const end = Math.min(total - 1, current + 1);
    for (let i = start; i <= end; i++) pages.push(i);
    if (current < total - 2) pages.push('...');
    pages.push(total);
    return pages;
  }

  /* ==========================================================================
   * 4. RENDER ANTARMUKA GALERI
   * ========================================================================== */

  function renderShell(container) {
    container.innerHTML = `
      <div class="space-y-5">
        <!-- Header & Statistik Singkat -->
        <div class="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <h2 class="text-xl sm:text-2xl font-bold text-slate-800">Galeri Foto Presensi</h2>
            <p class="text-sm text-slate-500">Arsip foto live presensi guru (rasio 3:4 portrait, maks. 30 foto/halaman)</p>
          </div>
          <div id="galeri-summary-badge" class="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-blue-50 border border-blue-100 text-blue-700 text-sm font-semibold self-start sm:self-auto">
            <span>0 Foto</span>
          </div>
        </div>

        <!-- Bar Pencarian & Filter -->
        <div class="bg-white rounded-2xl border border-slate-200 shadow-sm p-4 space-y-3">
          <div class="grid grid-cols-1 md:grid-cols-12 gap-3">
            <!-- Pencarian -->
            <div class="md:col-span-4 relative">
              <label for="galeri-search" class="block text-xs font-semibold text-slate-500 mb-1">Cari Guru / Keterangan</label>
              <input
                id="galeri-search"
                type="text"
                value="${escapeHtml(state.search)}"
                placeholder="Nama guru, NIP, atau keterangan..."
                class="w-full px-3.5 py-2 text-sm rounded-xl border border-slate-300 focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none"
              />
            </div>

            <!-- Kategori -->
            <div class="md:col-span-2">
              <label for="galeri-kategori" class="block text-xs font-semibold text-slate-500 mb-1">Kategori</label>
              <select
                id="galeri-kategori"
                class="w-full px-3 py-2 text-sm rounded-xl border border-slate-300 bg-white focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none"
              >
                <option value="Semua">Semua Kategori</option>
                <option value="Hadir">Hadir</option>
                <option value="Sakit">Sakit</option>
                <option value="Izin">Izin</option>
                <option value="Dinas Luar">Dinas Luar</option>
              </select>
            </div>

            <!-- Tanggal Mulai -->
            <div class="md:col-span-2">
              <label for="galeri-tgl-mulai" class="block text-xs font-semibold text-slate-500 mb-1">Dari Tanggal</label>
              <input
                id="galeri-tgl-mulai"
                type="date"
                value="${escapeHtml(state.tanggalMulai)}"
                class="w-full px-3 py-2 text-sm rounded-xl border border-slate-300 focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none"
              />
            </div>

            <!-- Tanggal Selesai -->
            <div class="md:col-span-2">
              <label for="galeri-tgl-selesai" class="block text-xs font-semibold text-slate-500 mb-1">Sampai Tanggal</label>
              <input
                id="galeri-tgl-selesai"
                type="date"
                value="${escapeHtml(state.tanggalSelesai)}"
                class="w-full px-3 py-2 text-sm rounded-xl border border-slate-300 focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none"
              />
            </div>

            <!-- Sortir -->
            <div class="md:col-span-2">
              <label for="galeri-sort" class="block text-xs font-semibold text-slate-500 mb-1">Urutkan</label>
              <select
                id="galeri-sort"
                class="w-full px-3 py-2 text-sm rounded-xl border border-slate-300 bg-white focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none"
              >
                <option value="terbaru">Terbaru di Atas</option>
                <option value="terlama">Terlama di Atas</option>
                <option value="nama_asc">Nama Guru (A-Z)</option>
                <option value="nama_desc">Nama Guru (Z-A)</option>
              </select>
            </div>
          </div>

          <!-- Quick Filter Chips & Reset -->
          <div class="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-slate-100">
            <div id="galeri-chips" class="flex flex-wrap gap-1.5">
              ${['Semua', 'Hadir', 'Sakit', 'Izin', 'Dinas Luar']
                .map(
                  (kat) => `
                  <button
                    type="button"
                    data-chip-kat="${kat}"
                    class="px-3 py-1 rounded-full text-xs font-semibold transition border ${
                      state.kategori === kat
                        ? 'bg-blue-600 text-white border-blue-600'
                        : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                    }"
                  >${kat}</button>`
                )
                .join('')}
            </div>

            <button
              id="galeri-reset-btn"
              type="button"
              class="text-xs font-semibold text-slate-500 hover:text-rose-600 px-2.5 py-1 rounded-lg hover:bg-rose-50 transition"
            >
              Reset Filter
            </button>
          </div>
        </div>

        <!-- Grid Foto -->
        <div id="galeri-grid-wrapper"></div>

        <!-- Paginasi -->
        <div id="galeri-pagination" class="flex flex-col sm:flex-row items-center justify-between gap-3 pt-2"></div>
      </div>
    `;

    // Set nilai dropdown sesuai state
    const katEl = container.querySelector('#galeri-kategori');
    const sortEl = container.querySelector('#galeri-sort');
    if (katEl) katEl.value = state.kategori;
    if (sortEl) sortEl.value = state.sortBy;

    bindFilterEvents(container);
    ensureLightboxModal();
  }

  function renderGridAndPagination() {
    applyFilterAndSort();

    const totalItems = state.filteredData.length;
    const totalPages = Math.max(1, Math.ceil(totalItems / ITEMS_PER_PAGE));
    const startIdx = (state.currentPage - 1) * ITEMS_PER_PAGE;
    const endIdx = Math.min(startIdx + ITEMS_PER_PAGE, totalItems);
    const pageItems = state.filteredData.slice(startIdx, endIdx);

    // Update badge ringkasan
    const summaryEl = document.getElementById('galeri-summary-badge');
    if (summaryEl) {
      summaryEl.textContent = `${totalItems} Foto • Hal. ${state.currentPage}/${totalPages}`;
    }

    // Update active state chips
    document.querySelectorAll('[data-chip-kat]').forEach((btn) => {
      const isActive = btn.getAttribute('data-chip-kat') === state.kategori;
      btn.className = `px-3 py-1 rounded-full text-xs font-semibold transition border ${
        isActive
          ? 'bg-blue-600 text-white border-blue-600'
          : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
      }`;
    });

    const gridWrapper = document.getElementById('galeri-grid-wrapper');
    const paginationEl = document.getElementById('galeri-pagination');
    if (!gridWrapper || !paginationEl) return;

    if (totalItems === 0) {
      gridWrapper.innerHTML = `
        <div class="bg-white rounded-2xl border border-dashed border-slate-300 p-12 text-center">
          <div class="mx-auto w-14 h-14 rounded-full bg-slate-100 flex items-center justify-center text-slate-400 mb-3">
            <svg class="w-7 h-7" fill="none" stroke="currentColor" stroke-width="1.8" viewBox="0 0 24 24">
              <path stroke-linecap="round" stroke-linejoin="round" d="M3 7a2 2 0 012-2h2l1.5-2h7L17 5h2a2 2 0 012 2v11a2 2 0 01-2 2H5a2 2 0 01-2-2V7z"/>
              <circle cx="12" cy="12" r="3.5"/>
            </svg>
          </div>
          <h3 class="text-base font-bold text-slate-700">Belum Ada Foto Presensi</h3>
          <p class="text-sm text-slate-500 mt-1">Tidak ditemukan foto presensi yang sesuai dengan filter atau pencarian saat ini.</p>
        </div>
      `;
      paginationEl.innerHTML = '';
      return;
    }

    // Grid rapi dengan rasio tepat 3:4 portrait (aspect-[3/4] object-cover)
    gridWrapper.innerHTML = `
      <div class="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-3.5 sm:gap-4">
        ${pageItems
          .map((item, localIdx) => {
            const globalIdx = startIdx + localIdx;
            const labelKategori = item.subKategori
              ? `${item.kategori} • ${item.subKategori}`
              : item.kategori;
            const badgeClass = getBadgeClasses(item.kategori, item.subKategori);

            return `
              <article
                class="group bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-sm hover:shadow-md hover:border-blue-300 transition flex flex-col"
              >
                <!-- Kontainer Rasio 3:4 Portrait Persis Kamera Presensi -->
                <button
                  type="button"
                  data-lightbox-index="${globalIdx}"
                  class="relative w-full aspect-[3/4] bg-slate-100 overflow-hidden text-left focus:outline-none focus:ring-2 focus:ring-blue-500"
                  title="Klik untuk pratinjau layar penuh"
                >
                  <img
                    src="${escapeHtml(item.foto)}"
                    alt="Foto presensi ${escapeHtml(item.nama)}"
                    loading="lazy"
                    class="w-full h-full aspect-[3/4] object-cover group-hover:scale-105 transition-transform duration-300"
                  />

                  <!-- Badge Kategori/Sub-kategori -->
                  <span class="absolute top-2 left-2 max-w-[90%] truncate px-2 py-0.5 rounded-full text-[11px] font-semibold shadow-sm ${badgeClass}">
                    ${escapeHtml(labelKategori)}
                  </span>

                  <!-- Indikator Pratinjau saat Hover -->
                  <div class="absolute inset-0 bg-slate-900/0 group-hover:bg-slate-900/20 transition flex items-center justify-center">
                    <span class="opacity-0 group-hover:opacity-100 transition bg-slate-900/75 text-white text-xs font-medium px-2.5 py-1 rounded-full">
                      Perbesar
                    </span>
                  </div>
                </button>

                <!-- Info Kartu -->
                <div class="p-2.5 sm:p-3 flex-1 flex flex-col justify-between gap-1.5">
                  <div>
                    <h3 class="text-xs sm:text-sm font-bold text-slate-800 leading-snug line-clamp-2" title="${escapeHtml(item.nama)}">
                      ${escapeHtml(item.nama)}
                    </h3>
                    <p class="text-[11px] text-slate-500 font-mono truncate mt-0.5" title="NIP: ${escapeHtml(item.nip)}">
                      NIP. ${escapeHtml(item.nip)}
                    </p>
                  </div>

                  <div class="pt-1.5 border-t border-slate-100 flex items-center justify-between text-[11px] text-slate-500">
                    <span>${escapeHtml(formatTanggalIndo(item.tanggal))}</span>
                    <span class="font-semibold text-slate-700">${escapeHtml(item.jam)} WIB</span>
                  </div>
                </div>
              </article>
            `;
          })
          .join('')}
      </div>
    `;

    // Bind klik kartu ke Lightbox
    gridWrapper.querySelectorAll('[data-lightbox-index]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.getAttribute('data-lightbox-index'));
        openLightbox(idx);
      });
    });

    // Render Paginasi Ketat (Maks 30 Foto/Halaman)
    const pages = buildPageNumbers(state.currentPage, totalPages);
    paginationEl.innerHTML = `
      <p class="text-xs sm:text-sm text-slate-600">
        Menampilkan <span class="font-bold text-slate-800">${startIdx + 1}–${endIdx}</span> dari
        <span class="font-bold text-slate-800">${totalItems}</span> foto
        (maks. ${ITEMS_PER_PAGE}/halaman)
      </p>

      <nav class="flex flex-wrap items-center justify-center gap-1.5" aria-label="Navigasi halaman galeri">
        <button
          type="button"
          data-page="${state.currentPage - 1}"
          ${state.currentPage <= 1 ? 'disabled' : ''}
          class="px-3 py-1.5 rounded-xl text-xs sm:text-sm font-semibold border transition ${
            state.currentPage <= 1
              ? 'border-slate-200 text-slate-300 bg-slate-50 cursor-not-allowed'
              : 'border-slate-300 text-slate-700 bg-white hover:bg-slate-100'
          }"
        >
          &larr; Sebelumnya
        </button>

        ${pages
          .map((p) => {
            if (p === '...') {
              return `<span class="px-2 text-slate-400 text-sm select-none">...</span>`;
            }
            const active = p === state.currentPage;
            return `
              <button
                type="button"
                data-page="${p}"
                class="min-w-[36px] px-3 py-1.5 rounded-xl text-xs sm:text-sm font-semibold border transition ${
                  active
                    ? 'bg-blue-600 text-white border-blue-600 shadow-sm'
                    : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-100'
                }"
              >${p}</button>
            `;
          })
          .join('')}

        <button
          type="button"
          data-page="${state.currentPage + 1}"
          ${state.currentPage >= totalPages ? 'disabled' : ''}
          class="px-3 py-1.5 rounded-xl text-xs sm:text-sm font-semibold border transition ${
            state.currentPage >= totalPages
              ? 'border-slate-200 text-slate-300 bg-slate-50 cursor-not-allowed'
              : 'border-slate-300 text-slate-700 bg-white hover:bg-slate-100'
          }"
        >
          Berikutnya &rarr;
        </button>
      </nav>
    `;

    paginationEl.querySelectorAll('[data-page]').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (btn.disabled) return;
        const target = Number(btn.getAttribute('data-page'));
        if (target >= 1 && target <= totalPages && target !== state.currentPage) {
          state.currentPage = target;
          renderGridAndPagination();
          const container = document.getElementById(state.containerId);
          if (container) container.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
      });
    });
  }

  /* ==========================================================================
   * 5. EVENT LISTENER FILTER
   * ========================================================================== */

  function bindFilterEvents(container) {
    const searchEl = container.querySelector('#galeri-search');
    const katEl = container.querySelector('#galeri-kategori');
    const startEl = container.querySelector('#galeri-tgl-mulai');
    const endEl = container.querySelector('#galeri-tgl-selesai');
    const sortEl = container.querySelector('#galeri-sort');
    const resetEl = container.querySelector('#galeri-reset-btn');

    let debounceTimer = null;

    searchEl?.addEventListener('input', (e) => {
      clearTimeout(debounceTimer);
      debounceTimer = setTimeout(() => {
        state.search = e.target.value;
        state.currentPage = 1;
        renderGridAndPagination();
      }, 150);
    });

    katEl?.addEventListener('change', (e) => {
      state.kategori = e.target.value;
      state.currentPage = 1;
      renderGridAndPagination();
    });

    container.querySelectorAll('[data-chip-kat]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.kategori = btn.getAttribute('data-chip-kat') || 'Semua';
        if (katEl) katEl.value = state.kategori;
        state.currentPage = 1;
        renderGridAndPagination();
      });
    });

    startEl?.addEventListener('change', (e) => {
      state.tanggalMulai = e.target.value;
      state.currentPage = 1;
      renderGridAndPagination();
    });

    endEl?.addEventListener('change', (e) => {
      state.tanggalSelesai = e.target.value;
      state.currentPage = 1;
      renderGridAndPagination();
    });

    sortEl?.addEventListener('change', (e) => {
      state.sortBy = e.target.value;
      state.currentPage = 1;
      renderGridAndPagination();
    });

    resetEl?.addEventListener('click', () => {
      state.search = '';
      state.kategori = 'Semua';
      state.tanggalMulai = '';
      state.tanggalSelesai = '';
      state.sortBy = 'terbaru';
      state.currentPage = 1;

      if (searchEl) searchEl.value = '';
      if (katEl) katEl.value = 'Semua';
      if (startEl) startEl.value = '';
      if (endEl) endEl.value = '';
      if (sortEl) sortEl.value = 'terbaru';
      renderGridAndPagination();
    });
  }

  /* ==========================================================================
   * 6. LIGHTBOX LAYAR PENUH
   * ========================================================================== */

  function ensureLightboxModal() {
    if (document.getElementById('galeri-lightbox')) return;

    const modal = document.createElement('div');
    modal.id = 'galeri-lightbox';
    modal.className =
      'fixed inset-0 z-50 hidden bg-slate-950/90 backdrop-blur-sm flex items-center justify-center p-3 sm:p-6';
    modal.innerHTML = `
      <div class="relative w-full max-w-4xl bg-slate-900 rounded-2xl border border-slate-700 overflow-hidden shadow-2xl flex flex-col md:flex-row max-h-[92vh]">
        <!-- Tombol Tutup -->
        <button
          id="lb-close"
          type="button"
          aria-label="Tutup pratinjau"
          class="absolute top-3 right-3 z-20 w-9 h-9 rounded-full bg-slate-900/80 hover:bg-rose-600 text-white flex items-center justify-center transition"
        >
          &#10005;
        </button>

        <!-- Area Foto 3:4 -->
        <div class="relative bg-black flex items-center justify-center md:w-7/12 p-3 sm:p-4">
          <button
            id="lb-prev"
            type="button"
            aria-label="Foto sebelumnya"
            class="absolute left-3 top-1/2 -translate-y-1/2 z-10 w-10 h-10 rounded-full bg-slate-900/75 hover:bg-blue-600 text-white flex items-center justify-center transition"
          >
            &#10094;
          </button>

          <div class="w-full max-w-[380px] aspect-[3/4] rounded-xl overflow-hidden bg-slate-800 shadow-lg">
            <img id="lb-img" src="" alt="Pratinjau foto presensi" class="w-full h-full aspect-[3/4] object-cover" />
          </div>

          <button
            id="lb-next"
            type="button"
            aria-label="Foto berikutnya"
            class="absolute right-3 top-1/2 -translate-y-1/2 z-10 w-10 h-10 rounded-full bg-slate-900/75 hover:bg-blue-600 text-white flex items-center justify-center transition"
          >
            &#10095;
          </button>
        </div>

        <!-- Detail Informasi -->
        <div class="md:w-5/12 p-5 text-slate-100 flex flex-col justify-between gap-4 overflow-y-auto">
          <div class="space-y-3">
            <div class="flex items-center justify-between pr-8">
              <span id="lb-badge" class="px-3 py-1 rounded-full text-xs font-bold"></span>
              <span id="lb-counter" class="text-xs text-slate-400 font-mono"></span>
            </div>

            <div>
              <h3 id="lb-nama" class="text-lg font-bold text-white leading-snug"></h3>
              <p id="lb-nip" class="text-xs font-mono text-slate-400 mt-0.5"></p>
            </div>

            <div class="grid grid-cols-2 gap-2.5 pt-2 border-t border-slate-800 text-xs">
              <div class="bg-slate-800/70 rounded-xl p-2.5">
                <span class="block text-slate-400">Tanggal</span>
                <span id="lb-tanggal" class="font-semibold text-white"></span>
              </div>
              <div class="bg-slate-800/70 rounded-xl p-2.5">
                <span class="block text-slate-400">Waktu</span>
                <span id="lb-jam" class="font-semibold text-white"></span>
              </div>
            </div>

            <div id="lb-ket-wrap" class="bg-slate-800/70 rounded-xl p-3 text-xs hidden">
              <span class="block text-slate-400 mb-1">Keterangan</span>
              <p id="lb-keterangan" class="text-slate-200 leading-relaxed"></p>
            </div>
          </div>

          <div class="flex items-center gap-2 pt-3 border-t border-slate-800">
            <a
              id="lb-download"
              href="#"
              download="foto-presensi.jpg"
              class="flex-1 text-center px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs sm:text-sm font-semibold transition"
            >
              Unduh Foto
            </a>
            <button
              id="lb-close-bottom"
              type="button"
              class="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs sm:text-sm font-semibold transition"
            >
              Tutup
            </button>
          </div>
        </div>
      </div>
    `;

    document.body.appendChild(modal);

    modal.addEventListener('click', (e) => {
      if (e.target === modal) closeLightbox();
    });
    modal.querySelector('#lb-close')?.addEventListener('click', closeLightbox);
    modal.querySelector('#lb-close-bottom')?.addEventListener('click', closeLightbox);
    modal.querySelector('#lb-prev')?.addEventListener('click', () => navigateLightbox(-1));
    modal.querySelector('#lb-next')?.addEventListener('click', () => navigateLightbox(1));

    if (!state.boundKeyHandler) {
      state.boundKeyHandler = (e) => {
        if (state.lightboxIndex < 0) return;
        if (e.key === 'Escape') closeLightbox();
        else if (e.key === 'ArrowLeft') navigateLightbox(-1);
        else if (e.key === 'ArrowRight') navigateLightbox(1);
      };
      document.addEventListener('keydown', state.boundKeyHandler);
    }
  }

  function openLightbox(index) {
    if (index < 0 || index >= state.filteredData.length) return;
    state.lightboxIndex = index;
    updateLightboxView();

    const modal = document.getElementById('galeri-lightbox');
    if (modal) {
      modal.classList.remove('hidden');
      document.body.classList.add('overflow-hidden');
    }
  }

  function closeLightbox() {
    state.lightboxIndex = -1;
    const modal = document.getElementById('galeri-lightbox');
    if (modal) {
      modal.classList.add('hidden');
      document.body.classList.remove('overflow-hidden');
    }
  }

  function navigateLightbox(step) {
    if (!state.filteredData.length) return;
    const total = state.filteredData.length;
    state.lightboxIndex = (state.lightboxIndex + step + total) % total;
    updateLightboxView();
  }

  function updateLightboxView() {
    const item = state.filteredData[state.lightboxIndex];
    if (!item) return;

    const modal = document.getElementById('galeri-lightbox');
    if (!modal) return;

    const labelKat = item.subKategori ? `${item.kategori} • ${item.subKategori}` : item.kategori;
    const badge = modal.querySelector('#lb-badge');
    if (badge) {
      badge.textContent = labelKat;
      badge.className = `px-3 py-1 rounded-full text-xs font-bold ${getBadgeClasses(item.kategori, item.subKategori)}`;
    }

    modal.querySelector('#lb-img').src = item.foto;
    modal.querySelector('#lb-nama').textContent = item.nama;
    modal.querySelector('#lb-nip').textContent = `NIP. ${item.nip}`;
    modal.querySelector('#lb-tanggal').textContent = formatTanggalIndo(item.tanggal);
    modal.querySelector('#lb-jam').textContent = `${item.jam} WIB`;
    modal.querySelector('#lb-counter').textContent = `${state.lightboxIndex + 1} / ${state.filteredData.length}`;

    const ketWrap = modal.querySelector('#lb-ket-wrap');
    const ketEl = modal.querySelector('#lb-keterangan');
    if (item.keterangan) {
      ketEl.textContent = item.keterangan;
      ketWrap.classList.remove('hidden');
    } else {
      ketWrap.classList.add('hidden');
    }

    const dl = modal.querySelector('#lb-download');
    if (dl) {
      dl.href = item.foto;
      const safeName = item.nama.replace(/[^a-z0-9]/gi, '_').toLowerCase();
      dl.download = `presensi_${safeName}_${item.tanggal}.jpg`;
    }
  }

  /* ==========================================================================
   * 7. API PUBLIK MODUL
   * ========================================================================== */

  const GaleriModule = {
    init(containerId = 'menu-galeri') {
      state.containerId = containerId;
      const container = document.getElementById(containerId);
      if (!container) return;
      renderShell(container);
      renderGridAndPagination();
    },

    refresh() {
      const container = document.getElementById(state.containerId);
      if (!container) return;
      if (!container.querySelector('#galeri-grid-wrapper')) {
        renderShell(container);
      }
      renderGridAndPagination();
    }
  };

  global.GaleriModule = GaleriModule;
})(window);