/**
 * ============================================================================
 * MENU 1: PANEL ADMIN - PRESENSI GURU SMP N 1 MEKARJAYA
 * Fitur:
 * - Terkunci otomatis dengan kode akses Admin (default: diwantara02)
 * - Auto-lock seketika saat pengguna berpindah ke menu lain
 * - Ganti Kode Akses Awal & Admin terpisah
 * - Ganti Logo Sekolah & Pemkab (kompresi klien maks 400px sebelum upload)
 * - Ganti Judul Splash Screen & Judul Program
 * - CRUD Data Guru (Nama Utama, NIP di bawahnya, konfirmasi hapus)
 * - Pengaturan Lokasi Pusat ANTI-ERROR (tidak berubah otomatis saat menu dibuka)
 * - Terapkan Link Web App & Salin Link Propagasi Guru (?api=...)
 * - Reset Sistem Parsial & Total (konfirmasi ketik "RESET")
 * ============================================================================
 */

(function () {
  'use strict';

  const AdminModule = {
    isUnlocked: false,
    sessionAdminCode: '', // Hanya hidup di RAM, dihapus total saat lock()
    activeSection: 'guru', // 'guru' | 'tampilan' | 'lokasi' | 'keamanan' | 'server'
    teacherSearch: '',
    locationEditUnlocked: false,
    lastGpsAccuracy: null,
    draftLat: '',
    draftLng: '',
    containerRef: null,

    /**
     * Kunci kembali Panel Admin (dipanggil otomatis saat pindah menu)
     */
    lock() {
      this.isUnlocked = false;
      this.sessionAdminCode = '';
      this.locationEditUnlocked = false;
      this.lastGpsAccuracy = null;
      this.draftLat = '';
      this.draftLng = '';
    },

    render(container) {
      this.containerRef = container;
      if (!this.isUnlocked) {
        this.renderLockedView(container);
      } else {
        this.renderUnlockedDashboard(container);
      }
    },

    refreshViewIfUnlocked() {
      if (this.isUnlocked && this.containerRef) {
        this.renderUnlockedDashboard(this.containerRef);
      }
    },

    // ========================================================================
    // TAMPILAN TERKUNCI (GERBANG KODE AKSES ADMIN)
    // ========================================================================
    renderLockedView(container) {
      const ui = window.App.ui;
      container.innerHTML = `
        <div class="rounded-3xl bg-white border border-slate-200 p-6 shadow-sm animate-fade-up">
          <div class="flex flex-col items-center text-center">
            <div class="flex h-16 w-16 items-center justify-center rounded-2xl bg-slate-900 text-amber-400 shadow-lg shadow-slate-900/20">
              <svg class="h-8 w-8" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="1.9">
                <path stroke-linecap="round" stroke-linejoin="round" d="M16.5 10.5V6.75a4.5 4.5 0 10-9 0v3.75m-.75 11.25h10.5a2.25 2.25 0 002.25-2.25v-6.75a2.25 2.25 0 00-2.25-2.25H6.75a2.25 2.25 0 00-2.25 2.25v6.75a2.25 2.25 0 002.25 2.25z" />
              </svg>
            </div>
            <h2 class="mt-4 text-lg font-extrabold text-slate-900">Panel Admin Terkunci</h2>
            <p class="mt-1 text-xs text-slate-500 max-w-xs leading-relaxed">
              Masukkan kode akses Admin untuk mengelola data guru, logo, titik lokasi sekolah, dan pengaturan server. Panel otomatis terkunci kembali saat Anda berpindah menu.
            </p>
          </div>

          <form id="admin-unlock-form" class="mt-6 space-y-3.5">
            <div>
              <label for="admin-code-input" class="block text-xs font-bold uppercase tracking-wide text-slate-600 mb-1.5">
                Kode Akses Admin
              </label>
              <input
                id="admin-code-input"
                type="password"
                autocomplete="off"
                required
                placeholder="Masukkan kode Admin..."
                class="w-full rounded-xl border border-slate-300 bg-slate-50 px-4 py-3 text-sm font-semibold text-slate-900 focus:border-brand-600 focus:bg-white focus:outline-none focus:ring-4 focus:ring-brand-500/15"
              />
            </div>

            <div id="admin-unlock-error" class="hidden rounded-xl bg-rose-50 border border-rose-200 px-3.5 py-2.5 text-xs font-semibold text-rose-700"></div>

            <button
              id="admin-unlock-btn"
              type="submit"
              class="w-full rounded-xl bg-slate-900 px-4 py-3 text-sm font-bold text-white shadow-md hover:bg-slate-800 active:scale-[0.99] transition disabled:opacity-60"
            >
              Buka Kunci Panel Admin
            </button>
          </form>
        </div>
      `;

      const form = document.getElementById('admin-unlock-form');
      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        window.App.sound.playClick();

        if (!navigator.onLine) {
          ui.toast('Koneksi internet diperlukan untuk verifikasi akses Admin.', 'warning');
          return;
        }

        const input = document.getElementById('admin-code-input');
        const errBox = document.getElementById('admin-unlock-error');
        const btn = document.getElementById('admin-unlock-btn');
        const code = (input.value || '').trim();

        errBox.classList.add('hidden');
        btn.disabled = true;
        btn.textContent = 'Memverifikasi...';

        try {
          const res = await window.App.sync.apiPost('verifyCode', {
            code: code,
            role: 'admin'
          });

          if (res && res.valid && res.role === 'admin') {
            this.isUnlocked = true;
            this.sessionAdminCode = code;
            this.locationEditUnlocked = false;
            window.App.sound.playSuccess();
            await window.App.sync.bootstrap(true).catch(() => {});
            this.renderUnlockedDashboard(container);
          } else {
            throw new Error((res && res.message) || 'Kode akses Admin salah.');
          }
        } catch (err) {
          window.App.sound.playError();
          errBox.textContent = err.message || 'Verifikasi Admin gagal.';
          errBox.classList.remove('hidden');
        } finally {
          btn.disabled = false;
          btn.textContent = 'Buka Kunci Panel Admin';
        }
      });
    },

    // ========================================================================
    // DASHBOARD ADMIN TERBUKA (SUB-TAB MODULAR)
    // ========================================================================
    renderUnlockedDashboard(container) {
      const ui = window.App.ui;
      const sections = [
        { id: 'guru', label: 'Data Guru' },
        { id: 'lokasi', label: 'Lokasi Pusat' },
        { id: 'tampilan', label: 'Logo & Judul' },
        { id: 'keamanan', label: 'Kode Akses' },
        { id: 'server', label: 'Server & Reset' }
      ];

      container.innerHTML = `
        <div class="space-y-4 animate-fade-up">
          <!-- Status Bar Admin -->
          <div class="flex items-center justify-between rounded-2xl bg-slate-900 px-4 py-3 text-white shadow-sm">
            <div class="flex items-center gap-2.5">
              <span class="flex h-8 w-8 items-center justify-center rounded-xl bg-emerald-500/20 text-emerald-300">
                <svg class="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2.2">
                  <path stroke-linecap="round" stroke-linejoin="round" d="M13.5 10.5V6.75a4.5 4.5 0 119 0v3.75M3.75 21.75h10.5a2.25 2.25 0 002.25-2.25v-6.75a2.25 2.25 0 00-2.25-2.25H3.75a2.25 2.25 0 00-2.25 2.25v6.75a2.25 2.25 0 002.25 2.25z" />
                </svg>
              </span>
              <div>
                <p class="text-xs font-extrabold leading-tight">Mode Admin Aktif</p>
                <p class="text-[10px] text-slate-300">Terkunci otomatis jika berpindah menu</p>
              </div>
            </div>
            <button id="btn-admin-manual-lock" type="button" class="rounded-xl bg-white/10 hover:bg-white/20 px-3 py-1.5 text-[11px] font-bold text-amber-300 transition">
              Kunci Sekarang
            </button>
          </div>

          <!-- Navigasi Sub-Menu Admin (Horizontal Scrollable Pills) -->
          <div class="flex gap-1.5 overflow-x-auto pb-1 no-scrollbar">
            ${sections
              .map((sec) => {
                const active = this.activeSection === sec.id;
                return `
                  <button
                    type="button"
                    data-admin-sec="${sec.id}"
                    class="admin-sec-btn shrink-0 rounded-xl px-3.5 py-2 text-xs font-bold transition ${
                      active
                        ? 'bg-brand-800 text-white shadow-sm'
                        : 'bg-white text-slate-600 border border-slate-200 hover:bg-slate-100'
                    }"
                  >
                    ${ui.escapeHtml(sec.label)}
                  </button>
                `;
              })
              .join('')}
          </div>

          <!-- Konten Sub-Menu Aktif -->
          <div id="admin-section-body"></div>
        </div>
      `;

      document.getElementById('btn-admin-manual-lock').addEventListener('click', () => {
        window.App.sound.playClick();
        this.lock();
        this.renderLockedView(container);
        ui.toast('Panel Admin dikunci.', 'info');
      });

      container.querySelectorAll('.admin-sec-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
          window.App.sound.playClick();
          this.activeSection = btn.dataset.adminSec;
          // Setiap berpindah sub-menu, kunci kembali form edit lokasi untuk mencegah perubahan tak sengaja
          if (this.activeSection !== 'lokasi') {
            this.locationEditUnlocked = false;
          }
          this.renderUnlockedDashboard(container);
        });
      });

      const body = document.getElementById('admin-section-body');
      switch (this.activeSection) {
        case 'guru':
          this.renderTeachersSection(body);
          break;
        case 'lokasi':
          this.renderLocationSection(body);
          break;
        case 'tampilan':
          this.renderBrandingSection(body);
          break;
        case 'keamanan':
          this.renderAccessCodesSection(body);
          break;
        case 'server':
          this.renderServerAndResetSection(body);
          break;
      }
    },

    // ========================================================================
    // SUB-MENU 1: CRUD DATA GURU
    // ========================================================================
    renderTeachersSection(body) {
      const ui = window.App.ui;
      const allTeachers = window.App.sync.getTeachers();
      const keyword = this.teacherSearch.trim().toLowerCase();
      const filtered = allTeachers.filter((t) => {
        if (!keyword) return true;
        return (
          (t.nama || '').toLowerCase().includes(keyword) ||
          (t.nip || '').toLowerCase().includes(keyword)
        );
      });

      body.innerHTML = `
        <div class="rounded-3xl bg-white border border-slate-200 p-4 shadow-sm space-y-4">
          <div class="flex items-center justify-between gap-2">
            <div>
              <h3 class="text-sm font-extrabold text-slate-900">Daftar Guru (${allTeachers.length})</h3>
              <p class="text-[11px] text-slate-500">Nama lengkap tampil sebagai identitas utama</p>
            </div>
            <button id="btn-add-teacher" type="button" class="inline-flex items-center gap-1.5 rounded-xl bg-brand-800 px-3.5 py-2 text-xs font-bold text-white shadow-sm hover:bg-brand-700 transition">
              <svg class="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2.3">
                <path stroke-linecap="round" stroke-linejoin="round" d="M12 4.5v15m7.5-7.5h-15" />
              </svg>
              <span>Tambah Guru</span>
            </button>
          </div>

          <div class="relative">
            <input
              id="admin-teacher-search"
              type="search"
              value="${ui.escapeHtml(this.teacherSearch)}"
              placeholder="Cari nama guru atau NIP..."
              class="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 pl-9 text-xs font-medium text-slate-800 focus:border-brand-600 focus:bg-white focus:outline-none"
            />
            <svg class="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2">
              <path stroke-linecap="round" stroke-linejoin="round" d="M21 21l-5.197-5.197m0 0A7.5 7.5 0 105.196 5.196a7.5 7.5 0 0010.607 10.607z" />
            </svg>
          </div>

          <div class="divide-y divide-slate-100">
            ${
              filtered.length === 0
                ? `<div class="py-8 text-center text-xs text-slate-400">Belum ada data guru yang sesuai.</div>`
                : filtered
                    .map((t) => {
                      const isActive = String(t.aktif) === 'true';
                      return `
                        <div class="py-3 flex items-center justify-between gap-3">
                          <div class="min-w-0">
                            <div class="flex items-center gap-2">
                              <p class="text-sm font-bold text-slate-900 truncate">${ui.escapeHtml(t.nama)}</p>
                              <span class="shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold ${
                                isActive
                                  ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                  : 'bg-slate-100 text-slate-500 border border-slate-200'
                              }">
                                ${isActive ? 'Aktif' : 'Nonaktif'}
                              </span>
                            </div>
                            <p class="mt-0.5 text-[11px] font-medium text-slate-500 font-mono">
                              NIP: ${t.nip ? ui.escapeHtml(t.nip) : '-'}
                            </p>
                          </div>

                          <div class="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              data-edit-teacher="${ui.escapeHtml(t.id)}"
                              class="btn-edit-teacher rounded-lg border border-slate-200 bg-slate-50 p-2 text-slate-600 hover:bg-brand-50 hover:text-brand-700 hover:border-brand-200 transition"
                              title="Edit Guru"
                            >
                              <svg class="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2">
                                <path stroke-linecap="round" stroke-linejoin="round" d="M16.862 4.487l1.687-1.688a1.875 1.875 0 112.652 2.652L10.582 16.07a4.5 4.5 0 01-1.897 1.13L6 18l.8-2.685a4.5 4.5 0 011.13-1.897l8.932-8.931z" />
                              </svg>
                            </button>
                            <button
                              type="button"
                              data-del-teacher="${ui.escapeHtml(t.id)}"
                              class="btn-del-teacher rounded-lg border border-rose-200 bg-rose-50 p-2 text-rose-600 hover:bg-rose-600 hover:text-white transition"
                              title="Hapus Guru"
                            >
                              <svg class="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2">
                                <path stroke-linecap="round" stroke-linejoin="round" d="M14.74 9l-.346 9m-4.788 0L9.26 9m9.968-3.21c.342.052.682.107 1.022.166m-1.022-.165L18.16 19.673a2.25 2.25 0 01-2.244 2.077H8.084a2.25 2.25 0 01-2.244-2.077L4.772 5.79m14.456 0a48.108 48.108 0 00-3.478-.397m-12 .562c.34-.059.68-.114 1.022-.165m0 0a48.11 48.11 0 013.478-.397m7.5 0v-.916c0-1.18-.91-2.164-2.09-2.201a51.964 51.964 0 00-3.32 0c-1.18.037-2.09 1.022-2.09 2.201v.916m7.5 0a48.667 48.667 0 00-7.5 0" />
                              </svg>
                            </button>
                          </div>
                        </div>
                      `;
                    })
                    .join('')
            }
          </div>
        </div>
      `;

      const searchInput = document.getElementById('admin-teacher-search');
      searchInput.addEventListener('input', (e) => {
        this.teacherSearch = e.target.value;
        this.renderTeachersSection(body);
        const refocus = document.getElementById('admin-teacher-search');
        if (refocus) {
          refocus.focus();
          refocus.setSelectionRange(refocus.value.length, refocus.value.length);
        }
      });

      document.getElementById('btn-add-teacher').addEventListener('click', () => {
        window.App.sound.playClick();
        this.openTeacherFormModal(null);
      });

      body.querySelectorAll('.btn-edit-teacher').forEach((btn) => {
        btn.addEventListener('click', () => {
          window.App.sound.playClick();
          const teacher = allTeachers.find((t) => t.id === btn.dataset.editTeacher);
          if (teacher) this.openTeacherFormModal(teacher);
        });
      });

      body.querySelectorAll('.btn-del-teacher').forEach((btn) => {
        btn.addEventListener('click', () => {
          window.App.sound.playClick();
          const teacher = allTeachers.find((t) => t.id === btn.dataset.delTeacher);
          if (teacher) this.openDeleteTeacherConfirmModal(teacher);
        });
      });
    },

    openTeacherFormModal(teacher) {
      const ui = window.App.ui;
      const isEdit = Boolean(teacher);
      const isActive = isEdit ? String(teacher.aktif) === 'true' : true;

      ui.showModal(`
        <form id="modal-teacher-form" class="p-5 space-y-4">
          <div>
            <h3 class="text-base font-extrabold text-slate-900">${isEdit ? 'Edit Data Guru' : 'Tambah Guru Baru'}</h3>
            <p class="text-xs text-slate-500">Perubahan akan otomatis disinkronkan ke seluruh perangkat guru.</p>
          </div>

          <div>
            <label class="block text-xs font-bold text-slate-700 mb-1">Nama Lengkap & Gelar *</label>
            <input id="tf-nama" type="text" required value="${ui.escapeHtml(isEdit ? teacher.nama : '')}" placeholder="Contoh: Drs. Ahmad Subarjo, M.Pd." class="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm font-semibold text-slate-900 focus:border-brand-600 focus:outline-none" />
          </div>

          <div>
            <label class="block text-xs font-bold text-slate-700 mb-1">NIP (Opsional / Honorer boleh kosong)</label>
            <input id="tf-nip" type="text" value="${ui.escapeHtml(isEdit ? teacher.nip : '')}" placeholder="Contoh: 198504122010011015" class="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm font-mono text-slate-900 focus:border-brand-600 focus:outline-none" />
          </div>

          <label class="flex items-center gap-2.5 rounded-xl bg-slate-50 border border-slate-200 px-3.5 py-2.5 cursor-pointer">
            <input id="tf-aktif" type="checkbox" ${isActive ? 'checked' : ''} class="h-4 w-4 rounded text-brand-700 focus:ring-brand-500" />
            <span class="text-xs font-bold text-slate-700">Status Guru Aktif (muncul di daftar presensi)</span>
          </label>

          <div class="flex justify-end gap-2 pt-2">
            <button type="button" id="tf-cancel" class="rounded-xl px-4 py-2.5 text-xs font-bold text-slate-600 hover:bg-slate-100">Batal</button>
            <button type="submit" id="tf-save" class="rounded-xl bg-brand-800 px-4 py-2.5 text-xs font-bold text-white hover:bg-brand-700 disabled:opacity-60">
              ${isEdit ? 'Simpan Perubahan' : 'Simpan Guru'}
            </button>
          </div>
        </form>
      `);

      document.getElementById('tf-cancel').onclick = () => ui.closeModal();
      document.getElementById('modal-teacher-form').onsubmit = async (e) => {
        e.preventDefault();
        const saveBtn = document.getElementById('tf-save');
        const nama = document.getElementById('tf-nama').value.trim();
        const nip = document.getElementById('tf-nip').value.trim();
        const aktif = document.getElementById('tf-aktif').checked;

        if (!nama) return;
        saveBtn.disabled = true;
        saveBtn.textContent = 'Menyimpan...';

        try {
          await window.App.sync.apiPost('crudTeacher', {
            admin_code: this.sessionAdminCode,
            operation: isEdit ? 'update' : 'create',
            id: isEdit ? teacher.id : undefined,
            nama,
            nip,
            aktif
          });
          await window.App.sync.bootstrap(true);
          ui.closeModal();
          ui.toast(isEdit ? 'Data guru berhasil diperbarui.' : 'Guru baru berhasil ditambahkan.', 'success');
          this.refreshViewIfUnlocked();
        } catch (err) {
          ui.toast(err.message || 'Gagal menyimpan data guru.', 'error');
          saveBtn.disabled = false;
          saveBtn.textContent = isEdit ? 'Simpan Perubahan' : 'Simpan Guru';
        }
      };
    },

    openDeleteTeacherConfirmModal(teacher) {
      const ui = window.App.ui;
      ui.showModal(`
        <div class="p-5 space-y-4">
          <div class="flex items-start gap-3">
            <div class="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-rose-100 text-rose-600">
              <svg class="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2">
                <path stroke-linecap="round" stroke-linejoin="round" d="M12 9v3.75m-9.303 3.376c-.866 1.5.217 3.374 1.948 3.374h14.71c1.73 0 2.813-1.874 1.948-3.374L13.949 3.378c-.866-1.5-3.032-1.5-3.898 0L2.697 16.126zM12 15.75h.007v.008H12v-.008z" />
              </svg>
            </div>
            <div>
              <h3 class="text-sm font-extrabold text-slate-900">Hapus Data Guru?</h3>
              <p class="mt-1 text-xs text-slate-600 leading-relaxed">
                Anda akan menghapus <strong class="text-slate-900">${ui.escapeHtml(teacher.nama)}</strong> (NIP: ${ui.escapeHtml(teacher.nip || '-')}). Riwayat presensi lama di sheet Attendance tetap aman.
              </p>
            </div>
          </div>

          <div class="flex justify-end gap-2">
            <button type="button" id="del-t-cancel" class="rounded-xl px-4 py-2 text-xs font-bold text-slate-600 hover:bg-slate-100">Batal</button>
            <button type="button" id="del-t-confirm" class="rounded-xl bg-rose-600 px-4 py-2 text-xs font-bold text-white hover:bg-rose-700 disabled:opacity-60">Ya, Hapus Guru</button>
          </div>
        </div>
      `);

      document.getElementById('del-t-cancel').onclick = () => ui.closeModal();
      document.getElementById('del-t-confirm').onclick = async () => {
        const btn = document.getElementById('del-t-confirm');
        btn.disabled = true;
        btn.textContent = 'Menghapus...';
        try {
          await window.App.sync.apiPost('crudTeacher', {
            admin_code: this.sessionAdminCode,
            operation: 'delete',
            id: teacher.id
          });
          await window.App.sync.bootstrap(true);
          ui.closeModal();
          ui.toast('Data guru berhasil dihapus.', 'success');
          this.refreshViewIfUnlocked();
        } catch (err) {
          ui.toast(err.message || 'Gagal menghapus data guru.', 'error');
          btn.disabled = false;
          btn.textContent = 'Ya, Hapus Guru';
        }
      };
    },

    // ========================================================================
    // SUB-MENU 2: PENGATURAN LOKASI PUSAT (ANTI-ERROR)
    // ========================================================================
    renderLocationSection(body) {
      const ui = window.App.ui;
      const s = window.App.sync.getSettings();
      const savedLat = s.center_lat || '-6.312450';
      const savedLng = s.center_lng || '107.291840';
      const savedRadius = s.radius_meters || '500';
      const isGeofenceActive = String(s.location_locked) === 'true';

      if (!this.locationEditUnlocked) {
        this.draftLat = savedLat;
        this.draftLng = savedLng;
      }

      body.innerHTML = `
        <div class="rounded-3xl bg-white border border-slate-200 p-4 shadow-sm space-y-4">
          <div class="flex items-start justify-between gap-2">
            <div>
              <h3 class="text-sm font-extrabold text-slate-900">Titik Pusat Lokasi Sekolah</h3>
              <p class="text-[11px] text-slate-500">Format Plain Text angka bertitik (Anti-Error Lokal)</p>
            </div>
            <span class="shrink-0 inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[10px] font-extrabold ${
              this.locationEditUnlocked
                ? 'bg-amber-100 text-amber-800 border border-amber-300'
                : 'bg-emerald-50 text-emerald-700 border border-emerald-200'
            }">
              ${this.locationEditUnlocked ? 'MODE UBAH AKTIF' : 'TERKUNCI AMAN'}
            </span>
          </div>

          <!-- Ringkasan Koordinat Tersimpan di Server -->
          <div class="rounded-2xl bg-slate-900 p-4 text-white space-y-2.5">
            <div class="flex items-center justify-between text-[11px] text-slate-300">
              <span>Koordinat Tersimpan Saat Ini</span>
              <span class="font-bold ${isGeofenceActive ? 'text-emerald-400' : 'text-amber-300'}">
                Geofence: ${isGeofenceActive ? 'AKTIF' : 'NONAKTIF'}
              </span>
            </div>
            <div class="grid grid-cols-2 gap-2">
              <div class="rounded-xl bg-white/10 px-3 py-2">
                <p class="text-[10px] text-slate-300 uppercase">Latitude</p>
                <p class="font-mono text-xs font-bold text-white mt-0.5">${ui.escapeHtml(savedLat)}</p>
              </div>
              <div class="rounded-xl bg-white/10 px-3 py-2">
                <p class="text-[10px] text-slate-300 uppercase">Longitude</p>
                <p class="font-mono text-xs font-bold text-white mt-0.5">${ui.escapeHtml(savedLng)}</p>
              </div>
            </div>
            <div class="flex items-center justify-between text-[11px] pt-1 border-t border-white/10">
              <span class="text-slate-300">Radius Toleransi: <strong class="text-white">${ui.escapeHtml(savedRadius)} meter</strong></span>
              <a
                href="https://www.google.com/maps?q=${encodeURIComponent(savedLat + ',' + savedLng)}"
                target="_blank"
                rel="noopener noreferrer"
                class="text-blue-300 hover:text-blue-200 font-bold underline"
              >
                Cek di Maps
              </a>
            </div>
          </div>

          ${
            !this.locationEditUnlocked
              ? `
                <div class="rounded-2xl bg-slate-50 border border-slate-200 p-3.5 text-xs text-slate-600 leading-relaxed">
                  Koordinat dikunci agar tidak pernah bergeser otomatis saat menu Admin dibuka. Ketuk tombol di bawah hanya jika Anda ingin mengubah titik pusat atau radius sekolah.
                </div>
                <button id="btn-unlock-location-edit" type="button" class="w-full rounded-xl bg-amber-500 hover:bg-amber-600 px-4 py-3 text-xs font-extrabold text-slate-950 shadow-sm transition">
                  Buka Kunci & Ubah Lokasi
                </button>
              `
              : `
                <div class="space-y-3.5 rounded-2xl border-2 border-amber-300 bg-amber-50/40 p-3.5">
                  <!-- Opsi 1: Ambil GPS Akurasi Tinggi -->
                  <div class="space-y-2">
                    <button id="btn-capture-gps" type="button" class="w-full flex items-center justify-center gap-2 rounded-xl bg-brand-800 hover:bg-brand-700 px-4 py-2.5 text-xs font-bold text-white shadow-sm transition">
                      <svg class="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2">
                        <path stroke-linecap="round" stroke-linejoin="round" d="M15 10.5a3 3 0 11-6 0 3 3 0 016 0z" />
                        <path stroke-linecap="round" stroke-linejoin="round" d="M19.5 10.5c0 7.142-7.5 11.25-7.5 11.25S4.5 17.642 4.5 10.5a7.5 7.5 0 1115 0z" />
                      </svg>
                      <span>Ambil GPS Akurasi Tinggi</span>
                    </button>
                    <div id="gps-accuracy-banner" class="${this.lastGpsAccuracy !== null ? '' : 'hidden'} rounded-xl bg-white border border-slate-200 px-3 py-2 text-[11px] font-semibold text-slate-700">
                      ${
                        this.lastGpsAccuracy !== null
                          ? `Akurasi GPS terukur: <span class="font-extrabold ${this.lastGpsAccuracy <= 30 ? 'text-emerald-600' : 'text-amber-600'}">±${Math.round(this.lastGpsAccuracy)} meter</span>`
                          : ''
                      }
                    </div>
                  </div>

                  <!-- Opsi 2: Tempel Cepat dari Google Maps -->
                  <div>
                    <label class="block text-[11px] font-bold text-slate-700 mb-1">Tempel Koordinat Google Maps (Opsional)</label>
                    <input
                      id="loc-gmaps-paste"
                      type="text"
                      placeholder="Contoh: -6.312450, 107.291840"
                      class="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-mono text-slate-800 focus:border-brand-600 focus:outline-none"
                    />
                  </div>

                  <!-- Input Manual Terpisah -->
                  <div class="grid grid-cols-2 gap-2.5">
                    <div>
                      <label class="block text-[11px] font-bold text-slate-700 mb-1">Latitude (center_lat)</label>
                      <input id="loc-lat-input" type="text" inputmode="decimal" value="${ui.escapeHtml(this.draftLat)}" class="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-mono font-bold text-slate-900 focus:border-brand-600 focus:outline-none" />
                    </div>
                    <div>
                      <label class="block text-[11px] font-bold text-slate-700 mb-1">Longitude (center_lng)</label>
                      <input id="loc-lng-input" type="text" inputmode="decimal" value="${ui.escapeHtml(this.draftLng)}" class="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-mono font-bold text-slate-900 focus:border-brand-600 focus:outline-none" />
                    </div>
                  </div>

                  <div>
                    <label class="block text-[11px] font-bold text-slate-700 mb-1">Radius Toleransi (Meter)</label>
                    <input id="loc-radius-input" type="number" min="10" max="50000" value="${ui.escapeHtml(savedRadius)}" class="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-bold text-slate-900 focus:border-brand-600 focus:outline-none" />
                  </div>

                  <label class="flex items-center gap-2.5 rounded-xl bg-white border border-slate-200 px-3 py-2.5 cursor-pointer">
                    <input id="loc-enforce-checkbox" type="checkbox" ${isGeofenceActive ? 'checked' : ''} class="h-4 w-4 rounded text-brand-700" />
                    <span class="text-xs font-bold text-slate-700">Wajibkan guru berada dalam radius saat presensi Hadir</span>
                  </label>

                  <div class="flex gap-2 pt-1">
                    <button id="btn-cancel-loc-edit" type="button" class="flex-1 rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-xs font-bold text-slate-700 hover:bg-slate-100">
                      Batal
                    </button>
                    <button id="btn-save-loc-server" type="button" class="flex-[2] rounded-xl bg-emerald-600 hover:bg-emerald-700 px-4 py-2.5 text-xs font-extrabold text-white shadow-sm transition disabled:opacity-60">
                      Simpan & Kunci Permanen ke Server
                    </button>
                  </div>
                </div>
              `
          }
        </div>
      `;

      if (!this.locationEditUnlocked) {
        document.getElementById('btn-unlock-location-edit').addEventListener('click', () => {
          window.App.sound.playClick();
          this.locationEditUnlocked = true;
          this.lastGpsAccuracy = null;
          this.draftLat = savedLat;
          this.draftLng = savedLng;
          this.renderLocationSection(body);
        });
        return;
      }

      const latInput = document.getElementById('loc-lat-input');
      const lngInput = document.getElementById('loc-lng-input');
      const gmapsInput = document.getElementById('loc-gmaps-paste');

      // Parsing otomatis format tempel Google Maps: "-6.312450, 107.291840"
      gmapsInput.addEventListener('input', () => {
        const parts = gmapsInput.value.split(',').map((p) => p.trim());
        if (parts.length === 2 && !isNaN(Number(parts[0])) && !isNaN(Number(parts[1]))) {
          latInput.value = Number(parts[0]).toFixed(6);
          lngInput.value = Number(parts[1]).toFixed(6);
          this.draftLat = latInput.value;
          this.draftLng = lngInput.value;
          window.App.sound.playClick();
        }
      });

      document.getElementById('btn-capture-gps').addEventListener('click', () => {
        window.App.sound.playClick();
        if (!navigator.geolocation) {
          ui.toast('Browser perangkat tidak mendukung GPS.', 'error');
          return;
        }
        const btn = document.getElementById('btn-capture-gps');
        btn.disabled = true;
        btn.innerHTML = '<span>Mengunci sinyal satelit GPS...</span>';

        navigator.geolocation.getCurrentPosition(
          (pos) => {
            const lat = pos.coords.latitude.toFixed(6);
            const lng = pos.coords.longitude.toFixed(6);
            const acc = pos.coords.accuracy;

            this.draftLat = lat;
            this.draftLng = lng;
            this.lastGpsAccuracy = acc;
            latInput.value = lat;
            lngInput.value = lng;

            const banner = document.getElementById('gps-accuracy-banner');
            banner.classList.remove('hidden');
            banner.innerHTML = `Akurasi GPS terukur: <span class="font-extrabold ${acc <= 30 ? 'text-emerald-600' : 'text-amber-600'}">±${Math.round(acc)} meter</span> (Belum disimpan ke server)`;

            btn.disabled = false;
            btn.innerHTML = '<span>Ambil Ulang GPS Akurasi Tinggi</span>';
            ui.toast(`Koordinat GPS ditangkap (akurasi ±${Math.round(acc)}m). Klik Simpan untuk mengunci.`, 'success');
          },
          (err) => {
            btn.disabled = false;
            btn.innerHTML = '<span>Ambil GPS Akurasi Tinggi</span>';
            ui.toast('Gagal mengambil GPS: ' + err.message, 'error');
          },
          {
            enableHighAccuracy: true,
            timeout: 15000,
            maximumAge: 0
          }
        );
      });

      document.getElementById('btn-cancel-loc-edit').addEventListener('click', () => {
        window.App.sound.playClick();
        this.locationEditUnlocked = false;
        this.lastGpsAccuracy = null;
        this.renderLocationSection(body);
      });

      document.getElementById('btn-save-loc-server').addEventListener('click', async () => {
        const btn = document.getElementById('btn-save-loc-server');
        const cleanLat = latInput.value.trim().replace(/,/g, '.');
        const cleanLng = lngInput.value.trim().replace(/,/g, '.');
        const cleanRadius = document.getElementById('loc-radius-input').value.trim();
        const enforceLock = document.getElementById('loc-enforce-checkbox').checked;

        if (!cleanLat || !cleanLng || isNaN(Number(cleanLat)) || isNaN(Number(cleanLng))) {
          ui.toast('Koordinat Latitude & Longitude wajib berupa angka valid bertitik.', 'error');
          return;
        }
        if (isNaN(Number(cleanRadius)) || Number(cleanRadius) < 10) {
          ui.toast('Radius minimal adalah 10 meter.', 'error');
          return;
        }

        btn.disabled = true;
        btn.textContent = 'Menyimpan & Mengunci...';

        try {
          await window.App.sync.apiPost('saveSettings', {
            admin_code: this.sessionAdminCode,
            settings: {
              center_lat: cleanLat,
              center_lng: cleanLng,
              radius_meters: String(Math.round(Number(cleanRadius))),
              location_locked: enforceLock ? 'true' : 'false'
            }
          });
          await window.App.sync.bootstrap(true);
          this.locationEditUnlocked = false;
          this.lastGpsAccuracy = null;
          ui.toast('Lokasi pusat berhasil disimpan & dikunci permanen di server.', 'success');
          this.renderLocationSection(body);
        } catch (err) {
          ui.toast(err.message || 'Gagal menyimpan lokasi pusat.', 'error');
          btn.disabled = false;
          btn.textContent = 'Simpan & Kunci Permanen ke Server';
        }
      });
    },

    // ========================================================================
    // SUB-MENU 3: LOGO & JUDUL (KOMPRESI MAKS 400PX OTOMATIS)
    // ========================================================================
    renderBrandingSection(body) {
      const ui = window.App.ui;
      const s = window.App.sync.getSettings();
      const logoSekolah = s.logo_sekolah_url || window.APP_CONFIG.LOCAL_ASSETS.LOGO_SEKOLAH;
      const logoPemkab = s.logo_pemkab_url || window.APP_CONFIG.LOCAL_ASSETS.LOGO_PEMKAB;

      body.innerHTML = `
        <div class="space-y-4">
          <!-- Upload Logo Sekolah & Pemkab -->
          <div class="rounded-3xl bg-white border border-slate-200 p-4 shadow-sm space-y-4">
            <div>
              <h3 class="text-sm font-extrabold text-slate-900">Logo Sekolah & Logo Pemkab</h3>
              <p class="text-[11px] text-slate-500">Gambar otomatis dikompres maks 400px sebelum diunggah ke Google Drive agar ringan.</p>
            </div>

            <div class="grid grid-cols-2 gap-3">
              <div class="rounded-2xl border border-slate-200 bg-slate-50 p-3 text-center flex flex-col items-center">
                <div class="h-20 w-20 rounded-xl bg-white border border-slate-200 p-2 flex items-center justify-center mb-2">
                  <img src="${ui.escapeHtml(logoSekolah)}" alt="Logo Sekolah" class="h-full w-full object-contain" onerror="this.style.opacity='0.2'" />
                </div>
                <p class="text-xs font-bold text-slate-800 mb-2">Logo Sekolah</p>
                <label class="w-full cursor-pointer rounded-xl bg-brand-800 hover:bg-brand-700 px-3 py-2 text-[11px] font-bold text-white transition">
                  <span>Ganti Logo</span>
                  <input id="upload-logo-sekolah" type="file" accept="image/png,image/jpeg,image/webp" class="hidden" />
                </label>
              </div>

              <div class="rounded-2xl border border-slate-200 bg-slate-50 p-3 text-center flex flex-col items-center">
                <div class="h-20 w-20 rounded-xl bg-white border border-slate-200 p-2 flex items-center justify-center mb-2">
                  <img src="${ui.escapeHtml(logoPemkab)}" alt="Logo Pemkab" class="h-full w-full object-contain" onerror="this.style.opacity='0.2'" />
                </div>
                <p class="text-xs font-bold text-slate-800 mb-2">Logo Pemkab</p>
                <label class="w-full cursor-pointer rounded-xl bg-slate-800 hover:bg-slate-700 px-3 py-2 text-[11px] font-bold text-white transition">
                  <span>Ganti Logo</span>
                  <input id="upload-logo-pemkab" type="file" accept="image/png,image/jpeg,image/webp" class="hidden" />
                </label>
              </div>
            </div>
          </div>

          <!-- Form Judul Splash Screen & Judul Program -->
          <form id="admin-titles-form" class="rounded-3xl bg-white border border-slate-200 p-4 shadow-sm space-y-3.5">
            <div>
              <h3 class="text-sm font-extrabold text-slate-900">Judul Program & Splash Screen</h3>
              <p class="text-[11px] text-slate-500">Pembaruan langsung tampil di seluruh perangkat guru.</p>
            </div>

            <div>
              <label class="block text-xs font-bold text-slate-700 mb-1">Judul Utama Program (Header)</label>
              <input id="set-app-title" type="text" required value="${ui.escapeHtml(s.app_title || 'Presensi Guru')}" class="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm font-semibold text-slate-900 focus:border-brand-600 focus:outline-none" />
            </div>

            <div>
              <label class="block text-xs font-bold text-slate-700 mb-1">Subjudul Program (Header)</label>
              <input id="set-app-subtitle" type="text" required value="${ui.escapeHtml(s.app_subtitle || 'SMP N 1 Mekarjaya')}" class="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm font-semibold text-slate-900 focus:border-brand-600 focus:outline-none" />
            </div>

            <div class="pt-1 border-t border-slate-100">
              <label class="block text-xs font-bold text-slate-700 mb-1">Judul Splash Screen Pembuka</label>
              <input id="set-splash-title" type="text" required value="${ui.escapeHtml(s.splash_title || 'PRESENSI GURU')}" class="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm font-semibold text-slate-900 focus:border-brand-600 focus:outline-none" />
            </div>

            <div>
              <label class="block text-xs font-bold text-slate-700 mb-1">Subjudul Splash Screen</label>
              <input id="set-splash-subtitle" type="text" required value="${ui.escapeHtml(s.splash_subtitle || 'SMP N 1 Mekarjaya')}" class="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm font-semibold text-slate-900 focus:border-brand-600 focus:outline-none" />
            </div>

            <button id="btn-save-titles" type="submit" class="w-full rounded-xl bg-brand-800 hover:bg-brand-700 px-4 py-3 text-xs font-extrabold text-white shadow-sm transition disabled:opacity-60">
              Simpan Perubahan Judul
            </button>
          </form>
        </div>
      `;

      const bindLogoUpload = (inputId, assetType) => {
        const input = document.getElementById(inputId);
        input.addEventListener('change', async (e) => {
          const file = e.target.files && e.target.files[0];
          if (!file) return;
          window.App.sound.playClick();
          ui.toast('Mengompres & mengunggah logo ke Google Drive...', 'info');

          try {
            const compressed = await this.compressImageToMaxSize(file, 400);
            await window.App.sync.apiPost('uploadAsset', {
              admin_code: this.sessionAdminCode,
              asset_type: assetType,
              base64_data: compressed.base64,
              mime_type: compressed.mimeType
            });
            await window.App.sync.bootstrap(true);
            ui.toast('Logo berhasil diperbarui di Google Drive & seluruh perangkat.', 'success');
            this.renderBrandingSection(body);
          } catch (err) {
            ui.toast(err.message || 'Gagal mengunggah logo.', 'error');
          } finally {
            input.value = '';
          }
        });
      };

      bindLogoUpload('upload-logo-sekolah', 'logo_sekolah');
      bindLogoUpload('upload-logo-pemkab', 'logo_pemkab');

      document.getElementById('admin-titles-form').addEventListener('submit', async (e) => {
        e.preventDefault();
        const btn = document.getElementById('btn-save-titles');
        btn.disabled = true;
        btn.textContent = 'Menyimpan...';

        try {
          await window.App.sync.apiPost('saveSettings', {
            admin_code: this.sessionAdminCode,
            settings: {
              app_title: document.getElementById('set-app-title').value.trim(),
              app_subtitle: document.getElementById('set-app-subtitle').value.trim(),
              splash_title: document.getElementById('set-splash-title').value.trim(),
              splash_subtitle: document.getElementById('set-splash-subtitle').value.trim()
            }
          });
          await window.App.sync.bootstrap(true);
          ui.toast('Judul aplikasi & splash screen berhasil diperbarui.', 'success');
        } catch (err) {
          ui.toast(err.message || 'Gagal menyimpan judul.', 'error');
        } finally {
          btn.disabled = false;
          btn.textContent = 'Simpan Perubahan Judul';
        }
      });
    },

    /**
     * Kompresi gambar otomatis menggunakan HTML5 Canvas (maks sisi terpanjang 400px)
     * Mempertahankan transparansi PNG untuk logo
     */
    compressImageToMaxSize(file, maxDimension = 400) {
      return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onerror = () => reject(new Error('Gagal membaca file gambar.'));
        reader.onload = (ev) => {
          const img = new Image();
          img.onerror = () => reject(new Error('File bukan gambar yang valid.'));
          img.onload = () => {
            let width = img.width;
            let height = img.height;

            if (width > maxDimension || height > maxDimension) {
              if (width > height) {
                height = Math.round((height * maxDimension) / width);
                width = maxDimension;
              } else {
                width = Math.round((width * maxDimension) / height);
                height = maxDimension;
              }
            }

            const canvas = document.createElement('canvas');
            canvas.width = width;
            canvas.height = height;
            const ctx = canvas.getContext('2d');
            ctx.clearRect(0, 0, width, height);
            ctx.drawImage(img, 0, 0, width, height);

            // Pertahankan PNG jika input PNG/WebP agar latar transparan logo tetap terjaga
            const isPngLike = file.type === 'image/png' || file.type === 'image/webp';
            const mimeType = isPngLike ? 'image/png' : 'image/jpeg';
            const dataUrl = isPngLike ? canvas.toDataURL('image/png') : canvas.toDataURL('image/jpeg', 0.86);

            resolve({
              base64: dataUrl,
              mimeType: mimeType,
              width,
              height
            });
          };
          img.src = ev.target.result;
        };
        reader.readAsDataURL(file);
      });
    },

    // ========================================================================
    // SUB-MENU 4: GANTI KODE AKSES TERPISAH (FIRST ACCESS & ADMIN)
    // ========================================================================
    renderAccessCodesSection(body) {
      const ui = window.App.ui;
      body.innerHTML = `
        <div class="space-y-4">
          <!-- Ganti Kode First Time Setup -->
          <form id="form-change-first-code" class="rounded-3xl bg-white border border-slate-200 p-4 shadow-sm space-y-3">
            <div>
              <h3 class="text-sm font-extrabold text-slate-900">Kode Akses First Time Setup</h3>
              <p class="text-[11px] text-slate-500">Digunakan guru saat pertama kali membuka & mengaktivasi aplikasi.</p>
            </div>
            <input id="new-first-code" type="text" required minlength="4" placeholder="Masukkan kode akses awal baru..." class="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm font-semibold text-slate-900 focus:border-brand-600 focus:outline-none" />
            <button id="btn-save-first-code" type="submit" class="w-full rounded-xl bg-brand-800 hover:bg-brand-700 px-4 py-2.5 text-xs font-extrabold text-white transition disabled:opacity-60">
              Perbarui Kode Akses Awal
            </button>
          </form>

          <!-- Ganti Kode Admin -->
          <form id="form-change-admin-code" class="rounded-3xl bg-white border border-slate-200 p-4 shadow-sm space-y-3">
            <div>
              <h3 class="text-sm font-extrabold text-slate-900">Kode Akses Panel Admin</h3>
              <p class="text-[11px] text-slate-500">Hanya diketahui Kepala Sekolah & Operator. Pastikan Anda mencatat kode baru.</p>
            </div>
            <input id="new-admin-code" type="password" required minlength="4" placeholder="Masukkan kode Admin baru..." class="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm font-semibold text-slate-900 focus:border-brand-600 focus:outline-none" />
            <input id="confirm-admin-code" type="password" required minlength="4" placeholder="Ketik ulang kode Admin baru..." class="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm font-semibold text-slate-900 focus:border-brand-600 focus:outline-none" />
            <button id="btn-save-admin-code" type="submit" class="w-full rounded-xl bg-slate-900 hover:bg-slate-800 px-4 py-2.5 text-xs font-extrabold text-white transition disabled:opacity-60">
              Perbarui Kode Akses Admin
            </button>
          </form>
        </div>
      `;

      document.getElementById('form-change-first-code').addEventListener('submit', async (e) => {
        e.preventDefault();
        const btn = document.getElementById('btn-save-first-code');
        const newCode = document.getElementById('new-first-code').value.trim();
        if (newCode.length < 4) {
          ui.toast('Kode akses minimal 4 karakter.', 'error');
          return;
        }
        btn.disabled = true;
        btn.textContent = 'Menyimpan...';
        try {
          await window.App.sync.apiPost('saveSettings', {
            admin_code: this.sessionAdminCode,
            settings: { first_access_code: newCode }
          });
          document.getElementById('new-first-code').value = '';
          ui.toast('Kode akses First Time Setup berhasil diperbarui.', 'success');
        } catch (err) {
          ui.toast(err.message || 'Gagal memperbarui kode akses awal.', 'error');
        } finally {
          btn.disabled = false;
          btn.textContent = 'Perbarui Kode Akses Awal';
        }
      });

      document.getElementById('form-change-admin-code').addEventListener('submit', async (e) => {
        e.preventDefault();
        const btn = document.getElementById('btn-save-admin-code');
        const newCode = document.getElementById('new-admin-code').value.trim();
        const confirmCode = document.getElementById('confirm-admin-code').value.trim();

        if (newCode.length < 4) {
          ui.toast('Kode Admin minimal 4 karakter.', 'error');
          return;
        }
        if (newCode !== confirmCode) {
          ui.toast('Konfirmasi kode Admin baru tidak cocok.', 'error');
          return;
        }

        btn.disabled = true;
        btn.textContent = 'Menyimpan...';
        try {
          await window.App.sync.apiPost('saveSettings', {
            admin_code: this.sessionAdminCode,
            settings: { admin_access_code: newCode }
          });
          // Perbarui kode sesi di memori agar admin tetap bisa bekerja tanpa error otorisasi
          this.sessionAdminCode = newCode;
          document.getElementById('new-admin-code').value = '';
          document.getElementById('confirm-admin-code').value = '';
          ui.toast('Kode akses Admin berhasil diperbarui.', 'success');
        } catch (err) {
          ui.toast(err.message || 'Gagal memperbarui kode Admin.', 'error');
        } finally {
          btn.disabled = false;
          btn.textContent = 'Perbarui Kode Akses Admin';
        }
      });
    },

    // ========================================================================
    // SUB-MENU 5: LINK APLIKASI WEB & RESET PROGRAM
    // ========================================================================
    renderServerAndResetSection(body) {
      const ui = window.App.ui;
      const activeApiUrl = window.getActiveApiUrl();
      const baseAppUrl = window.location.origin + window.location.pathname;
      const shareTeacherLink = `${baseAppUrl}?api=${encodeURIComponent(activeApiUrl)}`;

      body.innerHTML = `
        <div class="space-y-4">
          <!-- Manajemen Link Aplikasi Web / Server GAS -->
          <div class="rounded-3xl bg-white border border-slate-200 p-4 shadow-sm space-y-3.5">
            <div>
              <h3 class="text-sm font-extrabold text-slate-900">Link Server Aplikasi Web (GAS)</h3>
              <p class="text-[11px] text-slate-500">Kelola URL backend Google Apps Script & salin tautan propagasi untuk guru.</p>
            </div>

            <div class="rounded-2xl bg-slate-50 border border-slate-200 p-3">
              <p class="text-[10px] font-bold uppercase text-slate-400 mb-1">URL Server Aktif Saat Ini</p>
              <p class="text-[11px] font-mono text-slate-700 break-all leading-relaxed">${ui.escapeHtml(activeApiUrl)}</p>
            </div>

            <button id="btn-copy-teacher-link" type="button" class="w-full flex items-center justify-center gap-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 px-4 py-2.5 text-xs font-extrabold text-white shadow-sm transition">
              <svg class="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2">
                <path stroke-linecap="round" stroke-linejoin="round" d="M15.666 3.888A2.25 2.25 0 0013.5 2.25h-3c-1.03 0-1.9.693-2.166 1.638m7.332 0c.055.194.084.4.084.612v0a.75.75 0 01-.75.75H9a.75.75 0 01-.75-.75v0c0-.212.03-.418.084-.612m7.332 0c.646.049 1.288.11 1.927.184 1.1.128 1.907 1.077 1.907 2.185V19.5a2.25 2.25 0 01-2.25 2.25H6.75A2.25 2.25 0 014.5 19.5V6.257c0-1.108.806-2.057 1.907-2.185a48.208 48.208 0 011.927-.184" />
              </svg>
              <span>Salin Link Akses Guru (?api=...)</span>
            </button>

            <form id="form-update-server-url" class="pt-2 border-t border-slate-100 space-y-2.5">
              <label class="block text-xs font-bold text-slate-700">Ganti URL Web App Server Baru</label>
              <input
                id="input-new-server-url"
                type="url"
                value="${ui.escapeHtml(activeApiUrl)}"
                required
                placeholder="https://script.google.com/macros/s/.../exec"
                class="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-xs font-mono text-slate-900 focus:border-brand-600 focus:outline-none"
              />
              <button id="btn-apply-server-url" type="submit" class="w-full rounded-xl bg-brand-800 hover:bg-brand-700 px-4 py-2.5 text-xs font-bold text-white transition disabled:opacity-60">
                Terapkan & Simpan ke Pengaturan Server
              </button>
            </form>
          </div>

          <!-- Zona Bahaya: Reset Program (Parsial & Total) -->
          <div class="rounded-3xl bg-white border border-rose-200 p-4 shadow-sm space-y-3">
            <div class="flex items-center gap-2 text-rose-700">
              <svg class="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2">
                <path stroke-linecap="round" stroke-linejoin="round" d="M12 9v3.75m-9.303 3.376c-.866 1.5.217 3.374 1.948 3.374h14.71c1.73 0 2.813-1.874 1.948-3.374L13.949 3.378c-.866-1.5-3.032-1.5-3.898 0L2.697 16.126zM12 15.75h.007v.008H12v-.008z" />
              </svg>
              <h3 class="text-sm font-extrabold">Reset Program & Database</h3>
            </div>
            <p class="text-[11px] text-slate-600 leading-relaxed">
              Pilih reset parsial atau reset total. Tindakan penghapusan di Google Sheets bersifat permanen dan memerlukan konfirmasi ketik <strong>RESET</strong>.
            </p>

            <div class="grid grid-cols-1 gap-2">
              <button type="button" data-reset-scope="attendance" data-reset-title="Reset Data Presensi Saja" class="btn-trigger-reset flex items-center justify-between rounded-xl border border-rose-200 bg-rose-50/50 px-3.5 py-2.5 text-left hover:bg-rose-100/70 transition">
                <div>
                  <p class="text-xs font-extrabold text-rose-800">Reset Presensi Saja</p>
                  <p class="text-[10px] text-rose-600">Kosongkan seluruh baris log presensi (Guru & Pengaturan tetap aman)</p>
                </div>
                <span class="text-xs font-bold text-rose-700">&rarr;</span>
              </button>

              <button type="button" data-reset-scope="teachers" data-reset-title="Reset Data Guru Saja" class="btn-trigger-reset flex items-center justify-between rounded-xl border border-rose-200 bg-rose-50/50 px-3.5 py-2.5 text-left hover:bg-rose-100/70 transition">
                <div>
                  <p class="text-xs font-extrabold text-rose-800">Reset Data Guru Saja</p>
                  <p class="text-[10px] text-rose-600">Kosongkan daftar guru pada sheet Teachers</p>
                </div>
                <span class="text-xs font-bold text-rose-700">&rarr;</span>
              </button>

              <button type="button" data-reset-scope="settings" data-reset-title="Reset Pengaturan ke Bawaan" class="btn-trigger-reset flex items-center justify-between rounded-xl border border-rose-200 bg-rose-50/50 px-3.5 py-2.5 text-left hover:bg-rose-100/70 transition">
                <div>
                  <p class="text-xs font-extrabold text-rose-800">Reset Pengaturan Saja</p>
                  <p class="text-[10px] text-rose-600">Kembalikan judul, logo, lokasi, & kode akses ke nilai default</p>
                </div>
                <span class="text-xs font-bold text-rose-700">&rarr;</span>
              </button>

              <button type="button" data-reset-scope="all" data-reset-title="Reset TOTAL Seluruh Sistem" class="btn-trigger-reset flex items-center justify-between rounded-xl bg-rose-600 px-3.5 py-3 text-left text-white hover:bg-rose-700 shadow-sm transition">
                <div>
                  <p class="text-xs font-extrabold">Reset Total Seluruh Program</p>
                  <p class="text-[10px] text-rose-100">Hapus Presensi + Guru + Kembalikan seluruh Settings ke pabrik</p>
                </div>
                <span class="text-xs font-extrabold">&rarr;</span>
              </button>
            </div>
          </div>
        </div>
      `;

      document.getElementById('btn-copy-teacher-link').addEventListener('click', async () => {
        window.App.sound.playClick();
        try {
          if (navigator.clipboard && navigator.clipboard.writeText) {
            await navigator.clipboard.writeText(shareTeacherLink);
          } else {
            const ta = document.createElement('textarea');
            ta.value = shareTeacherLink;
            document.body.appendChild(ta);
            ta.select();
            document.execCommand('copy');
            ta.remove();
          }
          ui.toast('Link Akses Guru berhasil disalin! Bagikan ke grup WhatsApp guru.', 'success');
        } catch (_) {
          ui.toast('Gagal menyalin otomatis. Salin URL secara manual.', 'error');
        }
      });

      document.getElementById('form-update-server-url').addEventListener('submit', async (e) => {
        e.preventDefault();
        const btn = document.getElementById('btn-apply-server-url');
        const newUrl = document.getElementById('input-new-server-url').value.trim();

        if (!/^https:\/\/script\.google\.com\/macros\/s\/.+\/exec$/i.test(newUrl)) {
          ui.toast('URL Web App GAS harus berakhiran /exec yang valid.', 'error');
          return;
        }

        btn.disabled = true;
        btn.textContent = 'Menguji & Menyimpan...';

        try {
          // Uji koneksi ke URL server baru terlebih dahulu
          await window.App.sync.apiPost('bootstrap', {}, newUrl);

          // Simpan active_server_url di server lama (untuk propagasi ke perangkat guru lain) dan server baru
          await window.App.sync.apiPost(
            'saveSettings',
            {
              admin_code: this.sessionAdminCode,
              settings: { active_server_url: newUrl }
            }
          ).catch(() => {});

          window.setActiveApiUrl(newUrl);

          await window.App.sync.apiPost(
            'saveSettings',
            {
              admin_code: this.sessionAdminCode,
              settings: { active_server_url: newUrl }
            },
            newUrl
          ).catch(() => {});

          await window.App.sync.bootstrap(true);
          ui.toast('URL Server baru berhasil diterapkan & diuji aktif.', 'success');
          this.renderServerAndResetSection(body);
        } catch (err) {
          ui.toast('Server baru gagal dihubungi: ' + err.message, 'error');
        } finally {
          btn.disabled = false;
          btn.textContent = 'Terapkan & Simpan ke Pengaturan Server';
        }
      });

      body.querySelectorAll('.btn-trigger-reset').forEach((btn) => {
        btn.addEventListener('click', () => {
          window.App.sound.playClick();
          this.openResetConfirmModal(btn.dataset.resetScope, btn.dataset.resetTitle);
        });
      });
    },

    openResetConfirmModal(scope, title) {
      const ui = window.App.ui;
      ui.showModal(`
        <div class="p-5 space-y-4">
          <div>
            <span class="inline-block rounded-full bg-rose-100 px-2.5 py-0.5 text-[10px] font-extrabold text-rose-700 uppercase">Konfirmasi Keamanan</span>
            <h3 class="mt-2 text-base font-extrabold text-slate-900">${ui.escapeHtml(title)}</h3>
            <p class="mt-1 text-xs text-slate-600 leading-relaxed">
              Ketik kata <strong class="font-mono text-rose-700">RESET</strong> (huruf besar semua) di bawah ini untuk melanjutkan penghapusan permanen.
            </p>
          </div>

          <input
            id="modal-reset-confirm-input"
            type="text"
            autocomplete="off"
            placeholder="Ketik RESET di sini..."
            class="w-full rounded-xl border border-rose-300 px-3.5 py-2.5 text-sm font-mono font-extrabold text-rose-700 uppercase focus:border-rose-600 focus:outline-none"
          />

          <div class="flex justify-end gap-2">
            <button type="button" id="modal-reset-cancel" class="rounded-xl px-4 py-2 text-xs font-bold text-slate-600 hover:bg-slate-100">Batal</button>
            <button type="button" id="modal-reset-exec" disabled class="rounded-xl bg-rose-600 px-4 py-2 text-xs font-extrabold text-white hover:bg-rose-700 disabled:opacity-40 disabled:cursor-not-allowed transition">
              Eksekusi Reset
            </button>
          </div>
        </div>
      `);

      const input = document.getElementById('modal-reset-confirm-input');
      const execBtn = document.getElementById('modal-reset-exec');
      document.getElementById('modal-reset-cancel').onclick = () => ui.closeModal();

      input.addEventListener('input', () => {
        execBtn.disabled = input.value.trim() !== 'RESET';
      });

      execBtn.addEventListener('click', async () => {
        if (input.value.trim() !== 'RESET') return;
        execBtn.disabled = true;
        execBtn.textContent = 'Memproses Reset...';

        try {
          await window.App.sync.apiPost('resetSystem', {
            admin_code: this.sessionAdminCode,
            scope: scope
          });

          if (scope === 'settings' || scope === 'all') {
            // Kode admin kembali ke default (diwantara02), kunci kembali panel admin agar aman
            this.lock();
          }

          await window.App.sync.bootstrap(true);
          ui.closeModal();
          ui.toast(`Berhasil menjalankan: ${title}.`, 'success');
          if (this.containerRef) {
            this.render(this.containerRef);
          }
        } catch (err) {
          ui.toast(err.message || 'Gagal menjalankan reset sistem.', 'error');
          execBtn.disabled = false;
          execBtn.textContent = 'Eksekusi Reset';
        }
      });
    }
  };

  window.AdminModule = AdminModule;
})();