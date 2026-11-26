/**
 * ============================================================================
 * MENU 2: PRESENSI GURU (js/presensi.js)
 * Terhubung penuh dengan index.html & js/sync.js (Tahap 2)
 * ============================================================================
 */
(function (global) {
  'use strict';

  const DEFAULT_RADIUS_METER = 500;
  const MIN_WORDS_DL_PULANG = 30;
  const JPEG_QUALITY = 0.75;
  const CROP_WIDTH = 540;   // Rasio 3:4 portrait (540 x 720 -> ~60-100KB di q=0.75)
  const CROP_HEIGHT = 720;
  const FALLBACK_DB_NAME = 'PresensiGuruDB';
  const FALLBACK_DB_VERSION = 1;
  const FALLBACK_QUEUE_STORE = 'antrean_presensi';
  const LOCAL_LOG_PREFIX = 'presensi_daily_log_';

  // ==========================================================================
  // 1. UTILITAS: WAKTU WIB, SANITASI DESIMAL, HAVERSINE, AUDIO, KATA
  // ==========================================================================

  function getWibNow(date = new Date()) {
    const idParts = new Intl.DateTimeFormat('id-ID', {
      timeZone: 'Asia/Jakarta',
      weekday: 'long',
      day: '2-digit',
      month: 'long',
      year: 'numeric'
    }).formatToParts(date);

    const idMap = {};
    idParts.forEach((p) => { idMap[p.type] = p.value; });

    const isoParts = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Jakarta',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false
    }).formatToParts(date);

    const isoMap = {};
    isoParts.forEach((p) => { isoMap[p.type] = p.value; });

    const hh = isoMap.hour === '24' ? '00' : isoMap.hour;
    const tanggalISO = `${isoMap.year}-${isoMap.month}-${isoMap.day}`;
    const jamHMS = `${hh}:${isoMap.minute}:${isoMap.second}`;

    return {
      tanggalDisplay: `${idMap.weekday}, ${idMap.day} ${idMap.month} ${idMap.year}`,
      jamDisplay: `${jamHMS} WIB`,
      tanggalISO,
      waktuWIB: `${tanggalISO} ${jamHMS}`
    };
  }

  /**
   * Sanitasi angka desimal (mengubah koma menjadi titik agar konsisten dengan format Admin)
   */
  function sanitizeDecimal(value) {
    if (value === null || value === undefined || value === '') return NaN;
    const cleaned = String(value).trim().replace(',', '.');
    const parsed = parseFloat(cleaned);
    return Number.isFinite(parsed) ? parsed : NaN;
  }

  function formatCoord6(value) {
    const num = sanitizeDecimal(value);
    return Number.isFinite(num) ? num.toFixed(6) : '-';
  }

  /**
   * Rumus Haversine (hasil dalam meter, dibulatkan ke integer terdekat)
   */
  function hitungJarakHaversine(lat1, lon1, lat2, lon2) {
    const la1 = sanitizeDecimal(lat1);
    const lo1 = sanitizeDecimal(lon1);
    const la2 = sanitizeDecimal(lat2);
    const lo2 = sanitizeDecimal(lon2);

    if ([la1, lo1, la2, lo2].some((n) => !Number.isFinite(n))) {
      return null;
    }

    const R = 6371000; // Radius bumi dalam meter
    const toRad = (deg) => (deg * Math.PI) / 180;
    const dLat = toRad(la2 - la1);
    const dLon = toRad(lo2 - lo1);

    const a =
      Math.sin(dLat / 2) * Math.sin(dLat / 2) +
      Math.cos(toRad(la1)) * Math.cos(toRad(la2)) *
      Math.sin(dLon / 2) * Math.sin(dLon / 2);

    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    return Math.round(R * c);
  }

  function hitungJumlahKata(text) {
    const trimmed = String(text || '').trim();
    if (!trimmed) return 0;
    return trimmed.split(/\s+/).filter(Boolean).length;
  }

  function estimateBase64KB(dataUrl) {
    if (!dataUrl) return 0;
    const base64 = dataUrl.split(',')[1] || '';
    const bytes = Math.floor((base64.length * 3) / 4);
    return Math.round(bytes / 1024);
  }

  function escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  /**
   * Efek suara peringatan berbasis Web Audio API (bekerja 100% offline tanpa file MP3)
   */
  function playWarningSound() {
    try {
      const AudioCtx = global.AudioContext || global.webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      const now = ctx.currentTime;

      const beep = (startOffset, freq, duration) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(freq, now + startOffset);
        gain.gain.setValueAtTime(0.001, now + startOffset);
        gain.gain.exponentialRampToValueAtTime(0.25, now + startOffset + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.001, now + startOffset + duration);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now + startOffset);
        osc.stop(now + startOffset + duration + 0.02);
      };

      // Pola 3 nada peringatan tegas
      beep(0.0, 880, 0.16);
      beep(0.2, 660, 0.16);
      beep(0.4, 880, 0.24);

      setTimeout(() => {
        if (ctx.state !== 'closed') ctx.close().catch(() => {});
      }, 900);
    } catch (_) {
      // Abaikan jika audio diblokir oleh kebijakan browser
    }
  }

  function buildJenisKey(kategori, subKategori) {
    const k = String(kategori || '').trim().toUpperCase().replace(/\s+/g, '_');
    const s = String(subKategori || '').trim().toUpperCase().replace(/\s+/g, '_');
    if (k === 'HADIR' || k === 'DINAS_LUAR') {
      return `${k}_${s}`; // HADIR_DATANG, HADIR_PULANG, DINAS_LUAR_DATANG, DINAS_LUAR_PULANG
    }
    return k; // SAKIT, IZIN
  }

  function formatJenisLabel(jenisKey) {
    const labels = {
      HADIR_DATANG: 'Hadir (Datang)',
      HADIR_PULANG: 'Hadir (Pulang)',
      SAKIT: 'Sakit',
      IZIN: 'Izin',
      DINAS_LUAR_DATANG: 'Dinas Luar (Datang)',
      DINAS_LUAR_PULANG: 'Dinas Luar (Pulang)'
    };
    return labels[jenisKey] || jenisKey;
  }

  // ==========================================================================
  // 2. ADAPTER INTEGRASI DENGAN js/sync.js & FALLBACK INDEXEDDB
  // ==========================================================================

  const SyncBridge = {
    getSyncEngine() {
      return global.SyncManager || global.AppSync || global.SyncService || null;
    },

    async getDaftarGuru() {
      const sync = this.getSyncEngine();
      try {
        if (sync) {
          if (typeof sync.getGuruList === 'function') {
            const list = await sync.getGuruList();
            if (Array.isArray(list) && list.length) return this.normalizeGuruList(list);
          }
          if (typeof sync.getMasterData === 'function') {
            const master = await sync.getMasterData();
            if (master && Array.isArray(master.guru)) return this.normalizeGuruList(master.guru);
          }
          if (Array.isArray(sync.daftarGuru)) return this.normalizeGuruList(sync.daftarGuru);
        }
      } catch (err) {
        console.warn('[Presensi] Gagal baca daftar guru dari SyncManager:', err);
      }

      // Fallback localStorage dari cache Tahap 2
      const keys = ['sync_guru_list', 'daftar_guru', 'presensi_master_guru', 'guruList'];
      for (const key of keys) {
        try {
          const raw = localStorage.getItem(key);
          if (raw) {
            const parsed = JSON.parse(raw);
            if (Array.isArray(parsed) && parsed.length) return this.normalizeGuruList(parsed);
          }
        } catch (_) {}
      }
      return [];
    },

    normalizeGuruList(list) {
      return list
        .map((item, idx) => ({
          id: String(item.id || item.nip || item.kode || `G-${idx + 1}`),
          nama: String(item.nama || item.nama_guru || item.name || '').trim(),
          nip: String(item.nip || item.nuptk || '-').trim(),
          jabatan: String(item.jabatan || '').trim()
        }))
        .filter((g) => g.nama.length > 0)
        .sort((a, b) => a.nama.localeCompare(b.nama, 'id'));
    },

    async getSchoolLocation() {
      const sync = this.getSyncEngine();
      let cfg = null;

      try {
        if (sync) {
          if (typeof sync.getSchoolConfig === 'function') cfg = await sync.getSchoolConfig();
          else if (typeof sync.getConfig === 'function') cfg = await sync.getConfig();
          else if (typeof sync.getMasterData === 'function') {
            const m = await sync.getMasterData();
            cfg = m && (m.sekolah || m.config || m.lokasi);
          } else if (sync.schoolConfig || sync.config) {
            cfg = sync.schoolConfig || sync.config;
          }
        }
      } catch (err) {
        console.warn('[Presensi] Gagal baca lokasi sekolah dari SyncManager:', err);
      }

      if (!cfg) {
        const keys = ['sync_school_config', 'lokasi_sekolah', 'admin_config', 'presensi_config'];
        for (const key of keys) {
          try {
            const raw = localStorage.getItem(key);
            if (raw) {
              cfg = JSON.parse(raw);
              break;
            }
          } catch (_) {}
        }
      }

      const lat = sanitizeDecimal(cfg && (cfg.lat ?? cfg.latitude ?? cfg.lokasi_lat));
      const lng = sanitizeDecimal(cfg && (cfg.lng ?? cfg.lon ?? cfg.longitude ?? cfg.lokasi_lng));
      const radiusRaw = sanitizeDecimal(cfg && (cfg.radius ?? cfg.radius_meter ?? cfg.max_radius));

      return {
        nama: (cfg && (cfg.nama_sekolah || cfg.nama)) || 'Titik Pusat Sekolah',
        lat,
        lng,
        radius: Number.isFinite(radiusRaw) && radiusRaw > 0 ? radiusRaw : DEFAULT_RADIUS_METER
      };
    },

    async openFallbackDB() {
      return new Promise((resolve, reject) => {
        const req = indexedDB.open(FALLBACK_DB_NAME, FALLBACK_DB_VERSION);
        req.onupgradeneeded = (e) => {
          const db = e.target.result;
          if (!db.objectStoreNames.contains(FALLBACK_QUEUE_STORE)) {
            const store = db.createObjectStore(FALLBACK_QUEUE_STORE, { keyPath: 'local_id' });
            store.createIndex('tanggal', 'tanggal', { unique: false });
            store.createIndex('unique_key', 'unique_key', { unique: false });
          }
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
    },

    async enqueueOffline(payload) {
      const sync = this.getSyncEngine();

      // Prioritaskan API antrean milik js/sync.js (Tahap 2)
      if (sync) {
        if (typeof sync.enqueuePresensi === 'function') {
          await sync.enqueuePresensi(payload);
          return true;
        }
        if (typeof sync.addToQueue === 'function') {
          await sync.addToQueue(payload);
          return true;
        }
        if (typeof sync.saveOffline === 'function') {
          await sync.saveOffline(payload);
          return true;
        }
      }

      // Fallback langsung ke IndexedDB jika method spesifik belum terdaftar
      const db = await this.openFallbackDB();
      await new Promise((resolve, reject) => {
        const tx = db.transaction(FALLBACK_QUEUE_STORE, 'readwrite');
        tx.objectStore(FALLBACK_QUEUE_STORE).put(payload);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
      db.close();

      global.dispatchEvent(new CustomEvent('presensi:queued', { detail: payload }));
      return true;
    },

    async getOfflineQueueByDate(tanggalISO) {
      const sync = this.getSyncEngine();
      try {
        if (sync) {
          if (typeof sync.getQueue === 'function') {
            const all = await sync.getQueue();
            if (Array.isArray(all)) return all.filter((x) => x.tanggal === tanggalISO);
          }
          if (typeof sync.getPendingQueue === 'function') {
            const all = await sync.getPendingQueue();
            if (Array.isArray(all)) return all.filter((x) => x.tanggal === tanggalISO);
          }
        }
      } catch (_) {}

      try {
        const db = await this.openFallbackDB();
        const items = await new Promise((resolve, reject) => {
          const tx = db.transaction(FALLBACK_QUEUE_STORE, 'readonly');
          const req = tx.objectStore(FALLBACK_QUEUE_STORE).getAll();
          req.onsuccess = () => resolve(req.result || []);
          req.onerror = () => reject(req.error);
        });
        db.close();
        return items.filter((x) => x.tanggal === tanggalISO);
      } catch (_) {
        return [];
      }
    },

    async getSyncedRecordsByDate(tanggalISO) {
      const sync = this.getSyncEngine();
      try {
        if (sync && typeof sync.getPresensiByDate === 'function') {
          const rows = await sync.getPresensiByDate(tanggalISO);
          if (Array.isArray(rows)) return rows;
        }
        if (sync && typeof sync.getLocalPresensi === 'function') {
          const rows = await sync.getLocalPresensi(tanggalISO);
          if (Array.isArray(rows)) return rows;
        }
      } catch (_) {}
      return [];
    },

    getDailyLocalLog(tanggalISO) {
      try {
        const raw = localStorage.getItem(LOCAL_LOG_PREFIX + tanggalISO);
        return raw ? JSON.parse(raw) : [];
      } catch (_) {
        return [];
      }
    },

    saveDailyLocalLog(tanggalISO, entry) {
      const logs = this.getDailyLocalLog(tanggalISO);
      const exists = logs.some((x) => x.unique_key === entry.unique_key);
      if (!exists) {
        logs.push({
          unique_key: entry.unique_key,
          guru_id: entry.guru_id,
          nip: entry.nip,
          jenis_key: entry.jenis_key,
          waktu_wib: entry.waktu_wib,
          status: entry.sync_status || 'synced'
        });
        try {
          localStorage.setItem(LOCAL_LOG_PREFIX + tanggalISO, JSON.stringify(logs));
        } catch (_) {}
      }
    },

    /**
     * Cek anti-duplikasi harian di sisi LOKAL (cache harian + antrean IndexedDB + data tersinkron)
     */
    async checkDuplicateLocal(tanggalISO, guruId, nip, jenisKey) {
      const targetKey = `${tanggalISO}__${guruId}__${jenisKey}`;

      const dailyLogs = this.getDailyLocalLog(tanggalISO);
      if (dailyLogs.some((x) => x.unique_key === targetKey || (x.nip === nip && nip !== '-' && x.jenis_key === jenisKey))) {
        return { duplicate: true, source: 'lokal' };
      }

      const queued = await this.getOfflineQueueByDate(tanggalISO);
      const matchRow = (row) => {
        const rowJenis = row.jenis_key || buildJenisKey(row.kategori, row.sub_kategori);
        const sameGuru =
          String(row.guru_id || '') === String(guruId) ||
          (nip && nip !== '-' && String(row.nip || '') === String(nip));
        return sameGuru && rowJenis === jenisKey;
      };

      if (queued.some(matchRow)) {
        return { duplicate: true, source: 'antrean offline' };
      }

      const synced = await this.getSyncedRecordsByDate(tanggalISO);
      if (synced.some(matchRow)) {
        return { duplicate: true, source: 'data tersinkron' };
      }

      return { duplicate: false };
    },

    /**
     * Cek anti-duplikasi harian di sisi SERVER (saat online)
     */
    async checkDuplicateServer(checkPayload) {
      if (!navigator.onLine) return { duplicate: false, skipped: true };
      const sync = this.getSyncEngine();
      try {
        if (sync && typeof sync.checkDuplicatePresensi === 'function') {
          const res = await sync.checkDuplicatePresensi(checkPayload);
          if (res && (res.duplicate === true || res.exists === true)) {
            return { duplicate: true, source: 'server' };
          }
        }
      } catch (err) {
        console.warn('[Presensi] Cek duplikasi server dilewati (gangguan jaringan):', err);
      }
      return { duplicate: false };
    },

    /**
     * Kirim presensi online via js/sync.js; jika offline/gagal jaringan -> antrean IndexedDB
     */
    async submitPresensi(payload) {
      const sync = this.getSyncEngine();

      if (!navigator.onLine) {
        payload.sync_status = 'pending';
        await this.enqueueOffline(payload);
        this.saveDailyLocalLog(payload.tanggal, payload);
        return { ok: true, offline: true };
      }

      try {
        if (sync && typeof sync.submitPresensi === 'function') {
          const res = await sync.submitPresensi(payload);
          if (res && res.duplicate) {
            return { ok: false, duplicate: true, message: res.message };
          }
          if (res && res.offline) {
            this.saveDailyLocalLog(payload.tanggal, { ...payload, sync_status: 'pending' });
            return { ok: true, offline: true };
          }
          if (res && res.success === false) {
            throw new Error(res.message || 'Gagal mengirim ke server');
          }
          payload.sync_status = 'synced';
          this.saveDailyLocalLog(payload.tanggal, payload);
          return { ok: true, offline: false, data: res };
        }

        if (sync && typeof sync.sendPresensi === 'function') {
          const res = await sync.sendPresensi(payload);
          payload.sync_status = 'synced';
          this.saveDailyLocalLog(payload.tanggal, payload);
          return { ok: true, offline: false, data: res };
        }

        // Jika method online belum tersedia, simpan aman ke antrean offline
        payload.sync_status = 'pending';
        await this.enqueueOffline(payload);
        this.saveDailyLocalLog(payload.tanggal, payload);
        return { ok: true, offline: true };
      } catch (err) {
        // Jika error karena koneksi putus/timeout, fallback ke antrean offline
        if (err && err.isDuplicate) {
          return { ok: false, duplicate: true, message: err.message };
        }
        console.warn('[Presensi] Gagal kirim langsung, dialihkan ke antrean offline:', err);
        payload.sync_status = 'pending';
        await this.enqueueOffline(payload);
        this.saveDailyLocalLog(payload.tanggal, payload);
        return { ok: true, offline: true };
      }
    }
  };

  // ==========================================================================
  // 3. STATE MODUL PRESENSI
  // ==========================================================================

  const state = {
    container: null,
    isActive: false,
    isSubmitting: false,

    // Clock
    clockTimer: null,
    currentWib: getWibNow(),

    // GPS
    watchId: null,
    school: { nama: 'Titik Pusat Sekolah', lat: NaN, lng: NaN, radius: DEFAULT_RADIUS_METER },
    gps: {
      lat: NaN,
      lng: NaN,
      accuracy: null,
      distance: null,
      inRadius: false,
      status: 'init', // init | locating | ready | error
      errorMsg: ''
    },

    // Kamera
    stream: null,
    facingMode: 'user', // 'user' | 'environment'
    capturedPhoto: null, // DataURL JPEG 3:4
    capturedSizeKB: 0,

    // Guru & Form
    guruList: [],
    selectedGuru: null,
    guruUsedToday: [],
    kategori: '',       // 'Hadir' | 'Sakit' | 'Izin' | 'Dinas Luar'
    subKategori: '',    // 'Datang' | 'Pulang'

    // Observers
    visibilityObserver: null,
    boundHandlers: false
  };

  // ==========================================================================
  // 4. RENDER UI & SCOPED STYLE (ATAS: WAKTU + GPS + KAMERA, BAWAH: FORM)
  // ==========================================================================

  function injectStyles() {
    if (document.getElementById('presensi-module-styles')) return;
    const style = document.createElement('style');
    style.id = 'presensi-module-styles';
    style.textContent = `
      .prs-wrap { max-width: 720px; margin: 0 auto; padding: 12px; font-family: system-ui, -apple-system, sans-serif; color: #1e293b; }
      .prs-top-grid { display: grid; grid-template-columns: 1fr; gap: 12px; margin-bottom: 16px; }
      @media (min-width: 640px) { .prs-top-info { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; } }
      .prs-card { background: #ffffff; border: 1px solid #e2e8f0; border-radius: 14px; padding: 14px; box-shadow: 0 2px 6px rgba(15,23,42,0.05); }
      .prs-card-title { font-size: 12px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.05em; color: #64748b; margin: 0 0 8px; display: flex; justify-content: space-between; align-items: center; }

      /* Panel Waktu */
      .prs-clock-card { background: linear-gradient(135deg, #0f172a, #1e3a8a); color: #ffffff; border: none; }
      .prs-clock-card .prs-card-title { color: #93c5fd; }
      .prs-clock-date { font-size: 14px; font-weight: 500; opacity: 0.92; }
      .prs-clock-time { font-size: 28px; font-weight: 800; letter-spacing: 0.04em; font-variant-numeric: tabular-nums; margin-top: 4px; }

      /* Panel GPS */
      .prs-coord-line { font-family: ui-monospace, SFMono-Regular, monospace; font-size: 13px; color: #0f172a; background: #f8fafc; padding: 6px 8px; border-radius: 8px; border: 1px solid #e2e8f0; margin-bottom: 8px; }
      .prs-gps-meta { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; justify-content: space-between; font-size: 13px; }
      .prs-badge { display: inline-flex; align-items: center; gap: 5px; padding: 4px 10px; border-radius: 999px; font-size: 12px; font-weight: 700; }
      .prs-badge-ok { background: #dcfce7; color: #166534; }
      .prs-badge-err { background: #fee2e2; color: #991b1b; }
      .prs-badge-warn { background: #fef3c7; color: #92400e; }
      .prs-badge-info { background: #e0f2fe; color: #075985; }

      /* Panel Kamera 3:4 Portrait */
      .prs-cam-stage { position: relative; width: 100%; max-width: 300px; aspect-ratio: 3 / 4; margin: 0 auto 10px; background: #0f172a; border-radius: 12px; overflow: hidden; border: 2px solid #cbd5e1; }
      .prs-cam-video, .prs-cam-preview { width: 100%; height: 100%; object-fit: cover; display: block; }
      .prs-cam-video.is-mirrored { transform: scaleX(-1); }
      .prs-cam-guide { position: absolute; inset: 12px; border: 1.5px dashed rgba(255,255,255,0.45); border-radius: 10px; pointer-events: none; }
      .prs-cam-status { position: absolute; bottom: 8px; left: 8px; right: 8px; background: rgba(15,23,42,0.72); color: #fff; font-size: 11px; padding: 4px 8px; border-radius: 6px; text-align: center; }
      .prs-cam-actions { display: flex; gap: 8px; justify-content: center; flex-wrap: wrap; }

      /* Tombol */
      .prs-btn { appearance: none; border: none; border-radius: 10px; padding: 9px 14px; font-size: 13px; font-weight: 600; cursor: pointer; display: inline-flex; align-items: center; justify-content: center; gap: 6px; transition: opacity 0.15s, transform 0.1s; }
      .prs-btn:active { transform: scale(0.98); }
      .prs-btn:disabled { opacity: 0.45; cursor: not-allowed; }
      .prs-btn-primary { background: #2563eb; color: #fff; }
      .prs-btn-dark { background: #334155; color: #fff; }
      .prs-btn-outline { background: #f1f5f9; color: #0f172a; border: 1px solid #cbd5e1; }
      .prs-btn-danger { background: #dc2626; color: #fff; }
      .prs-btn-sm { padding: 5px 10px; font-size: 12px; border-radius: 8px; }
      .prs-btn-submit { width: 100%; padding: 13px; font-size: 15px; font-weight: 700; background: #16a34a; color: #fff; margin-top: 10px; }

      /* Form */
      .prs-field { margin-bottom: 14px; position: relative; }
      .prs-label { display: block; font-size: 13px; font-weight: 700; margin-bottom: 6px; color: #334155; }
      .prs-input, .prs-textarea { width: 100%; box-sizing: border-box; padding: 10px 12px; border: 1.5px solid #cbd5e1; border-radius: 10px; font-size: 14px; background: #fff; color: #0f172a; }
      .prs-input:focus, .prs-textarea:focus { outline: none; border-color: #2563eb; box-shadow: 0 0 0 3px rgba(37,99,235,0.12); }

      /* Searchable Guru Dropdown */
      .prs-dropdown-list { position: absolute; left: 0; right: 0; top: 100%; margin-top: 4px; max-height: 230px; overflow-y: auto; background: #fff; border: 1px solid #cbd5e1; border-radius: 10px; box-shadow: 0 10px 25px rgba(15,23,42,0.14); z-index: 40; display: none; }
      .prs-dropdown-list.is-open { display: block; }
      .prs-dropdown-item { padding: 9px 12px; cursor: pointer; border-bottom: 1px solid #f1f5f9; }
      .prs-dropdown-item:hover { background: #eff6ff; }
      .prs-dropdown-item strong { display: block; font-size: 14px; color: #0f172a; }
      .prs-dropdown-item small { font-size: 12px; color: #64748b; }
      .prs-used-tags { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 6px; }

      /* Kategori & Sub-kategori */
      .prs-kat-grid { display: grid; grid-template-columns: repeat(2, 1fr); gap: 8px; }
      @media (min-width: 520px) { .prs-kat-grid { grid-template-columns: repeat(4, 1fr); } }
      .prs-radio-card { border: 1.5px solid #cbd5e1; border-radius: 10px; padding: 10px; text-align: center; cursor: pointer; font-weight: 700; font-size: 13px; background: #f8fafc; transition: all 0.15s; user-select: none; }
      .prs-radio-card.is-selected { border-color: #2563eb; background: #eff6ff; color: #1d4ed8; box-shadow: 0 0 0 2px rgba(37,99,235,0.15); }
      .prs-sub-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }

      /* Alert & Word Counter */
      .prs-alert { padding: 11px 13px; border-radius: 10px; font-size: 13px; font-weight: 600; margin-bottom: 12px; display: none; line-height: 1.45; }
      .prs-alert.is-visible { display: block; }
      .prs-alert-err { background: #fef2f2; color: #991b1b; border: 1px solid #fecaca; }
      .prs-alert-ok { background: #f0fdf4; color: #166534; border: 1px solid #bbf7d0; }
      .prs-alert-warn { background: #fffbeb; color: #92400e; border: 1px solid #fde68a; }
      .prs-word-counter { display: flex; justify-content: space-between; font-size: 12px; margin-top: 5px; font-weight: 600; }
      .prs-word-counter.is-kurang { color: #dc2626; }
      .prs-word-counter.is-cukup { color: #16a34a; }
      .prs-hidden { display: none !important; }
    `;
    document.head.appendChild(style);
  }

  function renderLayout(container) {
    container.innerHTML = `
      <div class="prs-wrap" id="prs-root">
        <!-- BAGIAN ATAS: WAKTU REAL-TIME + TAG LOKASI + KAMERA LIVE -->
        <div class="prs-top-grid">
          <div class="prs-top-info">
            <!-- Panel 1: Waktu Real-Time WIB -->
            <div class="prs-card prs-clock-card">
              <div class="prs-card-title">
                <span>Waktu Real-Time (WIB)</span>
                <span id="prs-net-badge" class="prs-badge prs-badge-ok">Online</span>
              </div>
              <div id="prs-clock-date" class="prs-clock-date">Memuat tanggal...</div>
              <div id="prs-clock-time" class="prs-clock-time">--:--:-- WIB</div>
            </div>

            <!-- Panel 2: Tag Lokasi Real-Time -->
            <div class="prs-card">
              <div class="prs-card-title">
                <span>Tag Lokasi GPS</span>
                <button type="button" id="prs-btn-refresh-gps" class="prs-btn prs-btn-outline prs-btn-sm">
                  ↻ Refresh GPS
                </button>
              </div>
              <div id="prs-gps-coord" class="prs-coord-line">Koordinat: Memuat GPS...</div>
              <div class="prs-gps-meta">
                <span id="prs-gps-distance">Jarak ke sekolah: <strong>-</strong></span>
                <span id="prs-gps-status" class="prs-badge prs-badge-warn">Mencari sinyal...</span>
              </div>
              <div id="prs-gps-school" style="font-size:11px; color:#64748b; margin-top:6px;"></div>
            </div>
          </div>

          <!-- Panel 3: Kamera Live (Blokir Galeri 100%, Center-Crop 3:4 Portrait) -->
          <div class="prs-card">
            <div class="prs-card-title">
              <span>Kamera Live Presensi (3:4 Portrait)</span>
              <span id="prs-cam-info" class="prs-badge prs-badge-info">Kamera Depan</span>
            </div>
            <div class="prs-cam-stage">
              <video id="prs-video" class="prs-cam-video is-mirrored" autoplay playsinline muted></video>
              <img id="prs-preview" class="prs-cam-preview prs-hidden" alt="Hasil foto presensi 3:4" />
              <div id="prs-cam-guide" class="prs-cam-guide"></div>
              <div id="prs-cam-status" class="prs-cam-status">Menyalakan kamera...</div>
            </div>
            <canvas id="prs-canvas" width="${CROP_WIDTH}" height="${CROP_HEIGHT}" class="prs-hidden"></canvas>
            <div class="prs-cam-actions">
              <button type="button" id="prs-btn-switch-cam" class="prs-btn prs-btn-dark">
                ⇄ Ganti Kamera
              </button>
              <button type="button" id="prs-btn-capture" class="prs-btn prs-btn-primary" disabled>
                ● Ambil Foto
              </button>
              <button type="button" id="prs-btn-retake" class="prs-btn prs-btn-danger prs-hidden">
                ↺ Ulangi Foto
              </button>
            </div>
          </div>
        </div>

        <!-- ALERT GLOBAL (RADIUS / DUPLIKASI / OFFLINE / SUKSES) -->
        <div id="prs-alert" class="prs-alert" role="alert"></div>

        <!-- BAGIAN BAWAH: FORM ISIAN & VALIDASI KETAT -->
        <form id="prs-form" class="prs-card" novalidate autocomplete="off">
          <div class="prs-card-title"><span>Form Presensi Guru</span></div>

          <!-- Dropdown Nama Guru dengan Pencarian Cepat -->
          <div class="prs-field">
            <label class="prs-label" for="prs-guru-search">Nama Guru (Ketik Nama atau NIP)</label>
            <input
              type="text"
              id="prs-guru-search"
              class="prs-input"
              placeholder="Ketik cepat nama guru atau NIP..."
              autocomplete="off"
            />
            <input type="hidden" id="prs-guru-id" />
            <div id="prs-guru-dropdown" class="prs-dropdown-list"></div>
            <div id="prs-guru-used" class="prs-used-tags"></div>
          </div>

          <!-- Kategori Kehadiran -->
          <div class="prs-field">
            <label class="prs-label">Kategori Kehadiran</label>
            <div class="prs-kat-grid" id="prs-kat-group">
              <div class="prs-radio-card" data-kat="Hadir">Hadir</div>
              <div class="prs-radio-card" data-kat="Sakit">Sakit</div>
              <div class="prs-radio-card" data-kat="Izin">Izin</div>
              <div class="prs-radio-card" data-kat="Dinas Luar">Dinas Luar</div>
            </div>
          </div>

          <!-- Sub-Kategori (Datang / Pulang) untuk Hadir & Dinas Luar -->
          <div class="prs-field prs-hidden" id="prs-sub-wrap">
            <label class="prs-label" id="prs-sub-label">Pilih Sesi Kehadiran</label>
            <div class="prs-sub-grid" id="prs-sub-group">
              <div class="prs-radio-card" data-sub="Datang">Datang</div>
              <div class="prs-radio-card" data-sub="Pulang">Pulang</div>
            </div>
          </div>

          <!-- Peringatan Khusus Radius Hadir -->
          <div id="prs-radius-warning" class="prs-alert prs-alert-err"></div>

          <!-- Field Dinamis: Sakit -->
          <div class="prs-field prs-hidden" id="prs-field-sakit">
            <label class="prs-label" for="prs-ket-sakit">Keterangan Sakit (Wajib)</label>
            <textarea id="prs-ket-sakit" class="prs-textarea" rows="3" placeholder="Tuliskan keterangan sakit..."></textarea>
          </div>

          <!-- Field Dinamis: Izin -->
          <div class="prs-field prs-hidden" id="prs-field-izin">
            <label class="prs-label" for="prs-ket-izin">Keterangan Izin (Wajib)</label>
            <textarea id="prs-ket-izin" class="prs-textarea" rows="3" placeholder="Tuliskan alasan/keterangan izin..."></textarea>
          </div>

          <!-- Field Dinamis: Dinas Luar - Datang -->
          <div id="prs-field-dl-datang" class="prs-hidden">
            <div class="prs-field">
              <label class="prs-label" for="prs-dl-kegiatan">Keterangan Kegiatan (Wajib)</label>
              <textarea id="prs-dl-kegiatan" class="prs-textarea" rows="2" placeholder="Tuliskan nama/keterangan kegiatan dinas luar..."></textarea>
            </div>
            <div class="prs-field">
              <label class="prs-label" for="prs-dl-tempat">Tempat Kegiatan (Wajib)</label>
              <input type="text" id="prs-dl-tempat" class="prs-input" placeholder="Tuliskan lokasi/tempat kegiatan..." />
            </div>
          </div>

          <!-- Field Dinamis: Dinas Luar - Pulang (Min. 30 Kata) -->
          <div class="prs-field prs-hidden" id="prs-field-dl-pulang">
            <label class="prs-label" for="prs-dl-catatan">Catatan Kegiatan yang Telah Dilakukan (Wajib min. 30 kata)</label>
            <textarea
              id="prs-dl-catatan"
              class="prs-textarea"
              rows="5"
              placeholder="Uraikan hasil dan rangkaian kegiatan dinas luar yang telah dilaksanakan (minimal 30 kata)..."
            ></textarea>
            <div id="prs-word-counter" class="prs-word-counter is-kurang">
              <span>Jumlah kata: <strong id="prs-word-count">0</strong> / ${MIN_WORDS_DL_PULANG} kata</span>
              <span id="prs-word-status">Kurang ${MIN_WORDS_DL_PULANG} kata lagi</span>
            </div>
          </div>

          <!-- Tombol Kirim -->
          <button type="submit" id="prs-btn-submit" class="prs-btn prs-btn-submit" disabled>
            Kirim Presensi
          </button>
        </form>
      </div>
    `;
  }

  // ==========================================================================
  // 5. PANEL WAKTU REAL-TIME (WIB)
  // ==========================================================================

  function startClock() {
    stopClock();
    const tick = () => {
      state.currentWib = getWibNow();
      const dateEl = document.getElementById('prs-clock-date');
      const timeEl = document.getElementById('prs-clock-time');
      if (dateEl) dateEl.textContent = state.currentWib.tanggalDisplay;
      if (timeEl) timeEl.textContent = state.currentWib.jamDisplay;
    };
    tick();
    state.clockTimer = setInterval(tick, 1000);
  }

  function stopClock() {
    if (state.clockTimer) {
      clearInterval(state.clockTimer);
      state.clockTimer = null;
    }
  }

  function updateNetworkBadge() {
    const el = document.getElementById('prs-net-badge');
    if (!el) return;
    if (navigator.onLine) {
      el.textContent = 'Online';
      el.className = 'prs-badge prs-badge-ok';
    } else {
      el.textContent = 'Offline';
      el.className = 'prs-badge prs-badge-warn';
    }
  }

  // ==========================================================================
  // 6. PANEL TAG LOKASI REAL-TIME (GPS + HAVERSINE 6 DESIMAL)
  // ==========================================================================

  function updateGpsUI() {
    const coordEl = document.getElementById('prs-gps-coord');
    const distEl = document.getElementById('prs-gps-distance');
    const statusEl = document.getElementById('prs-gps-status');
    const schoolEl = document.getElementById('prs-gps-school');
    if (!coordEl || !distEl || !statusEl) return;

    const schoolConfigured =
      Number.isFinite(state.school.lat) && Number.isFinite(state.school.lng);

    if (schoolEl) {
      schoolEl.textContent = schoolConfigured
        ? `Pusat Sekolah: ${formatCoord6(state.school.lat)}, ${formatCoord6(state.school.lng)} (Radius maks. ${state.school.radius} m)`
        : 'Koordinat pusat sekolah belum disinkronkan dari Admin.';
    }

    if (state.gps.status === 'error') {
      coordEl.textContent = `GPS Error: ${state.gps.errorMsg}`;
      distEl.innerHTML = 'Jarak ke sekolah: <strong>-</strong>';
      statusEl.textContent = 'GPS Tidak Aktif';
      statusEl.className = 'prs-badge prs-badge-err';
      updateRadiusWarningUI();
      updateSubmitButtonState();
      return;
    }

    if (state.gps.status !== 'ready') {
      coordEl.textContent = 'Koordinat: Mengambil lokasi akurasi tinggi...';
      distEl.innerHTML = 'Jarak ke sekolah: <strong>Menghitung...</strong>';
      statusEl.textContent = 'Mencari sinyal...';
      statusEl.className = 'prs-badge prs-badge-warn';
      updateRadiusWarningUI();
      updateSubmitButtonState();
      return;
    }

    const lat6 = formatCoord6(state.gps.lat);
    const lng6 = formatCoord6(state.gps.lng);
    const accText = state.gps.accuracy ? ` (±${Math.round(state.gps.accuracy)}m)` : '';
    coordEl.textContent = `${lat6}, ${lng6}${accText}`;

    if (state.gps.distance === null) {
      distEl.innerHTML = 'Jarak ke sekolah: <strong>Titik sekolah belum diatur</strong>';
      statusEl.textContent = 'Belum Terkalibrasi';
      statusEl.className = 'prs-badge prs-badge-warn';
    } else {
      distEl.innerHTML = `Jarak ke sekolah: <strong>${state.gps.distance} meter</strong>`;
      if (state.gps.inRadius) {
        statusEl.textContent = 'Di Dalam Radius';
        statusEl.className = 'prs-badge prs-badge-ok';
      } else {
        statusEl.textContent = 'Di Luar Radius';
        statusEl.className = 'prs-badge prs-badge-err';
      }
    }

    updateRadiusWarningUI();
    updateSubmitButtonState();
  }

  function handleGpsSuccess(position) {
    const lat = sanitizeDecimal(position.coords.latitude);
    const lng = sanitizeDecimal(position.coords.longitude);
    const dist = hitungJarakHaversine(lat, lng, state.school.lat, state.school.lng);

    state.gps = {
      lat,
      lng,
      accuracy: position.coords.accuracy,
      distance: dist,
      inRadius: dist !== null ? dist <= state.school.radius : false,
      status: 'ready',
      errorMsg: ''
    };
    updateGpsUI();
  }

  function handleGpsError(error) {
    let msg = 'Gagal mendapatkan lokasi.';
    if (error.code === 1) msg = 'Izin lokasi ditolak. Aktifkan izin GPS browser.';
    else if (error.code === 2) msg = 'Sinyal GPS tidak tersedia.';
    else if (error.code === 3) msg = 'Permintaan lokasi timeout. Tekan Refresh GPS.';

    state.gps.status = 'error';
    state.gps.errorMsg = msg;
    state.gps.distance = null;
    state.gps.inRadius = false;
    updateGpsUI();
  }

  function startGPS() {
    stopGPS();
    if (!navigator.geolocation) {
      handleGpsError({ code: 2 });
      return;
    }

    state.gps.status = 'locating';
    updateGpsUI();

    const geoOpts = {
      enableHighAccuracy: true,
      timeout: 15000,
      maximumAge: 0
    };

    // Baca cepat pertama + pantau real-time via watchPosition
    navigator.geolocation.getCurrentPosition(handleGpsSuccess, handleGpsError, geoOpts);
    state.watchId = navigator.geolocation.watchPosition(handleGpsSuccess, handleGpsError, geoOpts);
  }

  function stopGPS() {
    if (state.watchId !== null && navigator.geolocation) {
      navigator.geolocation.clearWatch(state.watchId);
      state.watchId = null;
    }
  }

  // ==========================================================================
  // 7. PANEL KAMERA LIVE (BLOKIR GALERI 100% + CENTER-CROP 3:4 PORTRAIT)
  // ==========================================================================

  async function startCamera() {
    stopCamera();
    if (!state.isActive || state.capturedPhoto) return;

    const video = document.getElementById('prs-video');
    const preview = document.getElementById('prs-preview');
    const guide = document.getElementById('prs-cam-guide');
    const statusEl = document.getElementById('prs-cam-status');
    const infoEl = document.getElementById('prs-cam-info');
    const btnCapture = document.getElementById('prs-btn-capture');
    const btnRetake = document.getElementById('prs-btn-retake');
    const btnSwitch = document.getElementById('prs-btn-switch-cam');

    if (!video || !navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      if (statusEl) statusEl.textContent = 'Kamera tidak didukung di browser ini.';
      return;
    }

    video.classList.remove('prs-hidden');
    if (preview) preview.classList.add('prs-hidden');
    if (guide) guide.classList.remove('prs-hidden');
    if (btnRetake) btnRetake.classList.add('prs-hidden');
    if (btnCapture) {
      btnCapture.classList.remove('prs-hidden');
      btnCapture.disabled = true;
    }
    if (btnSwitch) btnSwitch.classList.remove('prs-hidden');
    if (statusEl) statusEl.textContent = 'Menghubungkan ke kamera...';
    if (infoEl) infoEl.textContent = state.facingMode === 'user' ? 'Kamera Depan' : 'Kamera Belakang';

    video.classList.toggle('is-mirrored', state.facingMode === 'user');

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: { ideal: state.facingMode },
          width: { ideal: 1280 },
          height: { ideal: 960 }
        },
        audio: false
      });

      // Cegah kebocoran kamera jika user sudah pindah menu saat promise selesai
      if (!state.isActive) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }

      state.stream = stream;
      video.srcObject = stream;
      await video.play();

      if (statusEl) statusEl.textContent = 'Posisikan wajah di dalam bingkai 3:4';
      if (btnCapture) btnCapture.disabled = false;
    } catch (err) {
      console.error('[Presensi] Gagal mengakses kamera:', err);
      if (statusEl) statusEl.textContent = 'Akses kamera ditolak atau tidak tersedia.';
      if (btnCapture) btnCapture.disabled = true;
    }
  }

  /**
   * Matikan seluruh track kamera secara tuntas agar baterai HP tidak terkuras
   */
  function stopCamera() {
    if (state.stream) {
      state.stream.getTracks().forEach((track) => {
        try {
          track.stop();
        } catch (_) {}
      });
      state.stream = null;
    }
    const video = document.getElementById('prs-video');
    if (video) {
      video.pause();
      video.srcObject = null;
    }
  }

  function switchCamera() {
    if (state.capturedPhoto) return;
    state.facingMode = state.facingMode === 'user' ? 'environment' : 'user';
    startCamera();
  }

  /**
   * Tangkap gambar ke <canvas> dengan center-crop presisi rasio 3:4 portrait & kompres JPEG 0.75
   */
  function capturePhoto() {
    const video = document.getElementById('prs-video');
    const canvas = document.getElementById('prs-canvas');
    const preview = document.getElementById('prs-preview');
    const guide = document.getElementById('prs-cam-guide');
    const statusEl = document.getElementById('prs-cam-status');
    const btnCapture = document.getElementById('prs-btn-capture');
    const btnRetake = document.getElementById('prs-btn-retake');
    const btnSwitch = document.getElementById('prs-btn-switch-cam');

    if (!video || !canvas || !video.videoWidth || !video.videoHeight) return;

    const vw = video.videoWidth;
    const vh = video.videoHeight;
    const targetRatio = 3 / 4; // Portrait: lebar < tinggi
    const sourceRatio = vw / vh;

    let sx = 0;
    let sy = 0;
    let sw = vw;
    let sh = vh;

    if (sourceRatio > targetRatio) {
      // Video lebih lebar dari 3:4 -> crop sisi kiri & kanan
      sw = Math.round(vh * targetRatio);
      sh = vh;
      sx = Math.round((vw - sw) / 2);
      sy = 0;
    } else {
      // Video lebih tinggi dari 3:4 -> crop sisi atas & bawah
      sw = vw;
      sh = Math.round(vw / targetRatio);
      sx = 0;
      sy = Math.round((vh - sh) / 2);
    }

    canvas.width = CROP_WIDTH;
    canvas.height = CROP_HEIGHT;
    const ctx = canvas.getContext('2d');
    ctx.save();

    // Mirror hasil foto kamera depan agar sesuai pratinjau
    if (state.facingMode === 'user') {
      ctx.translate(CROP_WIDTH, 0);
      ctx.scale(-1, 1);
    }

    ctx.drawImage(video, sx, sy, sw, sh, 0, 0, CROP_WIDTH, CROP_HEIGHT);
    ctx.restore();

    const dataUrl = canvas.toDataURL('image/jpeg', JPEG_QUALITY);
    const sizeKB = estimateBase64KB(dataUrl);

    state.capturedPhoto = dataUrl;
    state.capturedSizeKB = sizeKB;

    // Matikan stream kamera setelah foto berhasil ditangkap untuk hemat baterai
    stopCamera();

    if (preview) {
      preview.src = dataUrl;
      preview.classList.remove('prs-hidden');
    }
    video.classList.add('prs-hidden');
    if (guide) guide.classList.add('prs-hidden');
    if (btnCapture) btnCapture.classList.add('prs-hidden');
    if (btnSwitch) btnSwitch.classList.add('prs-hidden');
    if (btnRetake) btnRetake.classList.remove('prs-hidden');
    if (statusEl) statusEl.textContent = `Foto 3:4 tersimpan (${sizeKB} KB • JPEG 75%)`;

    updateSubmitButtonState();
  }

  function retakePhoto() {
    state.capturedPhoto = null;
    state.capturedSizeKB = 0;
    updateSubmitButtonState();
    startCamera();
  }

  // ==========================================================================
  // 8. DROPDOWN GURU (KETIK CEPAT / PENCARIAN) & STATUS HARIAN
  // ==========================================================================

  async function refreshGuruList() {
    state.guruList = await SyncBridge.getDaftarGuru();
    renderGuruDropdown(document.getElementById('prs-guru-search')?.value || '');
  }

  function renderGuruDropdown(keyword = '') {
    const listEl = document.getElementById('prs-guru-dropdown');
    if (!listEl) return;

    const q = String(keyword || '').trim().toLowerCase();
    const filtered = state.guruList.filter((g) => {
      if (!q) return true;
      return g.nama.toLowerCase().includes(q) || g.nip.toLowerCase().includes(q);
    });

    if (!filtered.length) {
      listEl.innerHTML = `<div class="prs-dropdown-item"><small>${
        state.guruList.length ? 'Guru tidak ditemukan.' : 'Data guru belum tersinkron.'
      }</small></div>`;
      return;
    }

    listEl.innerHTML = filtered
      .slice(0, 60)
      .map(
        (g) => `
        <div class="prs-dropdown-item" data-guru-id="${escapeHtml(g.id)}">
          <strong>${escapeHtml(g.nama)}</strong>
          <small>NIP: ${escapeHtml(g.nip)}</small>
        </div>`
      )
      .join('');
  }

  async function selectGuruById(guruId) {
    const guru = state.guruList.find((g) => g.id === guruId) || null;
    state.selectedGuru = guru;

    const searchInput = document.getElementById('prs-guru-search');
    const hiddenId = document.getElementById('prs-guru-id');
    const dropdown = document.getElementById('prs-guru-dropdown');

    if (guru) {
      if (searchInput) searchInput.value = `${guru.nama} — NIP. ${guru.nip}`;
      if (hiddenId) hiddenId.value = guru.id;
    } else {
      if (hiddenId) hiddenId.value = '';
    }
    if (dropdown) dropdown.classList.remove('is-open');

    await renderGuruDailyUsage();
    updateSubmitButtonState();
  }

  async function renderGuruDailyUsage() {
    const usedWrap = document.getElementById('prs-guru-used');
    if (!usedWrap) return;

    if (!state.selectedGuru) {
      state.guruUsedToday = [];
      usedWrap.innerHTML = '';
      return;
    }

    const tanggal = getWibNow().tanggalISO;
    const keysToCheck = [
      'HADIR_DATANG',
      'HADIR_PULANG',
      'SAKIT',
      'IZIN',
      'DINAS_LUAR_DATANG',
      'DINAS_LUAR_PULANG'
    ];

    const used = [];
    for (const jk of keysToCheck) {
      const check = await SyncBridge.checkDuplicateLocal(
        tanggal,
        state.selectedGuru.id,
        state.selectedGuru.nip,
        jk
      );
      if (check.duplicate) used.push(jk);
    }

    state.guruUsedToday = used;
    if (!used.length) {
      usedWrap.innerHTML = '<span class="prs-badge prs-badge-info">Belum ada presensi hari ini</span>';
    } else {
      usedWrap.innerHTML =
        '<span style="font-size:11px;color:#64748b;align-self:center;">Tercatat hari ini:</span>' +
        used
          .map((jk) => `<span class="prs-badge prs-badge-ok">✓ ${escapeHtml(formatJenisLabel(jk))}</span>`)
          .join('');
    }
  }

  // ==========================================================================
  // 9. FORM DINAMIS, PENGHITUNG KATA REAL-TIME, DAN VALIDASI KETAT
  // ==========================================================================

  function showGlobalAlert(type, message) {
    const el = document.getElementById('prs-alert');
    if (!el) return;
    if (!message) {
      el.className = 'prs-alert';
      el.textContent = '';
      return;
    }
    const cls =
      type === 'error'
        ? 'prs-alert-err'
        : type === 'warning'
        ? 'prs-alert-warn'
        : 'prs-alert-ok';
    el.className = `prs-alert ${cls} is-visible`;
    el.textContent = message;
  }

  function updateRadiusWarningUI(triggerAudio = false) {
    const warnEl = document.getElementById('prs-radius-warning');
    if (!warnEl) return;

    if (state.kategori !== 'Hadir') {
      warnEl.classList.remove('is-visible');
      warnEl.textContent = '';
      return;
    }

    if (state.gps.status !== 'ready' || state.gps.distance === null) {
      warnEl.textContent = 'Menunggu sinyal GPS & koordinat sekolah yang valid untuk kategori Hadir.';
      warnEl.classList.add('is-visible');
      return;
    }

    if (state.gps.distance > state.school.radius) {
      warnEl.textContent = `Anda di luar radius sekolah (jarak Anda: ${state.gps.distance} meter)`;
      warnEl.classList.add('is-visible');
      if (triggerAudio) playWarningSound();
    } else {
      warnEl.classList.remove('is-visible');
      warnEl.textContent = '';
    }
  }

  function updateDynamicFields() {
    const subWrap = document.getElementById('prs-sub-wrap');
    const subLabel = document.getElementById('prs-sub-label');
    const fSakit = document.getElementById('prs-field-sakit');
    const fIzin = document.getElementById('prs-field-izin');
    const fDlDatang = document.getElementById('prs-field-dl-datang');
    const fDlPulang = document.getElementById('prs-field-dl-pulang');

    [subWrap, fSakit, fIzin, fDlDatang, fDlPulang].forEach((el) => {
      if (el) el.classList.add('prs-hidden');
    });

    if (state.kategori === 'Hadir') {
      if (subWrap) subWrap.classList.remove('prs-hidden');
      if (subLabel) subLabel.textContent = 'Sesi Kehadiran (Hadir)';
    } else if (state.kategori === 'Sakit') {
      if (fSakit) fSakit.classList.remove('prs-hidden');
    } else if (state.kategori === 'Izin') {
      if (fIzin) fIzin.classList.remove('prs-hidden');
    } else if (state.kategori === 'Dinas Luar') {
      if (subWrap) subWrap.classList.remove('prs-hidden');
      if (subLabel) subLabel.textContent = 'Sesi Dinas Luar';
      if (state.subKategori === 'Datang' && fDlDatang) fDlDatang.classList.remove('prs-hidden');
      if (state.subKategori === 'Pulang' && fDlPulang) fDlPulang.classList.remove('prs-hidden');
    }

    updateRadiusWarningUI(state.kategori === 'Hadir' && state.gps.distance > state.school.radius);
    updateWordCounter();
    updateSubmitButtonState();
  }

  function updateWordCounter() {
    const textarea = document.getElementById('prs-dl-catatan');
    const countEl = document.getElementById('prs-word-count');
    const statusEl = document.getElementById('prs-word-status');
    const wrapEl = document.getElementById('prs-word-counter');
    if (!textarea || !countEl || !statusEl || !wrapEl) return 0;

    const words = hitungJumlahKata(textarea.value);
    countEl.textContent = String(words);

    if (words < MIN_WORDS_DL_PULANG) {
      const kurang = MIN_WORDS_DL_PULANG - words;
      statusEl.textContent = `Kurang ${kurang} kata lagi`;
      wrapEl.className = 'prs-word-counter is-kurang';
    } else {
      statusEl.textContent = 'Memenuhi syarat minimal 30 kata ✓';
      wrapEl.className = 'prs-word-counter is-cukup';
    }
    return words;
  }

  function isFormReadyToSubmit() {
    if (state.isSubmitting) return false;
    if (!state.selectedGuru) return false;
    if (!state.capturedPhoto) return false;
    if (!state.kategori) return false;

    if (state.kategori === 'Hadir') {
      if (!state.subKategori) return false;
      // Validasi radius wajib <= radius sekolah (500m)
      if (state.gps.status !== 'ready' || state.gps.distance === null) return false;
      // Tombol tetap bisa ditekan saat di luar radius agar peringatan + suara muncul jelas saat submit,
      // KECUALI untuk Dinas Luar Pulang (<30 kata) yang memang wajib menonaktifkan tombol kirim.
      return true;
    }

    if (state.kategori === 'Sakit') {
      const ket = (document.getElementById('prs-ket-sakit')?.value || '').trim();
      return ket.length > 0;
    }

    if (state.kategori === 'Izin') {
      const ket = (document.getElementById('prs-ket-izin')?.value || '').trim();
      return ket.length > 0;
    }

    if (state.kategori === 'Dinas Luar') {
      if (!state.subKategori) return false;
      if (state.subKategori === 'Datang') {
        const keg = (document.getElementById('prs-dl-kegiatan')?.value || '').trim();
        const tmp = (document.getElementById('prs-dl-tempat')?.value || '').trim();
        return keg.length > 0 && tmp.length > 0;
      }
      if (state.subKategori === 'Pulang') {
        const catatan = document.getElementById('prs-dl-catatan')?.value || '';
        // Wajib minimal 30 kata sebelum tombol kirim aktif
        return hitungJumlahKata(catatan) >= MIN_WORDS_DL_PULANG;
      }
    }

    return false;
  }

  function updateSubmitButtonState() {
    const btn = document.getElementById('prs-btn-submit');
    if (!btn) return;
    btn.disabled = !isFormReadyToSubmit();
  }

  // ==========================================================================
  // 10. PROSES PENGIRIMAN PRESENSI (VALIDASI + ANTI-DUPLIKASI + OFFLINE QUEUE)
  // ==========================================================================

  async function handleSubmit(e) {
    e.preventDefault();
    if (state.isSubmitting) return;

    showGlobalAlert('', '');

    // 1. Validasi Guru & Foto
    if (!state.selectedGuru) {
      showGlobalAlert('error', 'Silakan pilih Nama Guru terlebih dahulu.');
      return;
    }
    if (!state.capturedPhoto) {
      showGlobalAlert('error', 'Foto presensi live wajib diambil terlebih dahulu.');
      return;
    }
    if (!state.kategori) {
      showGlobalAlert('error', 'Silakan pilih kategori kehadiran.');
      return;
    }

    // 2. Validasi Radius KETAT untuk kategori Hadir (<= 500 meter)
    if (state.kategori === 'Hadir') {
      if (!state.subKategori) {
        showGlobalAlert('error', 'Pilih sesi Datang atau Pulang untuk kategori Hadir.');
        return;
      }
      if (state.gps.status !== 'ready' || state.gps.distance === null) {
        playWarningSound();
        showGlobalAlert('error', 'Lokasi GPS belum terdeteksi. Tekan "Refresh GPS" terlebih dahulu.');
        return;
      }
      if (state.gps.distance > state.school.radius) {
        const msg = `Anda di luar radius sekolah (jarak Anda: ${state.gps.distance} meter)`;
        playWarningSound();
        updateRadiusWarningUI(false);
        showGlobalAlert('error', msg);
        return;
      }
    }

    // 3. Validasi Field Khusus per Kategori
    let keterangan = '';
    let tempatKegiatan = '';

    if (state.kategori === 'Sakit') {
      keterangan = (document.getElementById('prs-ket-sakit')?.value || '').trim();
      if (!keterangan) {
        showGlobalAlert('error', 'Kolom keterangan sakit wajib diisi.');
        return;
      }
    } else if (state.kategori === 'Izin') {
      keterangan = (document.getElementById('prs-ket-izin')?.value || '').trim();
      if (!keterangan) {
        showGlobalAlert('error', 'Kolom keterangan izin wajib diisi.');
        return;
      }
    } else if (state.kategori === 'Dinas Luar') {
      if (!state.subKategori) {
        showGlobalAlert('error', 'Pilih sesi Datang atau Pulang untuk Dinas Luar.');
        return;
      }
      if (state.subKategori === 'Datang') {
        keterangan = (document.getElementById('prs-dl-kegiatan')?.value || '').trim();
        tempatKegiatan = (document.getElementById('prs-dl-tempat')?.value || '').trim();
        if (!keterangan || !tempatKegiatan) {
          showGlobalAlert('error', 'Keterangan Kegiatan dan Tempat Kegiatan wajib diisi.');
          return;
        }
      } else if (state.subKategori === 'Pulang') {
        keterangan = (document.getElementById('prs-dl-catatan')?.value || '').trim();
        const jumlahKata = hitungJumlahKata(keterangan);
        if (jumlahKata < MIN_WORDS_DL_PULANG) {
          showGlobalAlert(
            'error',
            `Catatan kegiatan Dinas Luar Pulang minimal ${MIN_WORDS_DL_PULANG} kata (saat ini: ${jumlahKata} kata).`
          );
          return;
        }
      }
    }

    // 4. Kunci tombol & Cek Anti-Duplikasi Harian (Lokal + Server)
    state.isSubmitting = true;
    const submitBtn = document.getElementById('prs-btn-submit');
    if (submitBtn) {
      submitBtn.disabled = true;
      submitBtn.textContent = 'Memeriksa & Mengirim...';
    }

    try {
      const nowWib = getWibNow();
      const subKatFinal = state.kategori === 'Hadir' || state.kategori === 'Dinas Luar' ? state.subKategori : '';
      const jenisKey = buildJenisKey(state.kategori, subKatFinal);
      const uniqueKey = `${nowWib.tanggalISO}__${state.selectedGuru.id}__${jenisKey}`;

      // Cek duplikasi lokal
      const localDup = await SyncBridge.checkDuplicateLocal(
        nowWib.tanggalISO,
        state.selectedGuru.id,
        state.selectedGuru.nip,
        jenisKey
      );
      if (localDup.duplicate) {
        playWarningSound();
        showGlobalAlert(
          'error',
          `Duplikasi ditolak (${localDup.source}): ${state.selectedGuru.nama} sudah mengirim ${formatJenisLabel(jenisKey)} hari ini (${nowWib.tanggalISO}).`
        );
        return;
      }

      // Cek duplikasi server (jika online)
      const serverDup = await SyncBridge.checkDuplicateServer({
        tanggal: nowWib.tanggalISO,
        guru_id: state.selectedGuru.id,
        nip: state.selectedGuru.nip,
        kategori: state.kategori,
        sub_kategori: subKatFinal,
        jenis_key: jenisKey
      });
      if (serverDup.duplicate) {
        playWarningSound();
        showGlobalAlert(
          'error',
          `Duplikasi ditolak (server): ${state.selectedGuru.nama} sudah tercatat ${formatJenisLabel(jenisKey)} pada ${nowWib.tanggalISO}.`
        );
        return;
      }

      // 5. Susun Paket Presensi Lengkap (dengan waktu kejadian asli waktu_wib)
      const payload = {
        local_id: `PRS-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        unique_key: uniqueKey,
        tanggal: nowWib.tanggalISO,
        waktu_wib: nowWib.waktuWIB,
        guru_id: state.selectedGuru.id,
        nama_guru: state.selectedGuru.nama,
        nip: state.selectedGuru.nip,
        kategori: state.kategori,
        sub_kategori: subKatFinal,
        jenis_key: jenisKey,
        keterangan,
        tempat_kegiatan: tempatKegiatan,
        latitude: Number.isFinite(state.gps.lat) ? formatCoord6(state.gps.lat) : '',
        longitude: Number.isFinite(state.gps.lng) ? formatCoord6(state.gps.lng) : '',
        jarak_meter: state.gps.distance !== null ? state.gps.distance : '',
        status_radius:
          state.kategori === 'Hadir'
            ? state.gps.inRadius
              ? 'Di Dalam Radius'
              : 'Di Luar Radius'
            : 'Bebas Radius',
        foto_base64: state.capturedPhoto,
        foto_size_kb: state.capturedSizeKB,
        user_agent: navigator.userAgent
      };

      const result = await SyncBridge.submitPresensi(payload);

      if (!result.ok && result.duplicate) {
        playWarningSound();
        showGlobalAlert(
          'error',
          result.message || `Presensi ${formatJenisLabel(jenisKey)} hari ini sudah tercatat di server.`
        );
        return;
      }

      if (result.offline) {
        showGlobalAlert('warning', 'Tersimpan offline, akan otomatis terkirim saat sinyal kembali');
      } else {
        showGlobalAlert(
          'success',
          `Presensi ${formatJenisLabel(jenisKey)} atas nama ${state.selectedGuru.nama} berhasil dikirim (${nowWib.waktuWIB} WIB).`
        );
      }

      resetFormAfterSubmit();
      await renderGuruDailyUsage();
    } catch (err) {
      console.error('[Presensi] Error submit:', err);
      showGlobalAlert('error', `Terjadi kesalahan: ${err.message || 'Gagal memproses presensi.'}`);
    } finally {
      state.isSubmitting = false;
      if (submitBtn) submitBtn.textContent = 'Kirim Presensi';
      updateSubmitButtonState();
    }
  }

  function resetFormAfterSubmit() {
    state.kategori = '';
    state.subKategori = '';
    state.capturedPhoto = null;
    state.capturedSizeKB = 0;

    document.querySelectorAll('#prs-kat-group .prs-radio-card, #prs-sub-group .prs-radio-card').forEach((el) => {
      el.classList.remove('is-selected');
    });

    ['prs-ket-sakit', 'prs-ket-izin', 'prs-dl-kegiatan', 'prs-dl-tempat', 'prs-dl-catatan'].forEach((id) => {
      const el = document.getElementById(id);
      if (el) el.value = '';
    });

    updateDynamicFields();
    if (state.isActive) startCamera();
  }

  // ==========================================================================
  // 11. EVENT BINDING & AUTO-STOP KAMERA SAAT PINDAH MENU
  // ==========================================================================

  function bindUIEvents() {
    // Refresh GPS
    document.getElementById('prs-btn-refresh-gps')?.addEventListener('click', () => {
      startGPS();
    });

    // Kontrol Kamera
    document.getElementById('prs-btn-switch-cam')?.addEventListener('click', switchCamera);
    document.getElementById('prs-btn-capture')?.addEventListener('click', capturePhoto);
    document.getElementById('prs-btn-retake')?.addEventListener('click', retakePhoto);

    // Searchable Guru Dropdown
    const guruInput = document.getElementById('prs-guru-search');
    const guruDropdown = document.getElementById('prs-guru-dropdown');

    if (guruInput && guruDropdown) {
      guruInput.addEventListener('focus', () => {
        renderGuruDropdown(guruInput.value);
        guruDropdown.classList.add('is-open');
      });

      guruInput.addEventListener('input', () => {
        state.selectedGuru = null;
        const hiddenId = document.getElementById('prs-guru-id');
        if (hiddenId) hiddenId.value = '';
        renderGuruDropdown(guruInput.value);
        guruDropdown.classList.add('is-open');
        updateSubmitButtonState();
      });

      guruDropdown.addEventListener('click', (e) => {
        const item = e.target.closest('.prs-dropdown-item[data-guru-id]');
        if (!item) return;
        selectGuruById(item.getAttribute('data-guru-id'));
      });

      document.addEventListener('click', (e) => {
        if (!e.target.closest('#prs-guru-search') && !e.target.closest('#prs-guru-dropdown')) {
          guruDropdown.classList.remove('is-open');
        }
      });
    }

    // Kategori Kehadiran
    document.getElementById('prs-kat-group')?.addEventListener('click', (e) => {
      const card = e.target.closest('.prs-radio-card[data-kat]');
      if (!card) return;
      state.kategori = card.getAttribute('data-kat');
      state.subKategori = '';

      document.querySelectorAll('#prs-kat-group .prs-radio-card').forEach((c) => {
        c.classList.toggle('is-selected', c === card);
      });
      document.querySelectorAll('#prs-sub-group .prs-radio-card').forEach((c) => {
        c.classList.remove('is-selected');
      });

      updateDynamicFields();
    });

    // Sub-Kategori (Datang / Pulang)
    document.getElementById('prs-sub-group')?.addEventListener('click', (e) => {
      const card = e.target.closest('.prs-radio-card[data-sub]');
      if (!card) return;
      state.subKategori = card.getAttribute('data-sub');

      document.querySelectorAll('#prs-sub-group .prs-radio-card').forEach((c) => {
        c.classList.toggle('is-selected', c === card);
      });

      updateDynamicFields();
    });

    // Input teks validasi real-time
    ['prs-ket-sakit', 'prs-ket-izin', 'prs-dl-kegiatan', 'prs-dl-tempat'].forEach((id) => {
      document.getElementById(id)?.addEventListener('input', updateSubmitButtonState);
    });

    document.getElementById('prs-dl-catatan')?.addEventListener('input', () => {
      updateWordCounter();
      updateSubmitButtonState();
    });

    // Form Submit
    document.getElementById('prs-form')?.addEventListener('submit', handleSubmit);
  }

  function isElementVisible(el) {
    if (!el) return false;
    if (el.hidden) return false;
    const style = global.getComputedStyle(el);
    return style.display !== 'none' && style.visibility !== 'hidden';
  }

  function setupLifecycleGuards() {
    if (state.boundHandlers) return;
    state.boundHandlers = true;

    // 1. Deteksi status online/offline
    global.addEventListener('online', updateNetworkBadge);
    global.addEventListener('offline', updateNetworkBadge);

    // 2. Refresh data otomatis saat js/sync.js selesai sinkronisasi
    const onSyncDone = async () => {
      state.school = await SyncBridge.getSchoolLocation();
      await refreshGuruList();
      if (state.gps.status === 'ready') {
        state.gps.distance = hitungJarakHaversine(
          state.gps.lat,
          state.gps.lng,
          state.school.lat,
          state.school.lng
        );
        state.gps.inRadius =
          state.gps.distance !== null && state.gps.distance <= state.school.radius;
        updateGpsUI();
      }
    };
    global.addEventListener('sync:completed', onSyncDone);
    global.addEventListener('sync:updated', onSyncDone);

    // 3. Matikan kamera saat tab/aplikasi masuk background atau ditutup
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) {
        stopCamera();
      } else if (state.isActive && !state.capturedPhoto && isElementVisible(state.container)) {
        startCamera();
      }
    });
    global.addEventListener('pagehide', () => PresensiModule.deactivate());
    global.addEventListener('beforeunload', () => PresensiModule.deactivate());

    // 4. Dengarkan event perpindahan menu dari index.html (SPA router / nav tabs)
    const onMenuSwitch = (e) => {
      const target = String(e.detail?.menu || e.detail?.page || e.detail?.tab || e.detail || '').toLowerCase();
      if (target && !target.includes('presensi')) {
        PresensiModule.deactivate();
      } else if (target.includes('presensi')) {
        PresensiModule.activate();
      }
    };
    global.addEventListener('menu:change', onMenuSwitch);
    global.addEventListener('nav:change', onMenuSwitch);
    global.addEventListener('route:change', onMenuSwitch);

    // 5. Fallback klik tombol navigasi di index.html
    document.addEventListener('click', (e) => {
      const navBtn = e.target.closest('[data-menu], [data-page], [data-tab], [data-target]');
      if (!navBtn) return;
      const dest = (
        navBtn.getAttribute('data-menu') ||
        navBtn.getAttribute('data-page') ||
        navBtn.getAttribute('data-tab') ||
        navBtn.getAttribute('data-target') ||
        ''
      ).toLowerCase();
      if (!dest) return;
      if (dest.includes('presensi')) {
        setTimeout(() => PresensiModule.activate(), 0);
      } else if (state.isActive) {
        PresensiModule.deactivate();
      }
    });
  }

  function observeContainerVisibility(container) {
    if (state.visibilityObserver) {
      state.visibilityObserver.disconnect();
      state.visibilityObserver = null;
    }
    if (!container || typeof MutationObserver === 'undefined') return;

    state.visibilityObserver = new MutationObserver(() => {
      const visible = isElementVisible(container);
      if (!visible && state.isActive) {
        PresensiModule.deactivate();
      } else if (visible && !state.isActive) {
        PresensiModule.activate();
      }
    });

    state.visibilityObserver.observe(container, {
      attributes: true,
      attributeFilter: ['class', 'style', 'hidden']
    });
  }

  // ==========================================================================
  // 12. PUBLIC API (TERHUBUNG DENGAN index.html)
  // ==========================================================================

  function resolveContainer(selectorOrEl) {
    if (selectorOrEl instanceof HTMLElement) return selectorOrEl;
    if (typeof selectorOrEl === 'string') return document.querySelector(selectorOrEl);
    return (
      document.getElementById('menu-presensi') ||
      document.getElementById('page-presensi') ||
      document.getElementById('view-presensi') ||
      document.getElementById('presensi-container') ||
      document.querySelector('[data-section="presensi"]')
    );
  }

  const PresensiModule = {
    async init(selectorOrEl) {
      injectStyles();
      const container = resolveContainer(selectorOrEl);
      if (!container) {
        console.warn('[Presensi] Container Menu Presensi tidak ditemukan di index.html.');
        return;
      }

      state.container = container;
      renderLayout(container);
      bindUIEvents();
      setupLifecycleGuards();
      observeContainerVisibility(container);

      state.school = await SyncBridge.getSchoolLocation();
      await refreshGuruList();
      updateNetworkBadge();

      if (isElementVisible(container)) {
        this.activate();
      }
    },

    async activate() {
      if (!state.container) {
        await this.init();
        return;
      }
      if (state.isActive) return;

      state.isActive = true;
      state.school = await SyncBridge.getSchoolLocation();
      await refreshGuruList();
      updateNetworkBadge();
      startClock();
      startGPS();
      if (!state.capturedPhoto) {
        startCamera();
      }
    },

    deactivate() {
      state.isActive = false;
      stopCamera(); // Pastikan track.stop() terpanggil segera
      stopGPS();
      stopClock();
    },

    stopCamera,
    refreshGuruList,
    hitungJarakHaversine,
    sanitizeDecimal
  };

  global.PresensiModule = PresensiModule;

  // Auto-init saat DOM siap
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => PresensiModule.init());
  } else {
    PresensiModule.init();
  }
})(window);