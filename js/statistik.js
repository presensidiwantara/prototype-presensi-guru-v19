/**
 * ============================================================================
 * MENU 5: STATISTIK & ANALITIK KEHADIRAN (js/statistik.js)
 * ============================================================================
 * Fitur:
 * 1. Leaderboard Pekanan (Top 3 - Data Pekan Sebelumnya Senin-Minggu):
 *    - Durasi Jam Kerja Terlama
 *    - Waktu Kedatangan Paling Awal
 *    - Waktu Kepulangan Paling Akhir
 *    - Guru Paling Rajin (Hadir + Dinas Luar terbanyak)
 * 2. Diagram Interaktif (Chart.js): Distribusi Lencana Kinerja & Tren Jam Kerja
 * 3. Filter Lengkap: Pekan Berjalan, Mingguan, Bulanan, Tahunan + Pencarian +
 *    4 Kategori & Subkategori Sortir Real-Time
 * 4. Drill-Down Modal Individu (Total Jam Pekanan, Lencana, Grafik Batang
 *    Senin-Minggu, Riwayat Ketepatan Waktu, & Catatan Pembinaan Positif)
 * ============================================================================
 */

(function (global) {
  'use strict';

  const CACHE_KEY_ATTENDANCE = 'presensi_statistik_all_cache_v1';
  const NAMA_BULAN = [
    'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni',
    'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'
  ];

  function toISOWeekValue(isoDate) {
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(isoDate || '');
    const d = m
      ? new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])))
      : new Date();
    const dayNum = d.getUTCDay() || 7;
    d.setUTCDate(d.getUTCDate() + 4 - dayNum);
    const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
    const weekNo = Math.ceil((((d - yearStart) / 86400000) + 1) / 7);
    return `${d.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`;
  }

  function getWeekRangeFromWeekInput(weekStr) {
    const match = /^(\d{4})-W(\d{2})$/.exec(weekStr || '');
    if (!match) {
      return global.AnalyticsEngine.getWeekRangeFromIso(global.AnalyticsEngine.getTodayIsoWib());
    }
    const year = Number(match[1]);
    const week = Number(match[2]);
    const jan4 = new Date(Date.UTC(year, 0, 4, 12, 0, 0));
    const dow = jan4.getUTCDay() || 7;
    const mon1 = new Date(jan4);
    mon1.setUTCDate(jan4.getUTCDate() - dow + 1);

    const start = new Date(mon1);
    start.setUTCDate(mon1.getUTCDate() + (week - 1) * 7);
    const end = new Date(start);
    end.setUTCDate(start.getUTCDate() + 6);

    const fmt = (dt) =>
      `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}-${String(dt.getUTCDate()).padStart(2, '0')}`;

    return { startISO: fmt(start), endISO: fmt(end), weekNum: week, year };
  }

  function formatShortDateIndo(iso) {
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso || '');
    if (!m) return iso;
    const shortMonths = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
    return `${Number(m[3])} ${shortMonths[Number(m[2]) - 1]} ${m[1]}`;
  }

  function escapeHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  // Konfigurasi Kategori & Subkategori Filter
  const FILTER_CATEGORIES = {
    durasi: {
      label: 'Durasi Jam Kerja',
      subs: [
        { id: 'terlama', label: 'Terlama' },
        { id: 'tersingkat', label: 'Tersingkat' }
      ]
    },
    kedatangan: {
      label: 'Waktu Kedatangan',
      subs: [
        { id: 'awal', label: 'Awal (< 07:40)' },
        { id: 'terlambat', label: 'Terlambat (Frek.)' },
        { id: 'waktu_keterlambatan', label: 'Waktu Keterlambatan' }
      ]
    },
    kepulangan: {
      label: 'Waktu Kepulangan',
      subs: [
        { id: 'awal', label: 'Pulang Awal' },
        { id: 'akhir', label: 'Pulang Akhir' }
      ]
    },
    kehadiran: {
      label: 'Kehadiran',
      subs: [
        { id: 'sering_hadir', label: 'Sering Hadir' },
        { id: 'jarang_hadir', label: 'Jarang Hadir' }
      ]
    }
  };

  const todayIso = global.AnalyticsEngine ? global.AnalyticsEngine.getTodayIsoWib() : new Date().toISOString().slice(0, 10);
  const [initYear, initMonth] = todayIso.split('-').map(Number);

  const state = {
    containerRef: null,
    isLoading: false,
    allAttendance: [],
    periodMode: 'pekan_berjalan', // pekan_berjalan | mingguan | bulanan | tahunan
    weekValue: toISOWeekValue(todayIso),
    monthValue: initMonth || 1,
    yearValue: initYear || 2026,
    search: '',
    category: 'durasi',    // durasi | kedatangan | kepulangan | kehadiran
    subcategory: 'terlama',
    periodAnalyzed: [],
    leaderboardData: null,
    charts: {
      badgeChart: null,
      trendChart: null,
      modalDailyChart: null
    }
  };

  // ==========================================================================
  // 1. SINKRONISASI DATA RIWAYAT DARI SERVER + CACHE LOKAL
  // ==========================================================================

  function getTeachersList() {
    if (global.App && global.App.sync && typeof global.App.sync.getTeachers === 'function') {
      return global.App.sync.getTeachers();
    }
    if (global.SyncEngine && typeof global.SyncEngine.getTeachers === 'function') {
      return global.SyncEngine.getTeachers();
    }
    try {
      const raw = localStorage.getItem('guru_data') || localStorage.getItem('daftar_guru');
      return raw ? JSON.parse(raw) : [];
    } catch {
      return [];
    }
  }

  function getLocalImmediateLogs() {
    const merged = [];
    if (global.App && global.App.sync) {
      if (typeof global.App.sync.getTodayAttendance === 'function') {
        merged.push(...global.App.sync.getTodayAttendance());
      }
      if (typeof global.App.sync.getPendingQueue === 'function') {
        merged.push(...global.App.sync.getPendingQueue());
      }
    }
    try {
      const cached = localStorage.getItem(CACHE_KEY_ATTENDANCE);
      if (cached) {
        const parsed = JSON.parse(cached);
        if (Array.isArray(parsed)) merged.push(...parsed);
      }
    } catch {}
    return merged;
  }

  function deduplicateLogs(logs) {
    const seen = new Set();
    const out = [];
    (logs || []).forEach((item) => {
      if (!item) return;
      const uuid = String(item.client_uuid || item.local_id || '').trim();
      const tgl = String(item.tanggal_iso || item.tanggal || '').slice(0, 10);
      const tid = String(item.teacher_id || item.guru_id || item.nama || '').trim();
      const kat = String(item.kategori || '').trim();
      const sub = String(item.sub_kategori || item.subKategori || '-').trim();
      const key = uuid || `${tgl}__${tid}__${kat}__${sub}`;
      if (!seen.has(key)) {
        seen.add(key);
        out.push(item);
      }
    });
    return out;
  }

  function resolveSelectedPeriod() {
    const engine = global.AnalyticsEngine;
    const currToday = engine.getTodayIsoWib();

    if (state.periodMode === 'pekan_berjalan') {
      const wk = engine.getWeekRangeFromIso(currToday);
      return {
        startISO: wk.startISO,
        endISO: wk.endISO,
        label: `Pekan Berjalan (${formatShortDateIndo(wk.startISO)} – ${formatShortDateIndo(wk.endISO)})`,
        isSingleWeek: true
      };
    }

    if (state.periodMode === 'mingguan') {
      const wk = getWeekRangeFromWeekInput(state.weekValue);
      return {
        startISO: wk.startISO,
        endISO: wk.endISO,
        label: `Pekan ke-${wk.weekNum} (${formatShortDateIndo(wk.startISO)} – ${formatShortDateIndo(wk.endISO)})`,
        isSingleWeek: true
      };
    }

    if (state.periodMode === 'bulanan') {
      const y = Number(state.yearValue);
      const m = Number(state.monthValue);
      const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
      const startISO = `${y}-${String(m).padStart(2, '0')}-01`;
      const endISO = `${y}-${String(m).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`;
      return {
        startISO,
        endISO,
        label: `Bulan ${NAMA_BULAN[m - 1]} ${y}`,
        isSingleWeek: false
      };
    }

    const y = Number(state.yearValue);
    return {
      startISO: `${y}-01-01`,
      endISO: `${y}-12-31`,
      label: `Tahun ${y}`,
      isSingleWeek: false
    };
  }

  async function syncAttendanceRangeFromServer() {
    const localLogs = getLocalImmediateLogs();
    state.allAttendance = deduplicateLogs(localLogs);

    if (!navigator.onLine) return;

    const apiClient =
      (global.App && global.App.sync && typeof global.App.sync.apiPost === 'function' && global.App.sync) ||
      (global.SyncEngine && typeof global.SyncEngine.apiPost === 'function' && global.SyncEngine);

    if (!apiClient) return;

    const period = resolveSelectedPeriod();
    const prevWeek = global.AnalyticsEngine.getPreviousFullWeekRange();
    const minStart = period.startISO < prevWeek.startISO ? period.startISO : prevWeek.startISO;
    const maxEnd = period.endISO > prevWeek.endISO ? period.endISO : prevWeek.endISO;

    try {
      state.isLoading = true;
      updateLoadingIndicator(true);

      const res = await apiClient.apiPost('getAttendanceData', {
        start_date: minStart,
        end_date: maxEnd
      });

      if (res && Array.isArray(res.records)) {
        const combined = deduplicateLogs([...res.records, ...getLocalImmediateLogs()]);
        state.allAttendance = combined;
        try {
          localStorage.setItem(CACHE_KEY_ATTENDANCE, JSON.stringify(combined.slice(0, 2500)));
        } catch {}
      }
    } catch (err) {
      console.warn('[Statistik] Menggunakan data cache lokal:', err.message);
    } finally {
      state.isLoading = false;
      updateLoadingIndicator(false);
    }
  }

  function updateLoadingIndicator(busy) {
    const el = document.getElementById('stat-sync-pill');
    if (!el) return;
    el.textContent = busy ? 'Menyinkronkan data...' : 'Data Mutakhir';
    el.className = busy
      ? 'rounded-full bg-amber-100 text-amber-800 px-2.5 py-0.5 text-[10px] font-bold animate-pulse'
      : 'rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 px-2.5 py-0.5 text-[10px] font-bold';
  }

  // ==========================================================================
  // 2. KALKULASI LEADERBOARD PEKAN LALU (TOP 3) & FILTER SORTIR
  // ==========================================================================

  function computeLeaderboardLastWeek() {
    const engine = global.AnalyticsEngine;
    const prevWeek = engine.getPreviousFullWeekRange();
    const teachers = getTeachersList();

    const analyzed = engine.analyzeTeachersPeriod(
      teachers,
      state.allAttendance,
      prevWeek.startISO,
      prevWeek.endISO,
      { forceSingleWeek: true }
    );

    // 1. Durasi Jam Kerja Terlama (Top 3)
    const topDuration = [...analyzed]
      .filter((t) => t.totalMinutes > 0)
      .sort((a, b) => b.totalMinutes - a.totalMinutes || a.nama.localeCompare(b.nama, 'id'))
      .slice(0, 3)
      .map((t) => ({
        teacher: t,
        metricText: `${t.totalHours.toFixed(1).replace('.', ',')} jam`,
        subText: t.badge.label
      }));

    // 2. Waktu Kedatangan Paling Awal (Top 3: rata-rata menit sebelum 07:40 tertinggi)
    const topEarlyArrival = [...analyzed]
      .filter((t) => t.arrivalCount > 0 && t.avgArrivalSec !== null)
      .sort((a, b) => b.avgEarlyInMinutes - a.avgEarlyInMinutes || a.avgArrivalSec - b.avgArrivalSec)
      .slice(0, 3)
      .map((t) => ({
        teacher: t,
        metricText: `${t.avgArrivalFormatted} WIB`,
        subText:
          t.avgEarlyInMinutes > 0
            ? `${Math.round(t.avgEarlyInMinutes)} mnt lebih awal`
            : 'Tepat waktu'
      }));

    // 3. Waktu Kepulangan Paling Akhir (Top 3: rata-rata menit setelah jam pulang standar tertinggi, Sab-Min dikecualikan)
    const topLateDeparture = [...analyzed]
      .filter((t) => t.departureWeekdayCount > 0)
      .sort((a, b) => b.avgLateOutMinutes - a.avgLateOutMinutes || a.avgEarlyOutMinutes - b.avgEarlyOutMinutes)
      .slice(0, 3)
      .map((t) => ({
        teacher: t,
        metricText: `+${Math.round(t.avgLateOutMinutes)} mnt`,
        subText: `${t.departureWeekdayCount} hari kerja tercatat`
      }));

    // 4. Guru Paling Rajin (Top 3: Hadir + Dinas Luar terbanyak)
    const topDiligent = [...analyzed]
      .filter((t) => t.totalActiveAttendance > 0)
      .sort(
        (a, b) =>
          b.totalActiveAttendance - a.totalActiveAttendance ||
          b.totalMinutes - a.totalMinutes ||
          a.nama.localeCompare(b.nama, 'id')
      )
      .slice(0, 3)
      .map((t) => ({
        teacher: t,
        metricText: `${t.totalActiveAttendance} Hari`,
        subText: `Hadir ${t.hadirDays} • DL ${t.dinasLuarDays}`
      }));

    state.leaderboardData = {
      rangeLabel: `${formatShortDateIndo(prevWeek.startISO)} – ${formatShortDateIndo(prevWeek.endISO)}`,
      topDuration,
      topEarlyArrival,
      topLateDeparture,
      topDiligent
    };

    return state.leaderboardData;
  }

  function getFilteredAndSortedTeachers() {
    const engine = global.AnalyticsEngine;
    const period = resolveSelectedPeriod();
    const teachers = getTeachersList();

    const analyzed = engine.analyzeTeachersPeriod(
      teachers,
      state.allAttendance,
      period.startISO,
      period.endISO,
      { forceSingleWeek: period.isSingleWeek }
    );
    state.periodAnalyzed = analyzed;

    const q = state.search.trim().toLowerCase();
    let list = analyzed.filter((t) => {
      if (!q) return true;
      return t.nama.toLowerCase().includes(q) || t.nip.toLowerCase().includes(q);
    });

    const cat = state.category;
    const sub = state.subcategory;

    list.sort((a, b) => {
      if (cat === 'durasi') {
        if (sub === 'tersingkat') {
          return a.avgWeeklyHours - b.avgWeeklyHours || a.nama.localeCompare(b.nama, 'id');
        }
        return b.avgWeeklyHours - a.avgWeeklyHours || a.nama.localeCompare(b.nama, 'id');
      }

      if (cat === 'kedatangan') {
        if (sub === 'awal') {
          if (a.arrivalCount === 0 && b.arrivalCount === 0) return a.nama.localeCompare(b.nama, 'id');
          if (a.arrivalCount === 0) return 1;
          if (b.arrivalCount === 0) return -1;
          return b.avgEarlyInMinutes - a.avgEarlyInMinutes || a.avgArrivalSec - b.avgArrivalSec;
        }
        if (sub === 'terlambat') {
          return b.lateCount - a.lateCount || b.avgLateInMinutes - a.avgLateInMinutes || a.nama.localeCompare(b.nama, 'id');
        }
        // waktu_keterlambatan
        return b.avgLateInMinutes - a.avgLateInMinutes || b.lateCount - a.lateCount || a.nama.localeCompare(b.nama, 'id');
      }

      if (cat === 'kepulangan') {
        if (sub === 'awal') {
          if (a.departureWeekdayCount === 0 && b.departureWeekdayCount === 0) return a.nama.localeCompare(b.nama, 'id');
          if (a.departureWeekdayCount === 0) return 1;
          if (b.departureWeekdayCount === 0) return -1;
          return b.avgEarlyOutMinutes - a.avgEarlyOutMinutes || a.nama.localeCompare(b.nama, 'id');
        }
        // akhir
        if (a.departureWeekdayCount === 0 && b.departureWeekdayCount === 0) return a.nama.localeCompare(b.nama, 'id');
        if (a.departureWeekdayCount === 0) return 1;
        if (b.departureWeekdayCount === 0) return -1;
        return b.avgLateOutMinutes - a.avgLateOutMinutes || a.nama.localeCompare(b.nama, 'id');
      }

      // kehadiran
      if (sub === 'jarang_hadir') {
        return b.totalAbsenceLeave - a.totalAbsenceLeave || a.totalActiveAttendance - b.totalActiveAttendance || a.nama.localeCompare(b.nama, 'id');
      }
      return b.totalActiveAttendance - a.totalActiveAttendance || b.avgWeeklyHours - a.avgWeeklyHours || a.nama.localeCompare(b.nama, 'id');
    });

    return { period, list };
  }

  function formatMetricForRow(teacher) {
    const cat = state.category;
    const sub = state.subcategory;

    if (cat === 'durasi') {
      return {
        primary: `${teacher.avgWeeklyHours.toFixed(1).replace('.', ',')} jam/pekan`,
        secondary: `Total ${teacher.totalHours.toFixed(1).replace('.', ',')} jam`,
        pillClass: teacher.badge.badgeClass
      };
    }

    if (cat === 'kedatangan') {
      if (teacher.arrivalCount === 0) {
        return { primary: 'Belum ada data', secondary: '0 presensi datang', pillClass: 'bg-slate-100 text-slate-500 border-slate-200' };
      }
      if (sub === 'awal') {
        return {
          primary: `${Math.round(teacher.avgEarlyInMinutes)} mnt lebih awal`,
          secondary: `Rata-rata ${teacher.avgArrivalFormatted} WIB`,
          pillClass: 'bg-emerald-50 text-emerald-700 border-emerald-200'
        };
      }
      if (sub === 'terlambat') {
        return {
          primary: `${teacher.lateCount}x Terlambat`,
          secondary: `Dari ${teacher.arrivalCount} hari hadir`,
          pillClass: teacher.lateCount > 0 ? 'bg-rose-50 text-rose-700 border-rose-200' : 'bg-emerald-50 text-emerald-700 border-emerald-200'
        };
      }
      return {
        primary: `${Math.round(teacher.avgLateInMinutes)} mnt telat`,
        secondary: `Frekuensi ${teacher.lateCount}x (> 07:40)`,
        pillClass: teacher.avgLateInMinutes > 0 ? 'bg-amber-50 text-amber-800 border-amber-200' : 'bg-emerald-50 text-emerald-700 border-emerald-200'
      };
    }

    if (cat === 'kepulangan') {
      if (teacher.departureWeekdayCount === 0) {
        return { primary: 'Belum ada data', secondary: 'Sen–Jum kosong', pillClass: 'bg-slate-100 text-slate-500 border-slate-200' };
      }
      if (sub === 'awal') {
        return {
          primary: `${Math.round(teacher.avgEarlyOutMinutes)} mnt lebih awal`,
          secondary: `${teacher.departureWeekdayCount} hari kerja Sen–Jum`,
          pillClass: teacher.avgEarlyOutMinutes > 0 ? 'bg-amber-50 text-amber-800 border-amber-200' : 'bg-slate-100 text-slate-600 border-slate-200'
        };
      }
      return {
        primary: `+${Math.round(teacher.avgLateOutMinutes)} mnt lebih akhir`,
        secondary: `${teacher.departureWeekdayCount} hari kerja Sen–Jum`,
        pillClass: 'bg-indigo-50 text-indigo-700 border-indigo-200'
      };
    }

    // kehadiran
    if (sub === 'jarang_hadir') {
      return {
        primary: `${teacher.totalAbsenceLeave} Hari (S/I)`,
        secondary: `Sakit ${teacher.sakitDays} • Izin ${teacher.izinDays}`,
        pillClass: teacher.totalAbsenceLeave > 0 ? 'bg-rose-50 text-rose-700 border-rose-200' : 'bg-emerald-50 text-emerald-700 border-emerald-200'
      };
    }

    return {
      primary: `${teacher.totalActiveAttendance} Hari Aktif`,
      secondary: `Hadir ${teacher.hadirDays} • DL ${teacher.dinasLuarDays}`,
      pillClass: 'bg-blue-50 text-blue-700 border-blue-200'
    };
  }

  // ==========================================================================
  // 3. RENDER ANTARMUKA UTAMA STATISTIK
  // ==========================================================================

  function renderShell(container) {
    container.innerHTML = `
      <div class="space-y-4 animate-fade-up">
        <!-- Header Statistik -->
        <div class="flex items-center justify-between gap-2">
          <div>
            <h2 class="text-base font-extrabold text-slate-900">Statistik &amp; Kinerja Guru</h2>
            <p class="text-[11px] text-slate-500">Target beban kerja minimal 37,5 jam/pekan</p>
          </div>
          <span id="stat-sync-pill" class="rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 px-2.5 py-0.5 text-[10px] font-bold">
            Data Mutakhir
          </span>
        </div>

        <!-- 1. LEADERBOARD PEKANAN (TOP 3 - DATA PEKAN SEBELUMNYA) -->
        <section class="rounded-3xl bg-gradient-to-br from-slate-900 via-brand-900 to-slate-900 p-4 text-white shadow-md space-y-3">
          <div class="flex items-center justify-between gap-2">
            <div>
              <span class="inline-block rounded-full bg-amber-400/20 text-amber-300 border border-amber-400/30 px-2.5 py-0.5 text-[10px] font-extrabold uppercase tracking-wider">
                Leaderboard Pekan Lalu
              </span>
              <h3 class="mt-1 text-sm font-extrabold text-white">Peringkat 3 Besar Kinerja Guru</h3>
            </div>
            <span id="lb-week-range" class="text-[10px] font-semibold text-blue-200 text-right"></span>
          </div>

          <div id="stat-leaderboard-grid" class="grid grid-cols-1 sm:grid-cols-2 gap-2.5"></div>
        </section>

        <!-- 2. DIAGRAM INTERAKTIF (CHART.JS) -->
        <section class="grid grid-cols-1 gap-3">
          <div class="rounded-3xl bg-white border border-slate-200 p-4 shadow-sm">
            <div class="flex items-center justify-between mb-2">
              <h3 class="text-xs font-extrabold uppercase tracking-wide text-slate-700">Distribusi Lencana Kinerja</h3>
              <span id="chart-period-tag" class="text-[10px] font-semibold text-slate-400"></span>
            </div>
            <div class="relative h-52 w-full">
              <canvas id="stat-badge-chart"></canvas>
            </div>
          </div>

          <div class="rounded-3xl bg-white border border-slate-200 p-4 shadow-sm">
            <div class="flex items-center justify-between mb-2">
              <h3 class="text-xs font-extrabold uppercase tracking-wide text-slate-700">Top 7 Rata-rata Jam Kerja / Pekan</h3>
              <span class="text-[10px] font-semibold text-emerald-600">Garis target: 37,5 jam</span>
            </div>
            <div class="relative h-56 w-full">
              <canvas id="stat-trend-chart"></canvas>
            </div>
          </div>
        </section>

        <!-- 3. PANEL FILTER PERIODE, PENCARIAN, KATEGORI & SUBKATEGORI -->
        <section class="rounded-3xl bg-white border border-slate-200 p-4 shadow-sm space-y-3.5">
          <div>
            <h3 class="text-sm font-extrabold text-slate-900">Analisis &amp; Peringkat Detail Guru</h3>
            <p id="stat-active-period-desc" class="text-[11px] font-semibold text-brand-700 mt-0.5"></p>
          </div>

          <!-- Pilihan Periode -->
          <div class="grid grid-cols-4 gap-1.5">
            ${[
              { id: 'pekan_berjalan', label: 'Pekan Ini' },
              { id: 'mingguan', label: 'Mingguan' },
              { id: 'bulanan', label: 'Bulanan' },
              { id: 'tahunan', label: 'Tahunan' }
            ]
              .map(
                (p) => `
                <button
                  type="button"
                  data-stat-period="${p.id}"
                  class="stat-period-btn rounded-xl py-2 px-2 text-[11px] font-bold border transition ${
                    state.periodMode === p.id
                      ? 'bg-brand-800 text-white border-brand-800 shadow-xs'
                      : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                  }"
                >${p.label}</button>`
              )
              .join('')}
          </div>

          <!-- Input Dinamis Periode -->
          <div id="stat-period-inputs"></div>

          <!-- Pencarian Nama Guru -->
          <div class="relative">
            <input
              id="stat-search-input"
              type="search"
              value="${escapeHtml(state.search)}"
              placeholder="Cari nama guru atau NIP..."
              class="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 pl-9 text-xs font-medium text-slate-800 focus:border-brand-600 focus:bg-white focus:outline-none"
            />
            <svg class="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2">
              <path stroke-linecap="round" stroke-linejoin="round" d="M21 21l-5.197-5.197m0 0A7.5 7.5 0 105.196 5.196a7.5 7.5 0 0010.607 10.607z" />
            </svg>
          </div>

          <!-- Kategori Utama -->
          <div>
            <label class="block text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1.5">Kategori Evaluasi</label>
            <div class="grid grid-cols-2 gap-1.5">
              ${Object.keys(FILTER_CATEGORIES)
                .map((catKey) => {
                  const active = state.category === catKey;
                  return `
                    <button
                      type="button"
                      data-stat-cat="${catKey}"
                      class="stat-cat-btn rounded-xl px-3 py-2 text-xs font-bold border text-left transition ${
                        active
                          ? 'bg-slate-900 text-white border-slate-900'
                          : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                      }"
                    >${escapeHtml(FILTER_CATEGORIES[catKey].label)}</button>
                  `;
                })
                .join('')}
            </div>
          </div>

          <!-- Subkategori Sortir -->
          <div>
            <label class="block text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1.5">Subkategori Urutan</label>
            <div id="stat-subcat-pills" class="flex flex-wrap gap-1.5"></div>
          </div>

          <!-- Daftar Guru Hasil Filter (Klik untuk Drill-Down Individu) -->
          <div class="pt-2 border-t border-slate-100">
            <div class="flex items-center justify-between text-[11px] text-slate-400 mb-2">
              <span>Ketuk nama guru untuk rincian harian</span>
              <span id="stat-result-count" class="font-bold text-slate-600">0 Guru</span>
            </div>
            <div id="stat-teacher-ranking-list" class="space-y-2"></div>
          </div>
        </section>
      </div>
    `;

    bindEvents(container);
    renderPeriodInputs();
    renderSubcategoryPills();
  }

  function renderPeriodInputs() {
    const host = document.getElementById('stat-period-inputs');
    if (!host) return;

    const currYear = new Date().getFullYear();
    const years = [];
    for (let y = currYear + 1; y >= currYear - 4; y--) years.push(y);

    if (state.periodMode === 'pekan_berjalan') {
      host.innerHTML = '';
      return;
    }

    if (state.periodMode === 'mingguan') {
      host.innerHTML = `
        <input
          id="stat-week-picker"
          type="week"
          value="${escapeHtml(state.weekValue)}"
          class="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-800 focus:border-brand-600 focus:outline-none"
        />
      `;
      host.querySelector('#stat-week-picker')?.addEventListener('change', async (e) => {
        if (!e.target.value) return;
        state.weekValue = e.target.value;
        await syncAttendanceRangeFromServer();
        refreshVisuals();
      });
      return;
    }

    if (state.periodMode === 'bulanan') {
      host.innerHTML = `
        <div class="grid grid-cols-2 gap-2">
          <select id="stat-month-picker" class="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-800 focus:border-brand-600 focus:outline-none">
            ${NAMA_BULAN.map((nm, i) => `<option value="${i + 1}" ${i + 1 === Number(state.monthValue) ? 'selected' : ''}>${nm}</option>`).join('')}
          </select>
          <select id="stat-year-picker" class="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-800 focus:border-brand-600 focus:outline-none">
            ${years.map((y) => `<option value="${y}" ${y === Number(state.yearValue) ? 'selected' : ''}>${y}</option>`).join('')}
          </select>
        </div>
      `;
      host.querySelector('#stat-month-picker')?.addEventListener('change', async (e) => {
        state.monthValue = Number(e.target.value);
        await syncAttendanceRangeFromServer();
        refreshVisuals();
      });
      host.querySelector('#stat-year-picker')?.addEventListener('change', async (e) => {
        state.yearValue = Number(e.target.value);
        await syncAttendanceRangeFromServer();
        refreshVisuals();
      });
      return;
    }

    host.innerHTML = `
      <select id="stat-year-only-picker" class="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-800 focus:border-brand-600 focus:outline-none">
        ${years.map((y) => `<option value="${y}" ${y === Number(state.yearValue) ? 'selected' : ''}>Tahun ${y}</option>`).join('')}
      </select>
    `;
    host.querySelector('#stat-year-only-picker')?.addEventListener('change', async (e) => {
      state.yearValue = Number(e.target.value);
      await syncAttendanceRangeFromServer();
      refreshVisuals();
    });
  }

  function renderSubcategoryPills() {
    const host = document.getElementById('stat-subcat-pills');
    if (!host) return;
    const catObj = FILTER_CATEGORIES[state.category] || FILTER_CATEGORIES.durasi;

    if (!catObj.subs.some((s) => s.id === state.subcategory)) {
      state.subcategory = catObj.subs[0].id;
    }

    host.innerHTML = catObj.subs
      .map((s) => {
        const active = state.subcategory === s.id;
        return `
          <button
            type="button"
            data-stat-subcat="${s.id}"
            class="stat-subcat-btn rounded-full px-3.5 py-1.5 text-xs font-bold border transition ${
              active
                ? 'bg-brand-700 text-white border-brand-700 shadow-xs'
                : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
            }"
          >${escapeHtml(s.label)}</button>
        `;
      })
      .join('');

    host.querySelectorAll('.stat-subcat-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (global.App && global.App.sound) global.App.sound.playClick();
        state.subcategory = btn.dataset.statSubcat;
        renderSubcategoryPills();
        renderRankingList();
      });
    });
  }

  function renderLeaderboardSection() {
    const lb = computeLeaderboardLastWeek();
    const rangeEl = document.getElementById('lb-week-range');
    const gridEl = document.getElementById('stat-leaderboard-grid');
    if (rangeEl) rangeEl.textContent = lb.rangeLabel;
    if (!gridEl) return;

    const cards = [
      { title: 'Durasi Jam Kerja Terlama', items: lb.topDuration, accent: 'text-emerald-300' },
      { title: 'Kedatangan Paling Awal', items: lb.topEarlyArrival, accent: 'text-sky-300' },
      { title: 'Kepulangan Paling Akhir', items: lb.topLateDeparture, accent: 'text-amber-300' },
      { title: 'Guru Paling Rajin', items: lb.topDiligent, accent: 'text-purple-300' }
    ];

    const medalStyles = [
      'bg-amber-400 text-slate-950',
      'bg-slate-300 text-slate-900',
      'bg-amber-700 text-white'
    ];

    gridEl.innerHTML = cards
      .map(
        (card) => `
        <div class="rounded-2xl bg-white/10 border border-white/10 p-3 backdrop-blur-xs">
          <p class="text-[11px] font-extrabold ${card.accent} mb-2">${escapeHtml(card.title)}</p>
          ${
            card.items.length === 0
              ? `<p class="text-[11px] text-slate-300 py-2">Belum ada data pekan lalu.</p>`
              : `<div class="space-y-1.5">
                  ${card.items
                    .map(
                      (entry, idx) => `
                      <button
                        type="button"
                        data-drill-teacher-id="${escapeHtml(entry.teacher.id)}"
                        data-drill-source="last_week"
                        class="w-full flex items-center justify-between gap-2 rounded-xl bg-white/5 hover:bg-white/15 px-2.5 py-1.5 text-left transition"
                      >
                        <div class="flex items-center gap-2 min-w-0">
                          <span class="h-5 w-5 shrink-0 rounded-full ${medalStyles[idx]} text-[10px] font-extrabold flex items-center justify-center">
                            ${idx + 1}
                          </span>
                          <div class="min-w-0">
                            <p class="text-xs font-bold text-white truncate">${escapeHtml(entry.teacher.nama)}</p>
                            <p class="text-[10px] text-slate-300 truncate">${escapeHtml(entry.subText)}</p>
                          </div>
                        </div>
                        <span class="shrink-0 text-[11px] font-extrabold text-amber-300">${escapeHtml(entry.metricText)}</span>
                      </button>
                    `
                    )
                    .join('')}
                </div>`
          }
        </div>
      `
      )
      .join('');

    gridEl.querySelectorAll('[data-drill-teacher-id]').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (global.App && global.App.sound) global.App.sound.playClick();
        const tid = btn.getAttribute('data-drill-teacher-id');
        const prevWeek = global.AnalyticsEngine.getPreviousFullWeekRange();
        const prevAnalyzed = global.AnalyticsEngine.analyzeTeachersPeriod(
          getTeachersList(),
          state.allAttendance,
          prevWeek.startISO,
          prevWeek.endISO,
          { forceSingleWeek: true }
        );
        const target = prevAnalyzed.find((t) => t.id === tid);
        if (target) {
          openTeacherDetailModal(
            target,
            `Pekan Lalu (${formatShortDateIndo(prevWeek.startISO)} – ${formatShortDateIndo(prevWeek.endISO)})`
          );
        }
      });
    });
  }

  function renderCharts(period, analyzedList) {
    const periodTag = document.getElementById('chart-period-tag');
    if (periodTag) periodTag.textContent = period.label;

    if (typeof global.Chart === 'undefined') return;

    // 1. Grafik Distribusi Lencana Kinerja
    const badgeCtx = document.getElementById('stat-badge-chart');
    if (badgeCtx) {
      if (state.charts.badgeChart) {
        state.charts.badgeChart.destroy();
      }

      const counts = {
        sangat_baik: 0,
        baik: 0,
        cukup_baik: 0,
        kurang_baik: 0
      };
      analyzedList.forEach((t) => {
        counts[t.badge.tier] = (counts[t.badge.tier] || 0) + 1;
      });

      state.charts.badgeChart = new global.Chart(badgeCtx, {
        type: 'doughnut',
        data: {
          labels: [
            'Sangat Baik (>40j)',
            'Baik (37,5–40j)',
            'Cukup Baik (35–37,4j)',
            'Kurang Baik (<35j)'
          ],
          datasets: [
            {
              data: [counts.sangat_baik, counts.baik, counts.cukup_baik, counts.kurang_baik],
              backgroundColor: ['#10B981', '#2563EB', '#F59E0B', '#F43F5E'],
              borderWidth: 2,
              borderColor: '#FFFFFF'
            }
          ]
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          cutout: '58%',
          plugins: {
            legend: {
              position: 'right',
              labels: {
                boxWidth: 12,
                font: { size: 11, weight: '600' }
              }
            }
          }
        }
      });
    }

    // 2. Grafik Top 7 Rata-rata Jam Kerja / Pekan
    const trendCtx = document.getElementById('stat-trend-chart');
    if (trendCtx) {
      if (state.charts.trendChart) {
        state.charts.trendChart.destroy();
      }

      const top7 = [...analyzedList]
        .sort((a, b) => b.avgWeeklyHours - a.avgWeeklyHours)
        .slice(0, 7);

      const labels = top7.map((t) =>
        t.nama.length > 16 ? t.nama.slice(0, 15) + '…' : t.nama
      );
      const values = top7.map((t) => Number(t.avgWeeklyHours.toFixed(1)));
      const colors = top7.map((t) => t.badge.chartColor);

      state.charts.trendChart = new global.Chart(trendCtx, {
        type: 'bar',
        data: {
          labels,
          datasets: [
            {
              label: 'Jam Kerja / Pekan',
              data: values,
              backgroundColor: colors,
              borderRadius: 8,
              maxBarThickness: 28
            }
          ]
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          plugins: {
            legend: { display: false },
            tooltip: {
              callbacks: {
                label: (ctx) => `${ctx.parsed.y} jam/pekan (Target: 37,5 jam)`
              }
            }
          },
          scales: {
            y: {
              beginAtZero: true,
              suggestedMax: 45,
              ticks: { font: { size: 10 } },
              grid: { color: '#F1F5F9' }
            },
            x: {
              ticks: { font: { size: 10, weight: '600' } },
              grid: { display: false }
            }
          }
        }
      });
    }
  }

  function renderRankingList() {
    const { period, list } = getFilteredAndSortedTeachers();

    const descEl = document.getElementById('stat-active-period-desc');
    const countEl = document.getElementById('stat-result-count');
    const host = document.getElementById('stat-teacher-ranking-list');

    if (descEl) descEl.textContent = period.label;
    if (countEl) countEl.textContent = `${list.length} Guru`;
    if (!host) return;

    if (list.length === 0) {
      host.innerHTML = `
        <div class="rounded-2xl border border-dashed border-slate-200 py-8 text-center text-xs text-slate-400">
          Tidak ada data guru yang sesuai dengan pencarian.
        </div>
      `;
      return;
    }

    host.innerHTML = list
      .map((teacher, idx) => {
        const metric = formatMetricForRow(teacher);
        return `
          <button
            type="button"
            data-teacher-detail-id="${escapeHtml(teacher.id)}"
            class="w-full rounded-2xl border border-slate-200 bg-slate-50/70 hover:bg-brand-50/60 hover:border-brand-300 p-3 flex items-center justify-between gap-2.5 text-left transition"
          >
            <div class="flex items-center gap-2.5 min-w-0">
              <span class="h-7 w-7 shrink-0 rounded-xl bg-white border border-slate-200 text-xs font-extrabold text-slate-700 flex items-center justify-center">
                ${idx + 1}
              </span>
              <div class="min-w-0">
                <p class="text-xs sm:text-sm font-extrabold text-slate-900 truncate">${escapeHtml(teacher.nama)}</p>
                <div class="flex items-center gap-1.5 mt-0.5">
                  <span class="inline-block h-2 w-2 rounded-full ${teacher.badge.dotClass}"></span>
                  <span class="text-[10px] font-semibold text-slate-500 truncate">${escapeHtml(teacher.badge.label)}</span>
                </div>
              </div>
            </div>

            <div class="shrink-0 text-right">
              <span class="inline-block rounded-full border px-2.5 py-0.5 text-[11px] font-extrabold ${metric.pillClass}">
                ${escapeHtml(metric.primary)}
              </span>
              <p class="text-[10px] text-slate-500 mt-0.5">${escapeHtml(metric.secondary)}</p>
            </div>
          </button>
        `;
      })
      .join('');

    host.querySelectorAll('[data-teacher-detail-id]').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (global.App && global.App.sound) global.App.sound.playClick();
        const tid = btn.getAttribute('data-teacher-detail-id');
        const target = state.periodAnalyzed.find((t) => t.id === tid);
        if (target) {
          openTeacherDetailModal(target, period.label);
        }
      });
    });
  }

  function refreshVisuals() {
    renderLeaderboardSection();
    const { period } = getFilteredAndSortedTeachers();
    renderCharts(period, state.periodAnalyzed);
    renderRankingList();
  }

  // ==========================================================================
  // 4. DRILL-DOWN MODAL DETAIL INDIVIDU
  // ==========================================================================

  function openTeacherDetailModal(teacher, periodLabel) {
    const ui = global.App && global.App.ui;
    const avgHoursFormatted = teacher.avgWeeklyHours.toFixed(1).replace('.', ',');

    // Hitung catatan auto-koreksi (10:20 datang / 13:10 pulang)
    const autoInDays = teacher.dailyDetails.filter((d) => d.autoFilledIn).length;
    const autoOutDays = teacher.dailyDetails.filter((d) => d.autoFilledOut).length;

    const modalHtml = `
      <div class="max-h-[88vh] overflow-y-auto p-5 space-y-4">
        <!-- Header Profil Guru -->
        <div class="flex items-start justify-between gap-2 border-b border-slate-100 pb-3">
          <div>
            <span class="inline-block rounded-full border px-2.5 py-0.5 text-[10px] font-extrabold ${teacher.badge.badgeClass}">
              ${escapeHtml(teacher.badge.label)}
            </span>
            <h3 class="mt-1.5 text-base font-extrabold text-slate-900 leading-snug">${escapeHtml(teacher.nama)}</h3>
            <p class="text-[11px] font-mono text-slate-500">NIP. ${escapeHtml(teacher.nip)} • ${escapeHtml(periodLabel)}</p>
          </div>
          <button type="button" id="modal-detail-close" class="rounded-xl bg-slate-100 hover:bg-slate-200 p-2 text-slate-600 text-xs font-bold">
            &#10005;
          </button>
        </div>

        <!-- Ringkasan Jam Kerja & Kehadiran -->
        <div class="grid grid-cols-3 gap-2 text-center">
          <div class="rounded-2xl bg-brand-50 border border-brand-100 p-2.5">
            <p class="text-[10px] font-bold uppercase text-brand-700">Jam / Pekan</p>
            <p class="mt-0.5 text-base font-extrabold text-brand-900">${avgHoursFormatted} j</p>
          </div>
          <div class="rounded-2xl bg-emerald-50 border border-emerald-100 p-2.5">
            <p class="text-[10px] font-bold uppercase text-emerald-700">Hadir + DL</p>
            <p class="mt-0.5 text-base font-extrabold text-emerald-900">${teacher.totalActiveAttendance} Hari</p>
          </div>
          <div class="rounded-2xl bg-amber-50 border border-amber-100 p-2.5">
            <p class="text-[10px] font-bold uppercase text-amber-700">Sakit / Izin</p>
            <p class="mt-0.5 text-base font-extrabold text-amber-900">${teacher.totalAbsenceLeave} Hari</p>
          </div>
        </div>

        <!-- Grafik Batang Harian (Senin - Minggu) -->
        <div class="rounded-2xl border border-slate-200 bg-slate-50/70 p-3">
          <div class="flex items-center justify-between mb-2">
            <p class="text-xs font-extrabold text-slate-800">Distribusi Jam Kerja Harian (Sen–Min)</p>
            <span class="text-[10px] text-slate-500">Satuan: Jam</span>
          </div>
          <div class="relative h-40 w-full">
            <canvas id="modal-daily-bar-chart"></canvas>
          </div>
          ${
            autoInDays > 0 || autoOutDays > 0
              ? `<p class="mt-2 text-[10px] text-amber-700 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-1">
                  Catatan sistem: ${autoInDays > 0 ? `${autoInDays}x lupa datang (dihitung 10:20) ` : ''}${autoOutDays > 0 ? `${autoOutDays}x lupa pulang lewat hari (dihitung 13:10)` : ''}.
                </p>`
              : ''
          }
        </div>

        <!-- Riwayat Ketepatan Waktu -->
        <div class="rounded-2xl border border-slate-200 p-3 space-y-2">
          <p class="text-xs font-extrabold text-slate-800">Riwayat Ketepatan Waktu</p>
          <div class="grid grid-cols-2 gap-2 text-xs">
            <div class="rounded-xl bg-slate-50 p-2.5">
              <span class="block text-[10px] text-slate-400">Rata-rata Datang</span>
              <strong class="text-slate-900">${escapeHtml(teacher.avgArrivalFormatted)} WIB</strong>
              <span class="block text-[10px] text-emerald-600 mt-0.5">
                ${Math.round(teacher.avgEarlyInMinutes)} mnt sebelum 07:40
              </span>
            </div>
            <div class="rounded-xl bg-slate-50 p-2.5">
              <span class="block text-[10px] text-slate-400">Keterlambatan (&gt;07:40)</span>
              <strong class="text-slate-900">${teacher.lateCount} Kali</strong>
              <span class="block text-[10px] text-rose-600 mt-0.5">
                Rata-rata ${Math.round(teacher.avgLateInMinutes)} mnt telat
              </span>
            </div>
            <div class="rounded-xl bg-slate-50 p-2.5">
              <span class="block text-[10px] text-slate-400">Pulang Awal (Sen–Jum)</span>
              <strong class="text-slate-900">${Math.round(teacher.avgEarlyOutMinutes)} mnt</strong>
              <span class="block text-[10px] text-slate-500 mt-0.5">Sebelum jam pulang</span>
            </div>
            <div class="rounded-xl bg-slate-50 p-2.5">
              <span class="block text-[10px] text-slate-400">Pulang Akhir (Sen–Jum)</span>
              <strong class="text-slate-900">+${Math.round(teacher.avgLateOutMinutes)} mnt</strong>
              <span class="block text-[10px] text-indigo-600 mt-0.5">Setelah jam pulang</span>
            </div>
          </div>
        </div>

        <!-- Catatan Pembinaan Positif Otomatis -->
        <div class="rounded-2xl bg-gradient-to-r from-emerald-50 to-teal-50 border border-emerald-200 p-3.5">
          <p class="text-[11px] font-extrabold uppercase tracking-wide text-emerald-800 mb-1">
            Catatan Evaluatif &amp; Apresiasi
          </p>
          <p class="text-xs text-slate-700 leading-relaxed">
            ${escapeHtml(teacher.evaluativeNote)}
          </p>
        </div>
      </div>
    `;

    if (ui && typeof ui.showModal === 'function') {
      ui.showModal(modalHtml);
      document.getElementById('modal-detail-close')?.addEventListener('click', () => ui.closeModal());
    } else {
      const fallbackRoot = document.getElementById('global-modal-root');
      if (fallbackRoot) {
        fallbackRoot.innerHTML = `<div class="w-full max-w-md rounded-3xl bg-white shadow-2xl border border-slate-200 overflow-hidden">${modalHtml}</div>`;
        fallbackRoot.classList.remove('hidden');
        document.getElementById('modal-detail-close')?.addEventListener('click', () => {
          fallbackRoot.classList.add('hidden');
          fallbackRoot.innerHTML = '';
        });
      }
    }

    // Render Grafik Batang Harian Senin - Minggu di dalam Modal
    setTimeout(() => {
      const ctx = document.getElementById('modal-daily-bar-chart');
      if (!ctx || typeof global.Chart === 'undefined') return;

      if (state.charts.modalDailyChart) {
        state.charts.modalDailyChart.destroy();
      }

      state.charts.modalDailyChart = new global.Chart(ctx, {
        type: 'bar',
        data: {
          labels: ['Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab', 'Min'],
          datasets: [
            {
              label: 'Jam Kerja',
              data: teacher.monToSunHours,
              backgroundColor: ['#2563EB', '#2563EB', '#2563EB', '#0EA5E9', '#10B981', '#94A3B8', '#94A3B8'],
              borderRadius: 6,
              maxBarThickness: 26
            }
          ]
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          plugins: {
            legend: { display: false },
            tooltip: {
              callbacks: {
                label: (c) => `${c.parsed.y.toFixed(1).replace('.', ',')} jam`
              }
            }
          },
          scales: {
            y: {
              beginAtZero: true,
              suggestedMax: 9,
              ticks: { font: { size: 10 } },
              grid: { color: '#E2E8F0' }
            },
            x: {
              ticks: { font: { size: 10, weight: '700' } },
              grid: { display: false }
            }
          }
        }
      });
    }, 40);
  }

  // ==========================================================================
  // 5. EVENT BINDING & LIFECYCLE
  // ==========================================================================

  function bindEvents(container) {
    // Periode buttons
    container.querySelectorAll('.stat-period-btn').forEach((btn) => {
      btn.addEventListener('click', async () => {
        if (global.App && global.App.sound) global.App.sound.playClick();
        state.periodMode = btn.dataset.statPeriod;

        container.querySelectorAll('.stat-period-btn').forEach((b) => {
          const active = b.dataset.statPeriod === state.periodMode;
          b.className = `stat-period-btn rounded-xl py-2 px-2 text-[11px] font-bold border transition ${
            active
              ? 'bg-brand-800 text-white border-brand-800 shadow-xs'
              : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
          }`;
        });

        renderPeriodInputs();
        await syncAttendanceRangeFromServer();
        refreshVisuals();
      });
    });

    // Pencarian
    const searchInput = document.getElementById('stat-search-input');
    searchInput?.addEventListener('input', (e) => {
      state.search = e.target.value;
      renderRankingList();
    });

    // Kategori utama
    container.querySelectorAll('.stat-cat-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (global.App && global.App.sound) global.App.sound.playClick();
        state.category = btn.dataset.statCat;
        state.subcategory = FILTER_CATEGORIES[state.category].subs[0].id;

        container.querySelectorAll('.stat-cat-btn').forEach((b) => {
          const active = b.dataset.statCat === state.category;
          b.className = `stat-cat-btn rounded-xl px-3 py-2 text-xs font-bold border text-left transition ${
            active
              ? 'bg-slate-900 text-white border-slate-900'
              : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
          }`;
        });

        renderSubcategoryPills();
        renderRankingList();
      });
    });
  }

  const StatistikModule = {
    async render(container) {
      state.containerRef = container;
      renderShell(container);
      await syncAttendanceRangeFromServer();
      refreshVisuals();
    },

    async init(containerId = 'menu-statistik') {
      const container = document.getElementById(containerId);
      if (container) {
        await this.render(container);
      }
    },

    // Terhubung langsung dengan js/rekap.js
    hitungRataJamKerjaPerPekan(guruLogs, startISO, endISO) {
      return global.AnalyticsEngine.hitungRataJamKerjaPerPekan(guruLogs, startISO, endISO);
    }
  };

  global.StatistikModule = StatistikModule;
})(window);