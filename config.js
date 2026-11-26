/**
 * ============================================================================
 * KONFIGURASI UTAMA FRONTEND - PRESENSI GURU SMP N 1 MEKARJAYA
 * ============================================================================
 */

window.APP_CONFIG = {
  // TEMPELKAN URL WEB APP (/exec) HASIL DEPLOY TAHAP 1 DI SINI:
  DEFAULT_API_URL: 'https://script.google.com/macros/s/AKfycbxxyFR9dGTAGurtI7L2bd7WsiWxj1m3kSZNhdprxZm8nX9WaovuJ5KV0OqHgaK1AhgTlg/exec',

  // Identitas bawaan (fallback saat offline pertama kali sebelum bootstrap)
  DEFAULT_SETTINGS: {
    app_title: 'Presensi Guru',
    app_subtitle: 'SMP N 1 Mekarjaya',
    splash_title: 'PRESENSI GURU',
    splash_subtitle: 'SMP N 1 Mekarjaya',
    logo_sekolah_url: '',
    logo_pemkab_url: '',
    center_lat: '-6.312450',
    center_lng: '107.291840',
    radius_meters: '500',
    location_locked: 'false',
    active_server_url: '',
    config_version: '0'
  },

  // Aset lokal statis untuk fallback offline & ikon Open Graph
  LOCAL_ASSETS: {
    LOGO_SEKOLAH: './assets/logo-sekolah.png',
    LOGO_PEMKAB: './assets/logo-pemkab.png'
  },

  // Kunci penyimpanan sinkronisasi
  STORAGE_KEYS: {
    API_URL_OVERRIDE: 'presensi_smpn1_api_url_v1'
  },

  // Interval pemeriksaan sinkronisasi otomatis (milidetik)
  SYNC_INTERVAL_MS: 45000,
  REQUEST_TIMEOUT_MS: 25000
};

/**
 * Mengambil URL Server GAS yang aktif dengan prioritas:
 * 1. Parameter URL (?api=https://...) untuk propagasi pindah server instan
 * 2. Override tersimpan di perangkat (hasil pembaruan Admin)
 * 3. DEFAULT_API_URL pada config.js
 */
window.getActiveApiUrl = function () {
  try {
    const params = new URLSearchParams(window.location.search);
    const apiFromQuery = params.get('api');
    if (apiFromQuery && /^https:\/\/script\.google\.com\/macros\/s\/.+\/exec$/i.test(apiFromQuery.trim())) {
      const cleanUrl = apiFromQuery.trim();
      localStorage.setItem(window.APP_CONFIG.STORAGE_KEYS.API_URL_OVERRIDE, cleanUrl);
      // Bersihkan query ?api= dari address bar agar link tetap rapi
      params.delete('api');
      const remaining = params.toString();
      const newUrl = window.location.pathname + (remaining ? '?' + remaining : '') + window.location.hash;
      window.history.replaceState({}, document.title, newUrl);
      return cleanUrl;
    }

    const saved = localStorage.getItem(window.APP_CONFIG.STORAGE_KEYS.API_URL_OVERRIDE);
    if (saved && saved.trim().startsWith('https://')) {
      return saved.trim();
    }
  } catch (err) {
    console.warn('Gagal membaca override URL API:', err);
  }
  return window.APP_CONFIG.DEFAULT_API_URL;
};

window.setActiveApiUrl = function (newUrl) {
  const clean = String(newUrl || '').trim();
  if (!clean) {
    localStorage.removeItem(window.APP_CONFIG.STORAGE_KEYS.API_URL_OVERRIDE);
    return window.APP_CONFIG.DEFAULT_API_URL;
  }
  localStorage.setItem(window.APP_CONFIG.STORAGE_KEYS.API_URL_OVERRIDE, clean);
  return clean;
};