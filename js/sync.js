/**
 * ============================================================================
 * SYNC ENGINE & INDEXEDDB STORAGE - PRESENSI GURU SMP N 1 MEKARJAYA
 * Fitur:
 * - Penyimpanan lokal berkapasitas besar di IndexedDB (muat foto Base64 offline)
 * - Komunikasi Anti-CORS ke Google Apps Script (text/plain;charset=utf-8 + redirect: follow)
 * - Auto-sync antrean presensi saat event 'online' & interval berkala
 * - Deteksi perubahan config_version otomatis untuk propagasi logo/judul/guru/lokasi
 * ============================================================================
 */

(function () {
  'use strict';

  const DB_NAME = 'PresensiSMPN1MekarjayaDB';
  const DB_VERSION = 1;
  const STORE_META = 'meta';
  const STORE_TEACHERS = 'teachers';
  const STORE_QUEUE = 'attendance_queue';

  const SyncEngine = {
    db: null,
    state: {
      settings: Object.assign({}, window.APP_CONFIG.DEFAULT_SETTINGS),
      teachers: [],
      todayAttendance: [],
      pendingQueue: [],
      serverTimeWib: '',
      todayIso: '',
      isFlushing: false
    },
    intervalId: null,

    /**
     * Membuka koneksi IndexedDB & memuat cache awal ke memori
     */
    async init() {
      this.db = await this.openDatabase();

      const savedSettings = await this.getMeta('settings');
      if (savedSettings && typeof savedSettings === 'object') {
        this.state.settings = Object.assign({}, window.APP_CONFIG.DEFAULT_SETTINGS, savedSettings);
      }

      const savedToday = await this.getMeta('today_attendance');
      if (Array.isArray(savedToday)) {
        this.state.todayAttendance = savedToday;
      }

      this.state.teachers = await this.getAllFromStore(STORE_TEACHERS);
      this.state.pendingQueue = await this.getAllFromStore(STORE_QUEUE);

      this.bindNetworkListeners();
      this.emitStatusChanged();
      return this.state;
    },

    openDatabase() {
      return new Promise((resolve, reject) => {
        const request = indexedDB.open(DB_NAME, DB_VERSION);

        request.onupgradeneeded = (event) => {
          const db = event.target.result;
          if (!db.objectStoreNames.contains(STORE_META)) {
            db.createObjectStore(STORE_META, { keyPath: 'key' });
          }
          if (!db.objectStoreNames.contains(STORE_TEACHERS)) {
            db.createObjectStore(STORE_TEACHERS, { keyPath: 'id' });
          }
          if (!db.objectStoreNames.contains(STORE_QUEUE)) {
            db.createObjectStore(STORE_QUEUE, { keyPath: 'client_uuid' });
          }
        };

        request.onsuccess = (event) => resolve(event.target.result);
        request.onerror = (event) => reject(event.target.error || new Error('Gagal membuka IndexedDB.'));
      });
    },

    // ========================================================================
    // INDEXEDDB LOW-LEVEL HELPERS
    // ========================================================================
    getMeta(key) {
      return new Promise((resolve, reject) => {
        const tx = this.db.transaction(STORE_META, 'readonly');
        const req = tx.objectStore(STORE_META).get(key);
        req.onsuccess = () => resolve(req.result ? req.result.value : null);
        req.onerror = () => reject(req.error);
      });
    },

    setMeta(key, value) {
      return new Promise((resolve, reject) => {
        const tx = this.db.transaction(STORE_META, 'readwrite');
        tx.objectStore(STORE_META).put({ key, value, updated_at: Date.now() });
        tx.oncomplete = () => resolve(true);
        tx.onerror = () => reject(tx.error);
      });
    },

    getAllFromStore(storeName) {
      return new Promise((resolve, reject) => {
        const tx = this.db.transaction(storeName, 'readonly');
        const req = tx.objectStore(storeName).getAll();
        req.onsuccess = () => resolve(req.result || []);
        req.onerror = () => reject(req.error);
      });
    },

    replaceTeachersInDb(teachersArray) {
      return new Promise((resolve, reject) => {
        const tx = this.db.transaction(STORE_TEACHERS, 'readwrite');
        const store = tx.objectStore(STORE_TEACHERS);
        store.clear();
        (teachersArray || []).forEach((t) => {
          if (t && t.id) store.put(t);
        });
        tx.oncomplete = () => resolve(true);
        tx.onerror = () => reject(tx.error);
      });
    },

    putQueueItem(record) {
      return new Promise((resolve, reject) => {
        const tx = this.db.transaction(STORE_QUEUE, 'readwrite');
        tx.objectStore(STORE_QUEUE).put(record);
        tx.oncomplete = () => resolve(true);
        tx.onerror = () => reject(tx.error);
      });
    },

    deleteQueueItem(clientUuid) {
      return new Promise((resolve, reject) => {
        const tx = this.db.transaction(STORE_QUEUE, 'readwrite');
        tx.objectStore(STORE_QUEUE).delete(clientUuid);
        tx.oncomplete = () => resolve(true);
        tx.onerror = () => reject(tx.error);
      });
    },

    // ========================================================================
    // STATUS AUTENTIKASI PERANGKAT (FIRST TIME SETUP)
    // ========================================================================
    async isDeviceAuthorized() {
      const val = await this.getMeta('device_authorized');
      return val === true;
    },

    async setDeviceAuthorized(flag) {
      await this.setMeta('device_authorized', Boolean(flag));
    },

    // ========================================================================
    // ANTI-CORS API CLIENT (WAJIB text/plain;charset=utf-8 & redirect: follow)
    // ========================================================================
    async apiPost(action, payload = {}, customUrl = null) {
      const apiUrl = customUrl || window.getActiveApiUrl();
      if (!apiUrl || apiUrl.includes('GANTI_DENGAN_ID_DEPLOY_ANDA')) {
        throw new Error('URL Server Web App belum dikonfigurasi pada config.js.');
      }

      const controller = new AbortController();
      const timeoutId = setTimeout(
        () => controller.abort(),
        window.APP_CONFIG.REQUEST_TIMEOUT_MS || 25000
      );

      try {
        const response = await fetch(apiUrl, {
          method: 'POST',
          headers: {
            'Content-Type': 'text/plain;charset=utf-8'
          },
          redirect: 'follow',
          body: JSON.stringify({
            action: action,
            payload: payload
          }),
          signal: controller.signal
        });

        clearTimeout(timeoutId);

        if (!response.ok) {
          throw new Error('Server merespons dengan status HTTP ' + response.status);
        }

        const text = await response.text();
        let data;
        try {
          data = JSON.parse(text);
        } catch (_) {
          throw new Error('Respons server bukan JSON valid. Pastikan deploy Web App diakses oleh "Anyone".');
        }

        if (data && data.status === 'error') {
          const err = new Error(data.message || 'Permintaan ditolak oleh server.');
          err.serverData = data;
          throw err;
        }

        return data;
      } catch (err) {
        clearTimeout(timeoutId);
        if (err.name === 'AbortError') {
          throw new Error('Waktu koneksi ke server habis (timeout).');
        }
        throw err;
      }
    },

    // ========================================================================
    // BOOTSTRAP & AUTO-PROPAGASI CONFIG_VERSION
    // ========================================================================
    async bootstrap(forceApply = false) {
      if (!navigator.onLine) {
        return { offline: true, settings: this.state.settings };
      }

      const data = await this.apiPost('bootstrap', {});
      if (!data || data.status !== 'success') {
        throw new Error('Gagal memuat bootstrap server.');
      }

      const localVersion = String(this.state.settings.config_version || '0');
      const serverSettings = data.settings || {};
      const serverVersion = String(serverSettings.config_version || '0');

      const hasConfigUpdate = forceApply || serverVersion !== localVersion;

      // Propagasi otomatis URL server baru jika diisi admin di server
      if (
        serverSettings.active_server_url &&
        /^https:\/\/script\.google\.com\/macros\/s\/.+\/exec$/i.test(serverSettings.active_server_url.trim()) &&
        serverSettings.active_server_url.trim() !== window.getActiveApiUrl()
      ) {
        window.setActiveApiUrl(serverSettings.active_server_url.trim());
      }

      if (hasConfigUpdate) {
        this.state.settings = Object.assign({}, window.APP_CONFIG.DEFAULT_SETTINGS, serverSettings);
        await this.setMeta('settings', this.state.settings);
      }

      if (Array.isArray(data.teachers)) {
        this.state.teachers = data.teachers;
        await this.replaceTeachersInDb(data.teachers);
      }

      if (Array.isArray(data.today_attendance)) {
        this.state.todayAttendance = data.today_attendance;
        await this.setMeta('today_attendance', data.today_attendance);
      }

      this.state.serverTimeWib = data.server_time_wib || '';
      this.state.todayIso = data.today_iso || '';

      window.dispatchEvent(
        new CustomEvent('presensi:config-updated', {
          detail: {
            settings: this.state.settings,
            teachers: this.state.teachers,
            todayAttendance: this.state.todayAttendance
          }
        })
      );

      this.emitStatusChanged();
      return data;
    },

    // ========================================================================
    // ANTREAN PRESENSI OFFLINE & AUTO-SYNC
    // ========================================================================
    async enqueueAttendance(attendancePayload) {
      const record = Object.assign(
        {
          client_uuid: this.generateUuid(),
          queued_at: Date.now(),
          retry_count: 0,
          last_error: ''
        },
        attendancePayload
      );

      await this.putQueueItem(record);
      this.state.pendingQueue = await this.getAllFromStore(STORE_QUEUE);
      this.emitStatusChanged();

      // Jika sedang online, langsung coba kirim ke server
      if (navigator.onLine) {
        try {
          const result = await this.syncSingleQueueItem(record);
          return { synced: true, result };
        } catch (err) {
          // Jika ditolak permanen oleh aturan bisnis server (misal sudah absen 2x), hapus dari antrean dan lempar error
          if (err.serverData && !err.serverData.retryable) {
            await this.deleteQueueItem(record.client_uuid);
            this.state.pendingQueue = await this.getAllFromStore(STORE_QUEUE);
            this.emitStatusChanged();
            throw err;
          }
          // Jika kendala jaringan/server sibuk, tetap simpan di antrean offline
          return { synced: false, queued: true, error: err.message, record };
        }
      }

      return { synced: false, queued: true, record };
    },

    async syncSingleQueueItem(item) {
      const res = await this.apiPost('submitAttendance', item);
      await this.deleteQueueItem(item.client_uuid);
      this.state.pendingQueue = await this.getAllFromStore(STORE_QUEUE);

      if (res && res.record) {
        const exists = this.state.todayAttendance.some((r) => r.client_uuid === res.record.client_uuid);
        if (!exists) {
          this.state.todayAttendance.push(res.record);
          await this.setMeta('today_attendance', this.state.todayAttendance);
        }
      }

      this.emitStatusChanged();
      return res;
    },

    async flushQueue() {
      if (!navigator.onLine || this.state.isFlushing) return { sent: 0, failed: 0 };

      this.state.pendingQueue = await this.getAllFromStore(STORE_QUEUE);
      if (this.state.pendingQueue.length === 0) return { sent: 0, failed: 0 };

      this.state.isFlushing = true;
      this.emitStatusChanged();

      let sent = 0;
      let failed = 0;

      // Urutkan FIFO berdasarkan waktu antre
      const items = [...this.state.pendingQueue].sort((a, b) => (a.queued_at || 0) - (b.queued_at || 0));

      for (const item of items) {
        if (!navigator.onLine) break;
        try {
          await this.syncSingleQueueItem(item);
          sent += 1;
        } catch (err) {
          if (err.serverData && !err.serverData.retryable) {
            // Ditolak permanen oleh validasi server (misal duplikasi aturan harian)
            await this.deleteQueueItem(item.client_uuid);
          } else {
            item.retry_count = (item.retry_count || 0) + 1;
            item.last_error = err.message || 'Gagal kirim';
            await this.putQueueItem(item);
            failed += 1;
          }
        }
      }

      this.state.pendingQueue = await this.getAllFromStore(STORE_QUEUE);
      this.state.isFlushing = false;
      this.emitStatusChanged();

      if (sent > 0 && window.App && window.App.ui) {
        window.App.ui.toast(`${sent} data presensi tertunda berhasil disinkronkan ke server.`, 'success');
      }

      return { sent, failed };
    },

    bindNetworkListeners() {
      window.addEventListener('online', async () => {
        this.emitStatusChanged();
        await this.flushQueue();
        await this.bootstrap(false).catch(() => {});
      });

      window.addEventListener('offline', () => {
        this.emitStatusChanged();
      });
    },

    startBackgroundSync() {
      if (this.intervalId) clearInterval(this.intervalId);
      const ms = window.APP_CONFIG.SYNC_INTERVAL_MS || 45000;
      this.intervalId = setInterval(async () => {
        if (!navigator.onLine) return;
        await this.flushQueue();
        await this.bootstrap(false).catch(() => {});
      }, ms);
    },

    // ========================================================================
    // GETTERS & UTILITAS
    // ========================================================================
    getSettings() {
      return Object.assign({}, this.state.settings);
    },

    getTeachers() {
      return [...this.state.teachers];
    },

    getTodayAttendance() {
      return [...this.state.todayAttendance];
    },

    getPendingQueue() {
      return [...this.state.pendingQueue];
    },

    getPendingCount() {
      return this.state.pendingQueue.length;
    },

    generateUuid() {
      if (window.crypto && typeof window.crypto.randomUUID === 'function') {
        return window.crypto.randomUUID();
      }
      return 'uuid-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);
    },

    emitStatusChanged() {
      window.dispatchEvent(
        new CustomEvent('presensi:status-changed', {
          detail: {
            online: navigator.onLine,
            pendingCount: this.state.pendingQueue.length,
            isFlushing: this.state.isFlushing
          }
        })
      );
    }
  };

  window.SyncEngine = SyncEngine;
})();