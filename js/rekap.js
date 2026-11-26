/**
 * ============================================================================
 * MENU 4: REKAP KEHADIRAN GURU (js/rekap.js)
 * ============================================================================
 * Fitur:
 * - Filter Periode Lengkap: Kustom (Mulai–Selesai), Mingguan, Bulanan, Tahunan
 * - Pencarian nama/NIP, Filter kategori, dan Sortir real-time
 * - Aturan Hitung Kehadiran:
 *     * Hadir Datang + Hadir Pulang pada hari yang sama = 1 kehadiran
 *     * Hadir Datang saja ATAU Hadir Pulang saja pada hari yang sama = 1 kehadiran
 * - Rata-rata Jam Kerja per Pekan terhubung dengan rumus Menu Statistik
 * - Print Out A4, Unduh PDF (A4 via jsPDF + AutoTable), dan Unduh DOCX (A4 asli via docx)
 * - Kop Surat Resmi 3 Kolom + Garis Ganda Bawah & Blok Tanda Tangan Resmi
 */

(function (global) {
  'use strict';

  /* ==========================================================================
   * 1. KONSTANTA RESMI INSTANSI & PENANDATANGAN
   * ========================================================================== */

  const DEFAULT_KOP = {
    baris1: 'PEMERINTAH KABUPATEN PANDEGLANG',
    baris2: 'DINAS PENDIDIKAN, KEPEMUDAAN DAN OLAHRAGA',
    baris3: 'SMP N 1 MEKARJAYA',
    alamat: 'Jln.Cibiuk KM.01 Desa Medong, Kec.Mekarjaya – Kab. Pandeglang ( 42252 )',
    logoKiri: '',  // Diambil otomatis dari Pengaturan (Logo Kab. Pandeglang)
    logoKanan: '', // Diambil otomatis dari Pengaturan (Logo SMP N 1 Mekarjaya)
    kepsekNama: 'R. Dudi Romdiansah, M.Pd',
    kepsekNip: '19701102 199702 1 001',
    wakasekNama: 'Yana Fakhriyana, S.Pd',
    wakasekNip: '19760904 200801 1 007',
    lokasiSurat: 'Mekarjaya'
  };

  const NAMA_BULAN = [
    'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni',
    'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'
  ];

  const today = new Date();
  const state = {
    containerId: 'menu-rekap',
    modePeriode: 'bulanan', // kustom | mingguan | bulanan | tahunan
    tglMulai: toISODate(new Date(today.getFullYear(), today.getMonth(), 1)),
    tglSelesai: toISODate(new Date(today.getFullYear(), today.getMonth() + 1, 0)),
    mingguValue: toISOWeekValue(today), // format "YYYY-Www"
    bulan: today.getMonth() + 1,
    tahun: today.getFullYear(),
    search: '',
    filterKategori: 'Semua', // Semua | Hadir | Sakit | Izin | Dinas Luar
    sortBy: 'nama_asc', // nama_asc | nama_desc | hadir_desc | hadir_asc | jam_desc | sakit_desc | izin_desc | dinas_desc
    rows: [],
    totals: { hadir: 0, sakit: 0, izin: 0, dinasLuar: 0, rataJamPerPekan: 0 }
  };

  /* ==========================================================================
   * 2. DATA ADAPTER & PENGATURAN AKTIF
   * ========================================================================== */

  function safeParseJSON(key, fallback = null) {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch {
      return fallback;
    }
  }

  function getGuruList() {
    if (global.AppDB && typeof global.AppDB.getGuru === 'function') {
      return global.AppDB.getGuru() || [];
    }
    if (global.AppState && Array.isArray(global.AppState.guru)) {
      return global.AppState.guru;
    }
    const keys = ['guru_data', 'data_guru', 'daftar_guru', 'guru'];
    for (const k of keys) {
      const data = safeParseJSON(k);
      if (Array.isArray(data)) return data;
    }
    return [];
  }

  function getPresensiList() {
    if (global.AppDB && typeof global.AppDB.getPresensi === 'function') {
      return global.AppDB.getPresensi() || [];
    }
    if (global.AppState && Array.isArray(global.AppState.presensi)) {
      return global.AppState.presensi;
    }
    const keys = ['presensi_data', 'data_presensi', 'absensi_guru', 'presensi'];
    for (const k of keys) {
      const data = safeParseJSON(k);
      if (Array.isArray(data)) return data;
    }
    return [];
  }

  function getActivePengaturan() {
    let cfg = {};
    if (global.AppDB && typeof global.AppDB.getPengaturan === 'function') {
      cfg = global.AppDB.getPengaturan() || {};
    } else if (global.AppState && global.AppState.pengaturan) {
      cfg = global.AppState.pengaturan;
    } else {
      const keys = ['pengaturan_sekolah', 'app_settings', 'settings', 'pengaturan'];
      for (const k of keys) {
        const data = safeParseJSON(k);
        if (data && typeof data === 'object') {
          cfg = data;
          break;
        }
      }
    }

    // Ambil logo aktif dari pengaturan atau elemen DOM logo yang sedang terpasang
    const logoKiri =
      cfg.logoPemda ||
      cfg.logo_pemda ||
      cfg.logoPandeglang ||
      cfg.logo_kabupaten ||
      cfg.logoKiri ||
      localStorage.getItem('logo_pandeglang') ||
      document.querySelector('[data-logo="pandeglang"], #logo-pandeglang')?.getAttribute('src') ||
      DEFAULT_KOP.logoKiri;

    const logoKanan =
      cfg.logoSekolah ||
      cfg.logo_sekolah ||
      cfg.logoSmp ||
      cfg.logoKanan ||
      localStorage.getItem('logo_sekolah') ||
      document.querySelector('[data-logo="sekolah"], #logo-sekolah')?.getAttribute('src') ||
      DEFAULT_KOP.logoKanan;

    return {
      ...DEFAULT_KOP,
      logoKiri,
      logoKanan,
      kepsekNama: cfg.kepsekNama || cfg.nama_kepsek || DEFAULT_KOP.kepsekNama,
      kepsekNip: cfg.kepsekNip || cfg.nip_kepsek || DEFAULT_KOP.kepsekNip,
      wakasekNama: cfg.wakasekNama || cfg.nama_wakasek || DEFAULT_KOP.wakasekNama,
      wakasekNip: cfg.wakasekNip || cfg.nip_wakasek || DEFAULT_KOP.wakasekNip
    };
  }

  /* ==========================================================================
   * 3. UTILITAS TANGGAL & PERIODE
   * ========================================================================== */

  function toISODate(d) {
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  }

  function toISOWeekValue(date) {
    const d = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
    const dayNum = d.getUTCDay() || 7;
    d.setUTCDate(d.getUTCDate() + 4 - dayNum);
    const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
    const weekNo = Math.ceil((((d - yearStart) / 86400000) + 1) / 7);
    return `${d.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`;
  }

  function getWeekDateRange(weekStr) {
    const match = /^(\d{4})-W(\d{2})$/.exec(weekStr || '');
    if (!match) {
      const now = new Date();
      return getWeekDateRange(toISOWeekValue(now));
    }
    const year = Number(match[1]);
    const week = Number(match[2]);
    const jan4 = new Date(year, 0, 4);
    const dayOfWeek = jan4.getDay() || 7; // Senin = 1, Minggu = 7
    const mondayWeek1 = new Date(jan4);
    mondayWeek1.setDate(jan4.getDate() - dayOfWeek + 1);

    const start = new Date(mondayWeek1);
    start.setDate(mondayWeek1.getDate() + (week - 1) * 7);

    const end = new Date(start);
    end.setDate(start.getDate() + 6);

    return {
      startISO: toISODate(start),
      endISO: toISODate(end),
      weekNum: week,
      year
    };
  }

  function formatTanggalLengkapIndo(isoDate) {
    if (!isoDate) return '-';
    const [y, m, d] = isoDate.split('-').map(Number);
    if (!y || !m || !d) return isoDate;
    return `${String(d).padStart(2, '0')} ${NAMA_BULAN[m - 1]} ${y}`;
  }

  function getTanggalCetakIndo() {
    const now = new Date();
    return `${now.getDate()} ${NAMA_BULAN[now.getMonth()]} ${now.getFullYear()}`;
  }

  function resolveActivePeriod() {
    let startISO = state.tglMulai;
    let endISO = state.tglSelesai;
    let label = '';

    if (state.modePeriode === 'mingguan') {
      const w = getWeekDateRange(state.mingguValue);
      startISO = w.startISO;
      endISO = w.endISO;
      label = `Pekan ke-${w.weekNum} Tahun ${w.year} (${formatTanggalLengkapIndo(startISO)} s.d. ${formatTanggalLengkapIndo(endISO)})`;
    } else if (state.modePeriode === 'bulanan') {
      const y = Number(state.tahun);
      const m = Number(state.bulan);
      startISO = toISODate(new Date(y, m - 1, 1));
      endISO = toISODate(new Date(y, m, 0));
      label = `Bulan ${NAMA_BULAN[m - 1]} ${y}`;
    } else if (state.modePeriode === 'tahunan') {
      const y = Number(state.tahun);
      startISO = `${y}-01-01`;
      endISO = `${y}-12-31`;
      label = `Tahun ${y}`;
    } else {
      if (startISO && endISO && startISO > endISO) {
        [startISO, endISO] = [endISO, startISO];
      }
      label = `${formatTanggalLengkapIndo(startISO)} s.d. ${formatTanggalLengkapIndo(endISO)}`;
    }

    const startMs = Date.parse(startISO);
    const endMs = Date.parse(endISO);
    const totalDays = Number.isNaN(startMs) || Number.isNaN(endMs)
      ? 7
      : Math.max(1, Math.floor((endMs - startMs) / 86400000) + 1);
    const totalWeeks = Math.max(1, totalDays / 7);

    return { startISO, endISO, label, totalDays, totalWeeks };
  }

  /* ==========================================================================
   * 4. RUMUS HITUNG KEHADIRAN & JAM KERJA (TERHUBUNG DENGAN MENU STATISTIK)
   * ========================================================================== */

  function parseMinutes(jamStr) {
    if (!jamStr) return null;
    const clean = String(jamStr).trim().replace('.', ':');
    const parts = clean.split(':');
    const h = Number(parts[0]);
    const m = Number(parts[1] || 0);
    if (Number.isNaN(h) || Number.isNaN(m)) return null;
    return h * 60 + m;
  }

  function normalizeLog(item) {
    const rawKat = String(item.kategori || item.status || '').trim().toLowerCase();
    const rawSub = String(item.sub_kategori || item.subKategori || item.jenis || item.tipe || '').trim().toLowerCase();

    let kategori = 'Lainnya';
    let sub = '';

    if (rawKat.includes('hadir') || rawKat === 'datang' || rawKat === 'pulang') {
      kategori = 'Hadir';
      if (rawSub.includes('datang') || rawKat.includes('datang')) sub = 'datang';
      else if (rawSub.includes('pulang') || rawKat.includes('pulang')) sub = 'pulang';
    } else if (rawKat.includes('sakit')) {
      kategori = 'Sakit';
    } else if (rawKat.includes('izin')) {
      kategori = 'Izin';
    } else if (rawKat.includes('dinas') || rawKat === 'dl') {
      kategori = 'Dinas Luar';
    }

    let tanggal = item.tanggal || item.date || '';
    let jam = item.jam || item.waktu || item.time || '';

    if ((!tanggal || !jam) && item.timestamp) {
      const dt = new Date(item.timestamp);
      if (!Number.isNaN(dt.getTime())) {
        if (!tanggal) tanggal = toISODate(dt);
        if (!jam) jam = `${String(dt.getHours()).padStart(2, '0')}:${String(dt.getMinutes()).padStart(2, '0')}`;
      }
    }

    return {
      guruId: String(item.guru_id ?? item.guruId ?? ''),
      nip: String(item.nip ?? item.nip_guru ?? '').trim(),
      nama: String(item.nama_guru ?? item.namaGuru ?? item.nama ?? '').trim(),
      kategori,
      sub,
      tanggal: String(tanggal).slice(0, 10),
      jam: String(jam).slice(0, 5),
      minutes: parseMinutes(jam)
    };
  }

  /**
   * Menghitung rata-rata jam kerja per pekan seorang guru.
   * Prioritas 1: Gunakan fungsi resmi dari Menu Statistik jika tersedia di window.
   * Prioritas 2: Gunakan rumus standar identik (pasang Datang terawal & Pulang terakhir per hari,
   *              konversi menit -> jam, dibagi jumlah pekan dalam periode).
   */
  function hitungRataJamKerjaPerPekan(guruLogs, period) {
    if (
      global.StatistikModule &&
      typeof global.StatistikModule.hitungRataJamKerjaPerPekan === 'function'
    ) {
      return Number(
        global.StatistikModule.hitungRataJamKerjaPerPekan(guruLogs, period.startISO, period.endISO)
      ) || 0;
    }

    if (typeof global.hitungRataJamKerjaPerPekan === 'function') {
      return Number(
        global.hitungRataJamKerjaPerPekan(guruLogs, period.startISO, period.endISO)
      ) || 0;
    }

    // Pengelompokan log Hadir per hari
    const perHari = new Map();
    guruLogs.forEach((log) => {
      if (log.kategori !== 'Hadir' || !log.tanggal) return;
      if (!perHari.has(log.tanggal)) {
        perHari.set(log.tanggal, { datang: [], pulang: [], semua: [] });
      }
      const bucket = perHari.get(log.tanggal);
      if (log.minutes !== null) {
        bucket.semua.push(log.minutes);
        if (log.sub === 'datang') bucket.datang.push(log.minutes);
        else if (log.sub === 'pulang') bucket.pulang.push(log.minutes);
      }
    });

    let totalMenit = 0;
    perHari.forEach((bucket) => {
      let masuk = null;
      let keluar = null;

      if (bucket.datang.length && bucket.pulang.length) {
        masuk = Math.min(...bucket.datang);
        keluar = Math.max(...bucket.pulang);
      } else if (bucket.semua.length >= 2) {
        masuk = Math.min(...bucket.semua);
        keluar = Math.max(...bucket.semua);
      }

      if (masuk !== null && keluar !== null && keluar > masuk) {
        totalMenit += (keluar - masuk);
      }
    });

    const totalJam = totalMenit / 60;
    return totalJam / period.totalWeeks;
  }

  function formatJamKerja(jamDesimal) {
    const val = Number(jamDesimal) || 0;
    const formatted = val.toFixed(1).replace('.', ',');
    return `${formatted} jam/pekan`;
  }

  function computeRekapData() {
    const period = resolveActivePeriod();
    const guruList = getGuruList();
    const rawLogs = getPresensiList()
      .map(normalizeLog)
      .filter((log) => log.tanggal && log.tanggal >= period.startISO && log.tanggal <= period.endISO);

    // Kumpulkan master guru + guru yang muncul di log presensi agar tidak ada data tertinggal
    const guruMap = new Map();
    guruList.forEach((g, idx) => {
      const key = String(g.nip || g.id || g.nama || idx).trim().toLowerCase();
      guruMap.set(key, {
        key,
        id: String(g.id ?? ''),
        nama: String(g.nama || g.nama_guru || 'Tanpa Nama').trim(),
        nip: String(g.nip || '-').trim(),
        logs: []
      });
    });

    rawLogs.forEach((log) => {
      let matched = null;
      for (const g of guruMap.values()) {
        if (
          (log.guruId && g.id && log.guruId === g.id) ||
          (log.nip && log.nip !== '-' && g.nip === log.nip) ||
          (log.nama && g.nama.toLowerCase() === log.nama.toLowerCase())
        ) {
          matched = g;
          break;
        }
      }

      if (!matched) {
        const key = String(log.nip || log.nama || Math.random()).trim().toLowerCase();
        matched = {
          key,
          id: log.guruId,
          nama: log.nama || 'Guru Tidak Terdaftar',
          nip: log.nip || '-',
          logs: []
        };
        guruMap.set(key, matched);
      }

      matched.logs.push(log);
    });

    // Hitung rekap per guru sesuai aturan presensi harian
    let rows = Array.from(guruMap.values()).map((guru) => {
      const hariHadir = new Set();
      const hariSakit = new Set();
      const hariIzin = new Set();
      const hariDinas = new Set();

      guru.logs.forEach((log) => {
        // Aturan ketat:
        // Hadir Datang + Hadir Pulang di hari yang sama -> masuk ke Set tanggal yang sama = 1 kehadiran.
        // Hadir Datang saja ATAU Hadir Pulang saja -> masuk ke Set tanggal = tetap 1 kehadiran.
        if (log.kategori === 'Hadir') hariHadir.add(log.tanggal);
        else if (log.kategori === 'Sakit') hariSakit.add(log.tanggal);
        else if (log.kategori === 'Izin') hariIzin.add(log.tanggal);
        else if (log.kategori === 'Dinas Luar') hariDinas.add(log.tanggal);
      });

      const rataJamPerPekan = hitungRataJamKerjaPerPekan(guru.logs, period);

      return {
        nama: guru.nama,
        nip: guru.nip,
        hadir: hariHadir.size,
        sakit: hariSakit.size,
        izin: hariIzin.size,
        dinasLuar: hariDinas.size,
        rataJamPerPekan
      };
    });

    // Filter Pencarian real-time
    const keyword = state.search.trim().toLowerCase();
    if (keyword) {
      rows = rows.filter(
        (r) => r.nama.toLowerCase().includes(keyword) || r.nip.toLowerCase().includes(keyword)
      );
    }

    // Filter Kategori real-time (menampilkan guru yang memiliki catatan pada kategori terpilih)
    if (state.filterKategori === 'Hadir') rows = rows.filter((r) => r.hadir > 0);
    else if (state.filterKategori === 'Sakit') rows = rows.filter((r) => r.sakit > 0);
    else if (state.filterKategori === 'Izin') rows = rows.filter((r) => r.izin > 0);
    else if (state.filterKategori === 'Dinas Luar') rows = rows.filter((r) => r.dinasLuar > 0);

    // Sortir real-time
    rows.sort((a, b) => {
      switch (state.sortBy) {
        case 'nama_desc':
          return b.nama.localeCompare(a.nama, 'id');
        case 'hadir_desc':
          return b.hadir - a.hadir || a.nama.localeCompare(b.nama, 'id');
        case 'hadir_asc':
          return a.hadir - b.hadir || a.nama.localeCompare(b.nama, 'id');
        case 'jam_desc':
          return b.rataJamPerPekan - a.rataJamPerPekan || a.nama.localeCompare(b.nama, 'id');
        case 'sakit_desc':
          return b.sakit - a.sakit || a.nama.localeCompare(b.nama, 'id');
        case 'izin_desc':
          return b.izin - a.izin || a.nama.localeCompare(b.nama, 'id');
        case 'dinas_desc':
          return b.dinasLuar - a.dinasLuar || a.nama.localeCompare(b.nama, 'id');
        case 'nama_asc':
        default:
          return a.nama.localeCompare(b.nama, 'id');
      }
    });

    const totals = rows.reduce(
      (acc, r) => {
        acc.hadir += r.hadir;
        acc.sakit += r.sakit;
        acc.izin += r.izin;
        acc.dinasLuar += r.dinasLuar;
        acc.sumJam += r.rataJamPerPekan;
        return acc;
      },
      { hadir: 0, sakit: 0, izin: 0, dinasLuar: 0, sumJam: 0 }
    );

    state.rows = rows;
    state.totals = {
      hadir: totals.hadir,
      sakit: totals.sakit,
      izin: totals.izin,
      dinasLuar: totals.dinasLuar,
      rataJamPerPekan: rows.length ? totals.sumJam / rows.length : 0
    };

    return { period, rows, totals: state.totals };
  }

  /* ==========================================================================
   * 5. HELPER GAMBAR LOGO UNTUK PRINT, PDF & DOCX
   * ========================================================================== */

  function escapeHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  async function loadLogoAsset(src) {
    if (!src) return null;

    const toBufferFromDataUrl = (dataUrl) => {
      const base64 = dataUrl.split(',')[1];
      if (!base64) return null;
      const binStr = atob(base64);
      const bytes = new Uint8Array(binStr.length);
      for (let i = 0; i < binStr.length; i++) {
        bytes[i] = binStr.charCodeAt(i);
      }
      return bytes;
    };

    // Konversi lewat canvas agar konsisten ke PNG (kompatibel penuh di jsPDF & docx)
    return new Promise((resolve) => {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => {
        try {
          const canvas = document.createElement('canvas');
          const w = img.naturalWidth || 160;
          const h = img.naturalHeight || 160;
          canvas.width = w;
          canvas.height = h;
          const ctx = canvas.getContext('2d');
          ctx.drawImage(img, 0, 0, w, h);
          const dataUrl = canvas.toDataURL('image/png');
          const bytes = toBufferFromDataUrl(dataUrl);
          resolve({ dataUrl, bytes, width: w, height: h });
        } catch {
          resolve(null);
        }
      };
      img.onerror = () => resolve(null);
      img.src = src;
    });
  }

  function fitBox(origW, origH, maxW, maxH) {
    if (!origW || !origH) return { width: maxW, height: maxH };
    const ratio = Math.min(maxW / origW, maxH / origH);
    return {
      width: Math.round(origW * ratio * 100) / 100,
      height: Math.round(origH * ratio * 100) / 100
    };
  }

  function triggerDownload(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
  }

  /* ==========================================================================
   * 6. EKSPOR 1: PRINT OUT A4 RESMI
   * ========================================================================== */

  function handlePrintOut() {
    const { period, rows, totals } = computeRekapData();
    const kop = getActivePengaturan();
    const tglCetak = getTanggalCetakIndo();

    const rowsHtml = rows.length
      ? rows
          .map(
            (r, i) => `
          <tr>
            <td class="center">${i + 1}</td>
            <td>
              <div class="nama-guru">${escapeHtml(r.nama)}</div>
              <div class="nip-guru">NIP. ${escapeHtml(r.nip)}</div>
            </td>
            <td class="center">${r.hadir}</td>
            <td class="center">${r.sakit}</td>
            <td class="center">${r.izin}</td>
            <td class="center">${r.dinasLuar}</td>
            <td class="center">${escapeHtml(formatJamKerja(r.rataJamPerPekan))}</td>
          </tr>
        `
          )
          .join('')
      : `<tr><td colspan="7" class="center" style="padding:18px;">Tidak ada data kehadiran pada periode ini.</td></tr>`;

    const printHtml = `
      <!DOCTYPE html>
      <html lang="id">
      <head>
        <meta charset="UTF-8" />
        <title>Rekap Kehadiran Guru - ${escapeHtml(period.label)}</title>
        <style>
          @page { size: A4 portrait; margin: 15mm; }
          * { box-sizing: border-box; }
          body {
            font-family: "Times New Roman", Times, serif;
            color: #000;
            margin: 0;
            padding: 0;
            font-size: 11pt;
            line-height: 1.35;
          }
          .kop-table {
            width: 100%;
            border-collapse: collapse;
            border-bottom: 4px double #000;
            margin-bottom: 14px;
            padding-bottom: 6px;
          }
          .kop-table td {
            border: none;
            vertical-align: middle;
            padding: 2px 4px 8px 4px;
          }
          .kop-logo {
            width: 74px;
            text-align: center;
          }
          .kop-logo img {
            max-width: 68px;
            max-height: 76px;
            object-fit: contain;
          }
          .kop-tengah {
            text-align: center;
          }
          .kop-baris1, .kop-baris2 {
            font-size: 12pt;
            font-weight: bold;
            letter-spacing: 0.3px;
          }
          .kop-baris3 {
            font-size: 16pt;
            font-weight: bold;
            letter-spacing: 0.6px;
            margin: 2px 0;
          }
          .kop-alamat {
            font-size: 9.5pt;
            font-style: italic;
          }
          .judul-dokumen {
            text-align: center;
            margin: 12px 0 14px 0;
          }
          .judul-dokumen h1 {
            margin: 0;
            font-size: 13pt;
            font-weight: bold;
            text-decoration: underline;
          }
          .judul-dokumen p {
            margin: 3px 0 0 0;
            font-size: 10.5pt;
          }
          table.data-table {
            width: 100%;
            border-collapse: collapse;
            font-size: 10pt;
          }
          table.data-table th, table.data-table td {
            border: 1px solid #000;
            padding: 6px 7px;
          }
          table.data-table th {
            background: #e9eef5;
            font-weight: bold;
            text-align: center;
          }
          table.data-table tfoot td {
            background: #f5f7fa;
            font-weight: bold;
          }
          .center { text-align: center; }
          .nama-guru { font-weight: bold; }
          .nip-guru { font-size: 9pt; color: #222; }
          .ttd-wrap {
            width: 100%;
            margin-top: 28px;
            page-break-inside: avoid;
          }
          .ttd-table {
            width: 100%;
            border-collapse: collapse;
            font-size: 10.5pt;
          }
          .ttd-table td {
            border: none;
            width: 50%;
            vertical-align: top;
            padding: 0 18px;
          }
          .ttd-space { height: 64px; }
          .ttd-nama {
            font-weight: bold;
            text-decoration: underline;
          }
        </style>
      </head>
      <body>
        <table class="kop-table">
          <tr>
            <td class="kop-logo">
              ${kop.logoKiri ? `<img src="${escapeHtml(kop.logoKiri)}" alt="Logo Kabupaten Pandeglang" />` : ''}
            </td>
            <td class="kop-tengah">
              <div class="kop-baris1">${escapeHtml(kop.baris1)}</div>
              <div class="kop-baris2">${escapeHtml(kop.baris2)}</div>
              <div class="kop-baris3">${escapeHtml(kop.baris3)}</div>
              <div class="kop-alamat">${escapeHtml(kop.alamat)}</div>
            </td>
            <td class="kop-logo">
              ${kop.logoKanan ? `<img src="${escapeHtml(kop.logoKanan)}" alt="Logo SMP N 1 Mekarjaya" />` : ''}
            </td>
          </tr>
        </table>

        <div class="judul-dokumen">
          <h1>REKAP KEHADIRAN GURU</h1>
          <p>Periode: ${escapeHtml(period.label)}</p>
        </div>

        <table class="data-table">
          <thead>
            <tr>
              <th style="width:36px;">No</th>
              <th>Nama Guru &amp; NIP</th>
              <th style="width:60px;">Hadir</th>
              <th style="width:55px;">Sakit</th>
              <th style="width:55px;">Izin</th>
              <th style="width:72px;">Dinas Luar</th>
              <th style="width:118px;">Rata-rata Jam Kerja / Pekan</th>
            </tr>
          </thead>
          <tbody>
            ${rowsHtml}
          </tbody>
          <tfoot>
            <tr>
              <td colspan="2" class="center">TOTAL / RATA-RATA</td>
              <td class="center">${totals.hadir}</td>
              <td class="center">${totals.sakit}</td>
              <td class="center">${totals.izin}</td>
              <td class="center">${totals.dinasLuar}</td>
              <td class="center">${escapeHtml(formatJamKerja(totals.rataJamPerPekan))}</td>
            </tr>
          </tfoot>
        </table>

        <div class="ttd-wrap">
          <table class="ttd-table">
            <tr>
              <td>
                <div>Mengetahui,</div>
                <div>Kepala Sekolah</div>
                <div class="ttd-space"></div>
                <div class="ttd-nama">${escapeHtml(kop.kepsekNama)}</div>
                <div>NIP. ${escapeHtml(kop.kepsekNip)}</div>
              </td>
              <td style="padding-left: 72px;">
                <div>${escapeHtml(kop.lokasiSurat)}, ${escapeHtml(tglCetak)}</div>
                <div>Wakasek Kurikulum</div>
                <div class="ttd-space"></div>
                <div class="ttd-nama">${escapeHtml(kop.wakasekNama)}</div>
                <div>NIP. ${escapeHtml(kop.wakasekNip)}</div>
              </td>
            </tr>
          </table>
        </div>
      </body>
      </html>
    `;

    const win = window.open('', '_blank', 'width=900,height=700');
    if (!win) {
      alert('Pop-up diblokir browser. Izinkan pop-up untuk mencetak dokumen.');
      return;
    }
    win.document.open();
    win.document.write(printHtml);
    win.document.close();

    win.onload = () => {
      setTimeout(() => {
        win.focus();
        win.print();
      }, 300);
    };
  }

  /* ==========================================================================
   * 7. EKSPOR 2: UNDUH PDF (A4 PRESISI VIA jsPDF + jspdf-autotable)
   * ========================================================================== */

  async function handleExportPDF() {
    const jsPDFCtor = global.jspdf?.jsPDF || global.jsPDF;
    if (!jsPDFCtor) {
      alert('Library jsPDF belum dimuat. Pastikan CDN jsPDF dan jspdf-autotable terpasang di index.html.');
      return;
    }

    setExportBusy('btn-export-pdf', true, 'Menyiapkan PDF...');

    try {
      const { period, rows, totals } = computeRekapData();
      const kop = getActivePengaturan();
      const tglCetak = getTanggalCetakIndo();

      const [logoKiri, logoKanan] = await Promise.all([
        loadLogoAsset(kop.logoKiri),
        loadLogoAsset(kop.logoKanan)
      ]);

      const doc = new jsPDFCtor({
        orientation: 'portrait',
        unit: 'mm',
        format: 'a4'
      });

      const pageW = 210;
      const pageH = 297;
      const marginX = 15;

      // --- KOP SURAT 3 KOLOM ---
      if (logoKiri) {
        const size = fitBox(logoKiri.width, logoKiri.height, 20, 22);
        doc.addImage(logoKiri.dataUrl, 'PNG', marginX + (20 - size.width) / 2, 12 + (22 - size.height) / 2, size.width, size.height);
      }
      if (logoKanan) {
        const size = fitBox(logoKanan.width, logoKanan.height, 20, 22);
        doc.addImage(logoKanan.dataUrl, 'PNG', pageW - marginX - 20 + (20 - size.width) / 2, 12 + (22 - size.height) / 2, size.width, size.height);
      }

      doc.setFont('times', 'bold');
      doc.setFontSize(11.5);
      doc.text(kop.baris1, pageW / 2, 16.5, { align: 'center' });
      doc.text(kop.baris2, pageW / 2, 21.5, { align: 'center' });

      doc.setFontSize(16);
      doc.text(kop.baris3, pageW / 2, 27.8, { align: 'center' });

      doc.setFont('times', 'italic');
      doc.setFontSize(9);
      doc.text(kop.alamat, pageW / 2, 32.8, { align: 'center' });

      // Garis ganda bawah kop surat
      doc.setDrawColor(0, 0, 0);
      doc.setLineWidth(0.9);
      doc.line(marginX, 36.2, pageW - marginX, 36.2);
      doc.setLineWidth(0.3);
      doc.line(marginX, 37.4, pageW - marginX, 37.4);

      // --- JUDUL DOKUMEN ---
      doc.setFont('times', 'bold');
      doc.setFontSize(13);
      doc.text('REKAP KEHADIRAN GURU', pageW / 2, 45, { align: 'center' });
      const titleW = doc.getTextWidth('REKAP KEHADIRAN GURU');
      doc.setLineWidth(0.35);
      doc.line((pageW - titleW) / 2, 46, (pageW + titleW) / 2, 46);

      doc.setFont('times', 'normal');
      doc.setFontSize(10.5);
      doc.text(`Periode: ${period.label}`, pageW / 2, 51, { align: 'center' });

      // --- TABEL REKAP ---
      const tableBody = rows.length
        ? rows.map((r, idx) => [
            String(idx + 1),
            `${r.nama}\nNIP. ${r.nip}`,
            String(r.hadir),
            String(r.sakit),
            String(r.izin),
            String(r.dinasLuar),
            formatJamKerja(r.rataJamPerPekan)
          ])
        : [['-', 'Tidak ada data kehadiran pada periode ini.', '0', '0', '0', '0', '0,0 jam/pekan']];

      doc.autoTable({
        startY: 56,
        margin: { left: marginX, right: marginX },
        theme: 'grid',
        head: [[
          'No',
          'Nama Guru & NIP',
          'Hadir',
          'Sakit',
          'Izin',
          'Dinas Luar',
          'Rata-rata Jam Kerja / Pekan'
        ]],
        body: tableBody,
        foot: [[
          { content: 'TOTAL / RATA-RATA', colSpan: 2, styles: { halign: 'center' } },
          String(totals.hadir),
          String(totals.sakit),
          String(totals.izin),
          String(totals.dinasLuar),
          formatJamKerja(totals.rataJamPerPekan)
        ]],
        styles: {
          font: 'times',
          fontSize: 9.5,
          textColor: [0, 0, 0],
          lineColor: [0, 0, 0],
          lineWidth: 0.2,
          cellPadding: 2.5,
          valign: 'middle'
        },
        headStyles: {
          fillColor: [233, 238, 245],
          textColor: [0, 0, 0],
          fontStyle: 'bold',
          halign: 'center'
        },
        footStyles: {
          fillColor: [245, 247, 250],
          textColor: [0, 0, 0],
          fontStyle: 'bold',
          halign: 'center'
        },
        columnStyles: {
          0: { halign: 'center', cellWidth: 10 },
          1: { halign: 'left', cellWidth: 'auto' },
          2: { halign: 'center', cellWidth: 16 },
          3: { halign: 'center', cellWidth: 15 },
          4: { halign: 'center', cellWidth: 15 },
          5: { halign: 'center', cellWidth: 20 },
          6: { halign: 'center', cellWidth: 34 }
        }
      });

      // --- BLOK TANDA TANGAN RESMI ---
      let sigY = (doc.lastAutoTable?.finalY || 100) + 12;
      if (sigY + 42 > pageH - 15) {
        doc.addPage();
        sigY = 22;
      }

      const leftX = marginX + 6;
      const rightX = pageW / 2 + 18;

      doc.setFont('times', 'normal');
      doc.setFontSize(10.5);

      // Kiri: Kepala Sekolah
      doc.text('Mengetahui,', leftX, sigY);
      doc.text('Kepala Sekolah', leftX, sigY + 5.5);

      // Kanan: Wakasek Kurikulum
      doc.text(`${kop.lokasiSurat}, ${tglCetak}`, rightX, sigY);
      doc.text('Wakasek Kurikulum', rightX, sigY + 5.5);

      // Nama & NIP (ruang tanda tangan ~20mm)
      const nameY = sigY + 28;
      doc.setFont('times', 'bold');
      doc.text(kop.kepsekNama, leftX, nameY);
      doc.setLineWidth(0.3);
      doc.line(leftX, nameY + 1, leftX + doc.getTextWidth(kop.kepsekNama), nameY + 1);

      doc.text(kop.wakasekNama, rightX, nameY);
      doc.line(rightX, nameY + 1, rightX + doc.getTextWidth(kop.wakasekNama), nameY + 1);

      doc.setFont('times', 'normal');
      doc.text(`NIP. ${kop.kepsekNip}`, leftX, nameY + 5.5);
      doc.text(`NIP. ${kop.wakasekNip}`, rightX, nameY + 5.5);

      const fileSlug = `${period.startISO}_sd_${period.endISO}`;
      doc.save(`Rekap_Kehadiran_Guru_${fileSlug}.pdf`);
    } catch (err) {
      console.error('Gagal membuat PDF:', err);
      alert('Terjadi kesalahan saat membuat file PDF.');
    } finally {
      setExportBusy('btn-export-pdf', false, 'Unduh PDF (A4)');
    }
  }

  /* ==========================================================================
   * 8. EKSPOR 3: UNDUH DOCX (A4 ASLI VIA LIBRARY docx)
   * ========================================================================== */

  async function handleExportDOCX() {
    const docxLib = global.docx;
    if (!docxLib) {
      alert('Library docx belum dimuat. Pastikan CDN docx@8.5.0 terpasang di index.html.');
      return;
    }

    setExportBusy('btn-export-docx', true, 'Menyiapkan DOCX...');

    try {
      const {
        Document,
        Packer,
        Paragraph,
        TextRun,
        Table,
        TableRow,
        TableCell,
        WidthType,
        AlignmentType,
        BorderStyle,
        ImageRun,
        VerticalAlign,
        TableLayoutType,
        UnderlineType,
        ShadingType
      } = docxLib;

      const { period, rows, totals } = computeRekapData();
      const kop = getActivePengaturan();
      const tglCetak = getTanggalCetakIndo();

      const [logoKiri, logoKanan] = await Promise.all([
        loadLogoAsset(kop.logoKiri),
        loadLogoAsset(kop.logoKanan)
      ]);

      // Ukuran A4 (twips): 11906 x 16838; Margin 1.5 cm (~850 twips) -> Lebar area isi = 10206 twips
      const NO_BORDER = { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' };
      const THIN_BORDER = { style: BorderStyle.SINGLE, size: 6, color: '000000' };
      const DOUBLE_BOTTOM = { style: BorderStyle.DOUBLE, size: 12, color: '000000' };

      const createLogoParagraph = (asset) => {
        if (!asset || !asset.bytes) {
          return new Paragraph({ alignment: AlignmentType.CENTER, children: [] });
        }
        const dims = fitBox(asset.width, asset.height, 68, 74);
        return new Paragraph({
          alignment: AlignmentType.CENTER,
          children: [
            new ImageRun({
              data: asset.bytes,
              type: 'png',
              transformation: { width: dims.width, height: dims.height }
            })
          ]
        });
      };

      // --- KOP SURAT 3 KOLOM + GARIS GANDA BAWAH ---
      const kopTable = new Table({
        width: { size: 10206, type: WidthType.DXA },
        layout: TableLayoutType.FIXED,
        columnWidths: [1400, 7406, 1400],
        rows: [
          new TableRow({
            children: [
              new TableCell({
                width: { size: 1400, type: WidthType.DXA },
                verticalAlign: VerticalAlign.CENTER,
                borders: { top: NO_BORDER, left: NO_BORDER, right: NO_BORDER, bottom: DOUBLE_BOTTOM },
                margins: { bottom: 120 },
                children: [createLogoParagraph(logoKiri)]
              }),
              new TableCell({
                width: { size: 7406, type: WidthType.DXA },
                verticalAlign: VerticalAlign.CENTER,
                borders: { top: NO_BORDER, left: NO_BORDER, right: NO_BORDER, bottom: DOUBLE_BOTTOM },
                margins: { bottom: 120 },
                children: [
                  new Paragraph({
                    alignment: AlignmentType.CENTER,
                    spacing: { after: 20 },
                    children: [
                      new TextRun({ text: kop.baris1, font: 'Times New Roman', size: 24, bold: true })
                    ]
                  }),
                  new Paragraph({
                    alignment: AlignmentType.CENTER,
                    spacing: { after: 40 },
                    children: [
                      new TextRun({ text: kop.baris2, font: 'Times New Roman', size: 24, bold: true })
                    ]
                  }),
                  new Paragraph({
                    alignment: AlignmentType.CENTER,
                    spacing: { after: 40 },
                    children: [
                      new TextRun({ text: kop.baris3, font: 'Times New Roman', size: 32, bold: true })
                    ]
                  }),
                  new Paragraph({
                    alignment: AlignmentType.CENTER,
                    spacing: { after: 20 },
                    children: [
                      new TextRun({ text: kop.alamat, font: 'Times New Roman', size: 18, italics: true })
                    ]
                  })
                ]
              }),
              new TableCell({
                width: { size: 1400, type: WidthType.DXA },
                verticalAlign: VerticalAlign.CENTER,
                borders: { top: NO_BORDER, left: NO_BORDER, right: NO_BORDER, bottom: DOUBLE_BOTTOM },
                margins: { bottom: 120 },
                children: [createLogoParagraph(logoKanan)]
              })
            ]
          })
        ]
      });

      // --- JUDUL DOKUMEN ---
      const titleParagraph = new Paragraph({
        alignment: AlignmentType.CENTER,
        spacing: { before: 240, after: 60 },
        children: [
          new TextRun({
            text: 'REKAP KEHADIRAN GURU',
            font: 'Times New Roman',
            size: 26,
            bold: true,
            underline: { type: UnderlineType.SINGLE }
          })
        ]
      });

      const periodParagraph = new Paragraph({
        alignment: AlignmentType.CENTER,
        spacing: { after: 220 },
        children: [
          new TextRun({
            text: `Periode: ${period.label}`,
            font: 'Times New Roman',
            size: 21
          })
        ]
      });

      // --- TABEL REKAP KEHADIRAN ---
      const colWidths = [580, 3826, 920, 860, 860, 1140, 2020]; // Total = 10206 twips
      const cellBorders = {
        top: THIN_BORDER,
        bottom: THIN_BORDER,
        left: THIN_BORDER,
        right: THIN_BORDER
      };
      const cellMargins = { top: 80, bottom: 80, left: 100, right: 100 };

      const makeCell = (text, width, opts = {}) =>
        new TableCell({
          width: { size: width, type: WidthType.DXA },
          verticalAlign: VerticalAlign.CENTER,
          borders: cellBorders,
          margins: cellMargins,
          columnSpan: opts.colSpan,
          shading: opts.fill
            ? { type: ShadingType.CLEAR, color: 'auto', fill: opts.fill }
            : undefined,
          children: Array.isArray(text)
            ? text
            : [
                new Paragraph({
                  alignment: opts.align || AlignmentType.CENTER,
                  children: [
                    new TextRun({
                      text: String(text),
                      font: 'Times New Roman',
                      size: opts.size || 20,
                      bold: Boolean(opts.bold)
                    })
                  ]
                })
              ]
        });

      const headerRow = new TableRow({
        tableHeader: true,
        cantSplit: true,
        children: [
          makeCell('No', colWidths[0], { bold: true, fill: 'E9EEF5' }),
          makeCell('Nama Guru & NIP', colWidths[1], { bold: true, fill: 'E9EEF5' }),
          makeCell('Hadir', colWidths[2], { bold: true, fill: 'E9EEF5' }),
          makeCell('Sakit', colWidths[3], { bold: true, fill: 'E9EEF5' }),
          makeCell('Izin', colWidths[4], { bold: true, fill: 'E9EEF5' }),
          makeCell('Dinas Luar', colWidths[5], { bold: true, fill: 'E9EEF5' }),
          makeCell('Rata-rata Jam Kerja / Pekan', colWidths[6], { bold: true, fill: 'E9EEF5' })
        ]
      });

      const dataRows = rows.length
        ? rows.map(
            (r, idx) =>
              new TableRow({
                cantSplit: true,
                children: [
                  makeCell(idx + 1, colWidths[0]),
                  makeCell(
                    [
                      new Paragraph({
                        alignment: AlignmentType.LEFT,
                        spacing: { after: 20 },
                        children: [
                          new TextRun({ text: r.nama, font: 'Times New Roman', size: 20, bold: true })
                        ]
                      }),
                      new Paragraph({
                        alignment: AlignmentType.LEFT,
                        children: [
                          new TextRun({ text: `NIP. ${r.nip}`, font: 'Times New Roman', size: 18 })
                        ]
                      })
                    ],
                    colWidths[1]
                  ),
                  makeCell(r.hadir, colWidths[2]),
                  makeCell(r.sakit, colWidths[3]),
                  makeCell(r.izin, colWidths[4]),
                  makeCell(r.dinasLuar, colWidths[5]),
                  makeCell(formatJamKerja(r.rataJamPerPekan), colWidths[6])
                ]
              })
          )
        : [
            new TableRow({
              children: [
                makeCell('Tidak ada data kehadiran pada periode ini.', 10206, { colSpan: 7 })
              ]
            })
          ];

      const totalRow = new TableRow({
        cantSplit: true,
        children: [
          makeCell('TOTAL / RATA-RATA', colWidths[0] + colWidths[1], {
            colSpan: 2,
            bold: true,
            fill: 'F5F7FA'
          }),
          makeCell(totals.hadir, colWidths[2], { bold: true, fill: 'F5F7FA' }),
          makeCell(totals.sakit, colWidths[3], { bold: true, fill: 'F5F7FA' }),
          makeCell(totals.izin, colWidths[4], { bold: true, fill: 'F5F7FA' }),
          makeCell(totals.dinasLuar, colWidths[5], { bold: true, fill: 'F5F7FA' }),
          makeCell(formatJamKerja(totals.rataJamPerPekan), colWidths[6], {
            bold: true,
            fill: 'F5F7FA'
          })
        ]
      });

      const rekapTable = new Table({
        width: { size: 10206, type: WidthType.DXA },
        layout: TableLayoutType.FIXED,
        columnWidths: colWidths,
        rows: [headerRow, ...dataRows, totalRow]
      });

      // --- BLOK TANDA TANGAN RESMI ---
      const noBorderAll = { top: NO_BORDER, bottom: NO_BORDER, left: NO_BORDER, right: NO_BORDER };

      const signatureTable = new Table({
        width: { size: 10206, type: WidthType.DXA },
        layout: TableLayoutType.FIXED,
        columnWidths: [5103, 5103],
        rows: [
          new TableRow({
            cantSplit: true,
            children: [
              // Kiri: Kepala Sekolah
              new TableCell({
                width: { size: 5103, type: WidthType.DXA },
                borders: noBorderAll,
                margins: { left: 360, top: 120 },
                children: [
                  new Paragraph({
                    children: [new TextRun({ text: 'Mengetahui,', font: 'Times New Roman', size: 21 })]
                  }),
                  new Paragraph({
                    spacing: { after: 960 },
                    children: [new TextRun({ text: 'Kepala Sekolah', font: 'Times New Roman', size: 21 })]
                  }),
                  new Paragraph({
                    children: [
                      new TextRun({
                        text: kop.kepsekNama,
                        font: 'Times New Roman',
                        size: 21,
                        bold: true,
                        underline: { type: UnderlineType.SINGLE }
                      })
                    ]
                  }),
                  new Paragraph({
                    children: [
                      new TextRun({ text: `NIP. ${kop.kepsekNip}`, font: 'Times New Roman', size: 21 })
                    ]
                  })
                ]
              }),
              // Kanan: Wakasek Kurikulum
              new TableCell({
                width: { size: 5103, type: WidthType.DXA },
                borders: noBorderAll,
                margins: { left: 1050, top: 120 },
                children: [
                  new Paragraph({
                    children: [
                      new TextRun({
                        text: `${kop.lokasiSurat}, ${tglCetak}`,
                        font: 'Times New Roman',
                        size: 21
                      })
                    ]
                  }),
                  new Paragraph({
                    spacing: { after: 960 },
                    children: [new TextRun({ text: 'Wakasek Kurikulum', font: 'Times New Roman', size: 21 })]
                  }),
                  new Paragraph({
                    children: [
                      new TextRun({
                        text: kop.wakasekNama,
                        font: 'Times New Roman',
                        size: 21,
                        bold: true,
                        underline: { type: UnderlineType.SINGLE }
                      })
                    ]
                  }),
                  new Paragraph({
                    children: [
                      new TextRun({ text: `NIP. ${kop.wakasekNip}`, font: 'Times New Roman', size: 21 })
                    ]
                  })
                ]
              })
            ]
          })
        ]
      });

      const doc = new Document({
        sections: [
          {
            properties: {
              page: {
                size: { width: 11906, height: 16838 }, // A4 Portrait presisi (twips)
                margin: { top: 850, bottom: 850, left: 850, right: 850 } // ~1.5 cm
              }
            },
            children: [
              kopTable,
              titleParagraph,
              periodParagraph,
              rekapTable,
              new Paragraph({ spacing: { before: 320 }, children: [] }),
              signatureTable
            ]
          }
        ]
      });

      const blob = await Packer.toBlob(doc);
      const fileSlug = `${period.startISO}_sd_${period.endISO}`;
      triggerDownload(blob, `Rekap_Kehadiran_Guru_${fileSlug}.docx`);
    } catch (err) {
      console.error('Gagal membuat DOCX:', err);
      alert('Terjadi kesalahan saat membuat file DOCX.');
    } finally {
      setExportBusy('btn-export-docx', false, 'Unduh DOCX (A4)');
    }
  }

  function setExportBusy(btnId, busy, label) {
    const btn = document.getElementById(btnId);
    if (!btn) return;
    btn.disabled = busy;
    btn.textContent = label;
    btn.classList.toggle('opacity-60', busy);
    btn.classList.toggle('cursor-wait', busy);
  }

  /* ==========================================================================
   * 9. RENDER ANTARMUKA MENU REKAP
   * ========================================================================== */

  function getYearOptionsHtml() {
    const curr = new Date().getFullYear();
    const years = [];
    for (let y = curr + 1; y >= curr - 5; y--) years.push(y);
    return years
      .map((y) => `<option value="${y}" ${y === Number(state.tahun) ? 'selected' : ''}>${y}</option>`)
      .join('');
  }

  function renderPeriodControls() {
    const host = document.getElementById('rekap-period-inputs');
    if (!host) return;

    if (state.modePeriode === 'kustom') {
      host.innerHTML = `
        <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label for="rekap-tgl-mulai" class="block text-xs font-semibold text-slate-500 mb-1">Tanggal Mulai</label>
            <input id="rekap-tgl-mulai" type="date" value="${escapeHtml(state.tglMulai)}"
              class="w-full px-3 py-2 text-sm rounded-xl border border-slate-300 focus:ring-2 focus:ring-blue-500 outline-none" />
          </div>
          <div>
            <label for="rekap-tgl-selesai" class="block text-xs font-semibold text-slate-500 mb-1">Tanggal Selesai</label>
            <input id="rekap-tgl-selesai" type="date" value="${escapeHtml(state.tglSelesai)}"
              class="w-full px-3 py-2 text-sm rounded-xl border border-slate-300 focus:ring-2 focus:ring-blue-500 outline-none" />
          </div>
        </div>
      `;
      host.querySelector('#rekap-tgl-mulai')?.addEventListener('change', (e) => {
        state.tglMulai = e.target.value;
        renderTableAndStats();
      });
      host.querySelector('#rekap-tgl-selesai')?.addEventListener('change', (e) => {
        state.tglSelesai = e.target.value;
        renderTableAndStats();
      });
    } else if (state.modePeriode === 'mingguan') {
      host.innerHTML = `
        <div>
          <label for="rekap-minggu" class="block text-xs font-semibold text-slate-500 mb-1">Pilih Pekan / Minggu</label>
          <input id="rekap-minggu" type="week" value="${escapeHtml(state.mingguValue)}"
            class="w-full sm:w-64 px-3 py-2 text-sm rounded-xl border border-slate-300 focus:ring-2 focus:ring-blue-500 outline-none" />
        </div>
      `;
      host.querySelector('#rekap-minggu')?.addEventListener('change', (e) => {
        if (e.target.value) {
          state.mingguValue = e.target.value;
          renderTableAndStats();
        }
      });
    } else if (state.modePeriode === 'bulanan') {
      host.innerHTML = `
        <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label for="rekap-bulan" class="block text-xs font-semibold text-slate-500 mb-1">Bulan</label>
            <select id="rekap-bulan"
              class="w-full px-3 py-2 text-sm rounded-xl border border-slate-300 bg-white focus:ring-2 focus:ring-blue-500 outline-none">
              ${NAMA_BULAN.map(
                (nama, idx) =>
                  `<option value="${idx + 1}" ${idx + 1 === Number(state.bulan) ? 'selected' : ''}>${nama}</option>`
              ).join('')}
            </select>
          </div>
          <div>
            <label for="rekap-tahun" class="block text-xs font-semibold text-slate-500 mb-1">Tahun</label>
            <select id="rekap-tahun"
              class="w-full px-3 py-2 text-sm rounded-xl border border-slate-300 bg-white focus:ring-2 focus:ring-blue-500 outline-none">
              ${getYearOptionsHtml()}
            </select>
          </div>
        </div>
      `;
      host.querySelector('#rekap-bulan')?.addEventListener('change', (e) => {
        state.bulan = Number(e.target.value);
        renderTableAndStats();
      });
      host.querySelector('#rekap-tahun')?.addEventListener('change', (e) => {
        state.tahun = Number(e.target.value);
        renderTableAndStats();
      });
    } else {
      host.innerHTML = `
        <div>
          <label for="rekap-tahun-only" class="block text-xs font-semibold text-slate-500 mb-1">Pilih Tahun</label>
          <select id="rekap-tahun-only"
            class="w-full sm:w-48 px-3 py-2 text-sm rounded-xl border border-slate-300 bg-white focus:ring-2 focus:ring-blue-500 outline-none">
            ${getYearOptionsHtml()}
          </select>
        </div>
      `;
      host.querySelector('#rekap-tahun-only')?.addEventListener('change', (e) => {
        state.tahun = Number(e.target.value);
        renderTableAndStats();
      });
    }
  }

  function renderTableAndStats() {
    const { period, rows, totals } = computeRekapData();

    const periodBadge = document.getElementById('rekap-period-label');
    if (periodBadge) periodBadge.textContent = `Periode: ${period.label}`;

    // Kartu Ringkasan
    const kpiEl = document.getElementById('rekap-kpi-cards');
    if (kpiEl) {
      kpiEl.innerHTML = `
        <div class="bg-emerald-50 border border-emerald-200 rounded-2xl p-3.5">
          <p class="text-xs font-semibold text-emerald-700">Total Kehadiran</p>
          <p class="text-2xl font-bold text-emerald-900 mt-1">${totals.hadir}</p>
        </div>
        <div class="bg-rose-50 border border-rose-200 rounded-2xl p-3.5">
          <p class="text-xs font-semibold text-rose-700">Total Sakit</p>
          <p class="text-2xl font-bold text-rose-900 mt-1">${totals.sakit}</p>
        </div>
        <div class="bg-amber-50 border border-amber-200 rounded-2xl p-3.5">
          <p class="text-xs font-semibold text-amber-700">Total Izin</p>
          <p class="text-2xl font-bold text-amber-900 mt-1">${totals.izin}</p>
        </div>
        <div class="bg-indigo-50 border border-indigo-200 rounded-2xl p-3.5">
          <p class="text-xs font-semibold text-indigo-700">Total Dinas Luar</p>
          <p class="text-2xl font-bold text-indigo-900 mt-1">${totals.dinasLuar}</p>
        </div>
        <div class="bg-blue-50 border border-blue-200 rounded-2xl p-3.5">
          <p class="text-xs font-semibold text-blue-700">Rata-rata Jam / Pekan</p>
          <p class="text-xl font-bold text-blue-900 mt-1">${escapeHtml(formatJamKerja(totals.rataJamPerPekan))}</p>
        </div>
      `;
    }

    // Tabel Rekap
    const tbody = document.getElementById('rekap-table-body');
    const tfoot = document.getElementById('rekap-table-foot');
    if (!tbody || !tfoot) return;

    if (!rows.length) {
      tbody.innerHTML = `
        <tr>
          <td colspan="7" class="px-4 py-10 text-center text-sm text-slate-500">
            Tidak ditemukan data rekap kehadiran untuk filter atau periode yang dipilih.
          </td>
        </tr>
      `;
    } else {
      tbody.innerHTML = rows
        .map(
          (r, idx) => `
          <tr class="hover:bg-slate-50/90 transition">
            <td class="px-3.5 py-3 text-center text-sm font-medium text-slate-500">${idx + 1}</td>
            <td class="px-3.5 py-3">
              <div class="text-sm font-bold text-slate-800">${escapeHtml(r.nama)}</div>
              <div class="text-xs font-mono text-slate-500">NIP. ${escapeHtml(r.nip)}</div>
            </td>
            <td class="px-3.5 py-3 text-center">
              <span class="inline-flex min-w-[32px] justify-center px-2 py-0.5 rounded-full text-xs font-bold bg-emerald-100 text-emerald-800">
                ${r.hadir}
              </span>
            </td>
            <td class="px-3.5 py-3 text-center">
              <span class="inline-flex min-w-[32px] justify-center px-2 py-0.5 rounded-full text-xs font-bold ${
                r.sakit > 0 ? 'bg-rose-100 text-rose-800' : 'bg-slate-100 text-slate-500'
              }">${r.sakit}</span>
            </td>
            <td class="px-3.5 py-3 text-center">
              <span class="inline-flex min-w-[32px] justify-center px-2 py-0.5 rounded-full text-xs font-bold ${
                r.izin > 0 ? 'bg-amber-100 text-amber-800' : 'bg-slate-100 text-slate-500'
              }">${r.izin}</span>
            </td>
            <td class="px-3.5 py-3 text-center">
              <span class="inline-flex min-w-[32px] justify-center px-2 py-0.5 rounded-full text-xs font-bold ${
                r.dinasLuar > 0 ? 'bg-indigo-100 text-indigo-800' : 'bg-slate-100 text-slate-500'
              }">${r.dinasLuar}</span>
            </td>
            <td class="px-3.5 py-3 text-center text-sm font-semibold text-blue-700 whitespace-nowrap">
              ${escapeHtml(formatJamKerja(r.rataJamPerPekan))}
            </td>
          </tr>
        `
        )
        .join('');
    }

    tfoot.innerHTML = `
      <tr class="bg-slate-100 font-bold text-slate-800 border-t-2 border-slate-300">
        <td colspan="2" class="px-3.5 py-3 text-center text-xs sm:text-sm uppercase tracking-wide">
          Total / Rata-rata (${rows.length} Guru)
        </td>
        <td class="px-3.5 py-3 text-center text-sm">${totals.hadir}</td>
        <td class="px-3.5 py-3 text-center text-sm">${totals.sakit}</td>
        <td class="px-3.5 py-3 text-center text-sm">${totals.izin}</td>
        <td class="px-3.5 py-3 text-center text-sm">${totals.dinasLuar}</td>
        <td class="px-3.5 py-3 text-center text-sm text-blue-800 whitespace-nowrap">
          ${escapeHtml(formatJamKerja(totals.rataJamPerPekan))}
        </td>
      </tr>
    `;
  }

  function renderShell(container) {
    container.innerHTML = `
      <div class="space-y-5">
        <!-- Header & Tombol Ekspor -->
        <div class="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
          <div>
            <h2 class="text-xl sm:text-2xl font-bold text-slate-800">Rekap Kehadiran Guru</h2>
            <p id="rekap-period-label" class="text-sm font-medium text-blue-700 mt-0.5"></p>
          </div>

          <div class="flex flex-wrap items-center gap-2">
            <button
              id="btn-print-rekap"
              type="button"
              class="px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-900 text-white text-xs sm:text-sm font-semibold shadow-sm transition"
            >
              Print Out
            </button>
            <button
              id="btn-export-pdf"
              type="button"
              class="px-3.5 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs sm:text-sm font-semibold shadow-sm transition"
            >
              Unduh PDF (A4)
            </button>
            <button
              id="btn-export-docx"
              type="button"
              class="px-3.5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs sm:text-sm font-semibold shadow-sm transition"
            >
              Unduh DOCX (A4)
            </button>
          </div>
        </div>

        <!-- Panel Filter Periode, Pencarian, Kategori & Sortir -->
        <div class="bg-white rounded-2xl border border-slate-200 shadow-sm p-4 space-y-4">
          <!-- Tab Mode Periode -->
          <div class="flex flex-wrap items-center gap-2">
            ${[
              { id: 'kustom', label: 'Rentang Kustom' },
              { id: 'mingguan', label: 'Mingguan' },
              { id: 'bulanan', label: 'Bulanan' },
              { id: 'tahunan', label: 'Tahunan' }
            ]
              .map(
                (tab) => `
                <button
                  type="button"
                  data-periode-mode="${tab.id}"
                  class="px-3.5 py-1.5 rounded-xl text-xs sm:text-sm font-semibold border transition ${
                    state.modePeriode === tab.id
                      ? 'bg-blue-600 text-white border-blue-600 shadow-sm'
                      : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                  }"
                >${tab.label}</button>`
              )
              .join('')}
          </div>

          <!-- Input Periode Dinamis -->
          <div id="rekap-period-inputs"></div>

          <!-- Pencarian, Kategori & Sortir Real-Time -->
          <div class="grid grid-cols-1 md:grid-cols-12 gap-3 pt-3 border-t border-slate-100">
            <div class="md:col-span-5">
              <label for="rekap-search" class="block text-xs font-semibold text-slate-500 mb-1">Cari Nama Guru / NIP</label>
              <input
                id="rekap-search"
                type="text"
                value="${escapeHtml(state.search)}"
                placeholder="Ketik nama guru atau NIP..."
                class="w-full px-3.5 py-2 text-sm rounded-xl border border-slate-300 focus:ring-2 focus:ring-blue-500 outline-none"
              />
            </div>

            <div class="md:col-span-3">
              <label for="rekap-filter-kat" class="block text-xs font-semibold text-slate-500 mb-1">Filter Kategori</label>
              <select
                id="rekap-filter-kat"
                class="w-full px-3 py-2 text-sm rounded-xl border border-slate-300 bg-white focus:ring-2 focus:ring-blue-500 outline-none"
              >
                <option value="Semua">Semua Kategori</option>
                <option value="Hadir">Memiliki Kehadiran (Hadir)</option>
                <option value="Sakit">Memiliki Catatan Sakit</option>
                <option value="Izin">Memiliki Catatan Izin</option>
                <option value="Dinas Luar">Memiliki Dinas Luar</option>
              </select>
            </div>

            <div class="md:col-span-4">
              <label for="rekap-sort" class="block text-xs font-semibold text-slate-500 mb-1">Urutkan Tabel</label>
              <select
                id="rekap-sort"
                class="w-full px-3 py-2 text-sm rounded-xl border border-slate-300 bg-white focus:ring-2 focus:ring-blue-500 outline-none"
              >
                <option value="nama_asc">Nama Guru (A - Z)</option>
                <option value="nama_desc">Nama Guru (Z - A)</option>
                <option value="hadir_desc">Hadir Terbanyak</option>
                <option value="hadir_asc">Hadir Tersedikit</option>
                <option value="jam_desc">Rata-rata Jam Kerja Tertinggi</option>
                <option value="sakit_desc">Sakit Terbanyak</option>
                <option value="izin_desc">Izin Terbanyak</option>
                <option value="dinas_desc">Dinas Luar Terbanyak</option>
              </select>
            </div>
          </div>
        </div>

        <!-- Kartu Ringkasan -->
        <div id="rekap-kpi-cards" class="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3"></div>

        <!-- Tabel Rekap Kehadiran -->
        <div class="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
          <div class="overflow-x-auto">
            <table class="min-w-full divide-y divide-slate-200">
              <thead class="bg-slate-50">
                <tr>
                  <th class="px-3.5 py-3 text-center text-xs font-bold uppercase tracking-wider text-slate-600 w-12">No</th>
                  <th class="px-3.5 py-3 text-left text-xs font-bold uppercase tracking-wider text-slate-600">Nama Guru &amp; NIP</th>
                  <th class="px-3.5 py-3 text-center text-xs font-bold uppercase tracking-wider text-slate-600">Hadir</th>
                  <th class="px-3.5 py-3 text-center text-xs font-bold uppercase tracking-wider text-slate-600">Sakit</th>
                  <th class="px-3.5 py-3 text-center text-xs font-bold uppercase tracking-wider text-slate-600">Izin</th>
                  <th class="px-3.5 py-3 text-center text-xs font-bold uppercase tracking-wider text-slate-600">Dinas Luar</th>
                  <th class="px-3.5 py-3 text-center text-xs font-bold uppercase tracking-wider text-slate-600">Rata-rata Jam Kerja / Pekan</th>
                </tr>
              </thead>
              <tbody id="rekap-table-body" class="divide-y divide-slate-100"></tbody>
              <tfoot id="rekap-table-foot"></tfoot>
            </table>
          </div>
        </div>
      </div>
    `;

    // Sinkronkan nilai select awal
    const filterKatEl = container.querySelector('#rekap-filter-kat');
    const sortEl = container.querySelector('#rekap-sort');
    if (filterKatEl) filterKatEl.value = state.filterKategori;
    if (sortEl) sortEl.value = state.sortBy;

    // Bind tab mode periode
    container.querySelectorAll('[data-periode-mode]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.modePeriode = btn.getAttribute('data-periode-mode') || 'bulanan';
        container.querySelectorAll('[data-periode-mode]').forEach((b) => {
          const active = b.getAttribute('data-periode-mode') === state.modePeriode;
          b.className = `px-3.5 py-1.5 rounded-xl text-xs sm:text-sm font-semibold border transition ${
            active
              ? 'bg-blue-600 text-white border-blue-600 shadow-sm'
              : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
          }`;
        });
        renderPeriodControls();
        renderTableAndStats();
      });
    });

    // Bind pencarian, filter, sortir real-time
    container.querySelector('#rekap-search')?.addEventListener('input', (e) => {
      state.search = e.target.value;
      renderTableAndStats();
    });
    filterKatEl?.addEventListener('change', (e) => {
      state.filterKategori = e.target.value;
      renderTableAndStats();
    });
    sortEl?.addEventListener('change', (e) => {
      state.sortBy = e.target.value;
      renderTableAndStats();
    });

    // Bind tombol ekspor & cetak
    container.querySelector('#btn-print-rekap')?.addEventListener('click', handlePrintOut);
    container.querySelector('#btn-export-pdf')?.addEventListener('click', handleExportPDF);
    container.querySelector('#btn-export-docx')?.addEventListener('click', handleExportDOCX);

    renderPeriodControls();
  }

  /* ==========================================================================
   * 10. API PUBLIK MODUL
   * ========================================================================== */

  const RekapModule = {
    init(containerId = 'menu-rekap') {
      state.containerId = containerId;
      const container = document.getElementById(containerId);
      if (!container) return;
      renderShell(container);
      renderTableAndStats();
    },

    refresh() {
      const container = document.getElementById(state.containerId);
      if (!container) return;
      if (!container.querySelector('#rekap-table-body')) {
        renderShell(container);
      }
      renderTableAndStats();
    },

    exportPDF: handleExportPDF,
    exportDOCX: handleExportDOCX,
    print: handlePrintOut
  };

  global.RekapModule = RekapModule;
})(window);