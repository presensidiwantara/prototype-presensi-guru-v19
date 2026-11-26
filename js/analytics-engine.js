/**
 * ============================================================================
 * ANALYTICS ENGINE - PRESENSI GURU SMP N 1 MEKARJAYA (js/analytics-engine.js)
 * Mesin perhitungan murni (Pure Logic) untuk:
 * 1. Durasi Jam Kerja (Senin-Minggu, Hadir + Dinas Luar, auto-koreksi 10:20 & 13:10)
 * 2. Lencana Kinerja Pekanan (Target minimal 37,5 jam/pekan)
 * 3. Standar Waktu Masuk (07:40) & Pulang (Sen-Rab 15:10, Kam 13:10, Jum 11:00; Sab-Min dikecualikan)
 * 4. Generator Catatan Evaluatif Otomatis yang Positif & Membangun
 * ============================================================================
 */

(function (global) {
  'use strict';

  const TIMEZONE = 'Asia/Jakarta';

  // Konstanta Detik Standar Harian
  const DEFAULT_MISSING_IN_SEC = 10 * 3600 + 20 * 60;  // 10:20:00 (lupa presensi datang)
  const DEFAULT_MISSING_OUT_SEC = 13 * 3600 + 10 * 60; // 13:10:00 (lupa presensi pulang lewat hari)
  const STANDARD_IN_SEC = 7 * 3600 + 40 * 60;          // 07:40:00 (patokan jam masuk)

  // Patokan jam pulang berdasarkan indeks hari (0=Minggu, 1=Senin ... 6=Sabtu)
  const STANDARD_OUT_BY_DAY = {
    0: null,                     // Minggu (dikecualikan)
    1: 15 * 3600 + 10 * 60,      // Senin: 15:10:00
    2: 15 * 3600 + 10 * 60,      // Selasa: 15:10:00
    3: 15 * 3600 + 10 * 60,      // Rabu: 15:10:00
    4: 13 * 3600 + 10 * 60,      // Kamis: 13:10:00
    5: 11 * 3600 + 0,            // Jumat: 11:00:00
    6: null                      // Sabtu (dikecualikan)
  };

  const HARI_NAMES = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];
  const HARI_SHORT = ['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab'];

  // ==========================================================================
  // 1. HELPER TANGGAL, WAKTU WIB & PARSING DETIK
  // ==========================================================================

  function getTodayIsoWib(nowDate = new Date()) {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: TIMEZONE,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit'
    }).formatToParts(nowDate);
    const map = {};
    parts.forEach((p) => { map[p.type] = p.value; });
    return `${map.year}-${map.month}-${map.day}`;
  }

  function parseIsoDateToUtcNoon(isoDate) {
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(isoDate || '').trim());
    if (!m) return null;
    return new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12, 0, 0));
  }

  function formatUtcDateToIso(utcDate) {
    const y = utcDate.getUTCFullYear();
    const m = String(utcDate.getUTCMonth() + 1).padStart(2, '0');
    const d = String(utcDate.getUTCDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }

  function getDayOfWeekFromIso(isoDate) {
    const dt = parseIsoDateToUtcNoon(isoDate);
    return dt ? dt.getUTCDay() : 1; // 0=Minggu .. 6=Sabtu
  }

  /**
   * Mendapatkan rentang Senin - Minggu untuk pekan yang memuat refIsoDate
   */
  function getWeekRangeFromIso(refIsoDate) {
    const dt = parseIsoDateToUtcNoon(refIsoDate) || parseIsoDateToUtcNoon(getTodayIsoWib());
    const day = dt.getUTCDay(); // 0=Min, 1=Sen..6=Sab
    const diffToMonday = day === 0 ? -6 : 1 - day;

    const monday = new Date(dt);
    monday.setUTCDate(dt.getUTCDate() + diffToMonday);

    const sunday = new Date(monday);
    sunday.setUTCDate(monday.getUTCDate() + 6);

    return {
      startISO: formatUtcDateToIso(monday),
      endISO: formatUtcDateToIso(sunday)
    };
  }

  /**
   * Mendapatkan rentang Senin - Minggu PENUH pekan sebelumnya (pekan lalu)
   */
  function getPreviousFullWeekRange(nowDate = new Date()) {
    const todayIso = getTodayIsoWib(nowDate);
    const currentWeek = getWeekRangeFromIso(todayIso);
    const currMon = parseIsoDateToUtcNoon(currentWeek.startISO);

    const prevMon = new Date(currMon);
    prevMon.setUTCDate(currMon.getUTCDate() - 7);

    const prevSun = new Date(currMon);
    prevSun.setUTCDate(currMon.getUTCDate() - 1);

    return {
      startISO: formatUtcDateToIso(prevMon),
      endISO: formatUtcDateToIso(prevSun)
    };
  }

  /**
   * Parsing string waktu ("HH:mm:ss", "HH:mm", atau "YYYY-MM-DD HH:mm:ss") ke detik sejak 00:00:00
   */
  function parseTimeToSeconds(rawTime) {
    if (!rawTime) return null;
    const str = String(rawTime).trim();
    const timePart = str.includes(' ') ? str.split(' ').pop() : str;
    const clean = timePart.replace(/\./g, ':');
    const parts = clean.split(':');
    if (parts.length < 2) return null;

    const hh = Number(parts[0]);
    const mm = Number(parts[1]);
    const ss = parts[2] !== undefined ? Number(parts[2]) : 0;

    if (!Number.isFinite(hh) || !Number.isFinite(mm) || !Number.isFinite(ss)) return null;
    if (hh < 0 || hh > 23 || mm < 0 || mm > 59 || ss < 0 || ss > 59) return null;
    return hh * 3600 + mm * 60 + ss;
  }

  function formatSecondsToHHMM(totalSec) {
    if (totalSec === null || totalSec === undefined || !Number.isFinite(totalSec)) return '-';
    const clamped = Math.max(0, Math.round(totalSec));
    const hh = Math.floor(clamped / 3600) % 24;
    const mm = Math.floor((clamped % 3600) / 60);
    return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
  }

  // ==========================================================================
  // 2. NORMALISASI LOG PRESENSI (KOMPATIBEL TAHAP 1 - 4)
  // ==========================================================================

  function normalizeAttendanceRecord(raw) {
    if (!raw || typeof raw !== 'object') return null;

    const rawKat = String(raw.kategori || raw.status || '').trim().toLowerCase();
    const rawSub = String(raw.sub_kategori || raw.subKategori || raw.jenis || '').trim().toLowerCase();

    let kategori = 'Lainnya';
    let subKategori = '-';

    if (rawKat.includes('hadir') || rawKat === 'datang' || rawKat === 'pulang') {
      kategori = 'Hadir';
      if (rawSub.includes('datang') || rawKat.includes('datang')) subKategori = 'Datang';
      else if (rawSub.includes('pulang') || rawKat.includes('pulang')) subKategori = 'Pulang';
    } else if (rawKat.includes('dinas') || rawKat === 'dl') {
      kategori = 'Dinas Luar';
      if (rawSub.includes('datang')) subKategori = 'Datang';
      else if (rawSub.includes('pulang')) subKategori = 'Pulang';
    } else if (rawKat.includes('sakit')) {
      kategori = 'Sakit';
    } else if (rawKat.includes('izin')) {
      kategori = 'Izin';
    }

    let tanggalIso = String(raw.tanggal_iso || raw.tanggal || raw.date || '').trim().slice(0, 10);
    let waktuStr = String(raw.waktu_wib || raw.waktu || raw.jam || raw.time || '').trim();

    if ((!tanggalIso || !waktuStr) && raw.timestamp) {
      const dt = new Date(raw.timestamp);
      if (!Number.isNaN(dt.getTime())) {
        const parts = new Intl.DateTimeFormat('en-CA', {
          timeZone: TIMEZONE,
          year: 'numeric',
          month: '2-digit',
          day: '2-digit',
          hour: '2-digit',
          minute: '2-digit',
          second: '2-digit',
          hour12: false
        }).formatToParts(dt);
        const m = {};
        parts.forEach((p) => { m[p.type] = p.value; });
        if (!tanggalIso) tanggalIso = `${m.year}-${m.month}-${m.day}`;
        if (!waktuStr) waktuStr = `${m.hour === '24' ? '00' : m.hour}:${m.minute}:${m.second}`;
      }
    }

    if (!/^\d{4}-\d{2}-\d{2}$/.test(tanggalIso)) return null;

    const seconds = parseTimeToSeconds(waktuStr);

    return {
      client_uuid: String(raw.client_uuid || raw.local_id || raw.id || ''),
      teacher_id: String(raw.teacher_id || raw.guru_id || raw.guruId || '').trim(),
      nama: String(raw.nama || raw.nama_guru || raw.namaGuru || '').trim(),
      nip: String(raw.nip || raw.nip_guru || '-').trim(),
      tanggal_iso: tanggalIso,
      waktu_wib: waktuStr.includes(' ') ? waktuStr.split(' ').pop() : waktuStr,
      seconds,
      kategori,
      sub_kategori: subKategori
    };
  }

  // ==========================================================================
  // 3. PERHITUNGAN HARIAN & PEKANAN PER GURU
  // ==========================================================================

  /**
   * Menghitung detail metrik harian untuk 1 guru pada tanggal tertentu.
   * Menggabungkan Hadir (Datang-Pulang) dan Dinas Luar (Datang-Pulang).
   */
  function evaluateSingleDay(tanggalIso, dayLogs, todayIsoWib) {
    const dow = getDayOfWeekFromIso(tanggalIso); // 0=Min..6=Sab
    const isWeekend = dow === 0 || dow === 6;

    const workLogs = dayLogs.filter(
      (l) => l.kategori === 'Hadir' || l.kategori === 'Dinas Luar'
    );
    const hasHadir = dayLogs.some((l) => l.kategori === 'Hadir');
    const hasDinasLuar = dayLogs.some((l) => l.kategori === 'Dinas Luar');
    const hasSakit = dayLogs.some((l) => l.kategori === 'Sakit');
    const hasIzin = dayLogs.some((l) => l.kategori === 'Izin');

    const datangSecs = workLogs
      .filter((l) => l.sub_kategori === 'Datang' && l.seconds !== null)
      .map((l) => l.seconds);

    const pulangSecs = workLogs
      .filter((l) => l.sub_kategori === 'Pulang' && l.seconds !== null)
      .map((l) => l.seconds);

    let effectiveInSec = null;
    let effectiveOutSec = null;
    let autoFilledIn = false;
    let autoFilledOut = false;
    let durationMinutes = 0;

    if (workLogs.length > 0) {
      if (datangSecs.length > 0 && pulangSecs.length > 0) {
        effectiveInSec = Math.min(...datangSecs);
        effectiveOutSec = Math.max(...pulangSecs);
      } else if (datangSecs.length === 0 && pulangSecs.length > 0) {
        // Aturan 1b: Lupa presensi datang -> otomatis dianggap 10:20:00
        effectiveInSec = DEFAULT_MISSING_IN_SEC;
        effectiveOutSec = Math.max(...pulangSecs);
        autoFilledIn = true;
      } else if (datangSecs.length > 0 && pulangSecs.length === 0) {
        // Aturan 1c: Lupa presensi pulang hingga berganti hari -> otomatis dianggap 13:10:00
        effectiveInSec = Math.min(...datangSecs);
        if (tanggalIso < todayIsoWib) {
          effectiveOutSec = DEFAULT_MISSING_OUT_SEC;
          autoFilledOut = true;
        }
      }

      if (effectiveInSec !== null && effectiveOutSec !== null) {
        // Aturan 1d: Pastikan tidak pernah menghasilkan durasi negatif (minimal 0 menit)
        const diffSec = Math.max(0, effectiveOutSec - effectiveInSec);
        durationMinutes = diffSec / 60;
      }
    }

    // Evaluasi Kedatangan (Patokan Masuk: 07:40:00) berdasarkan presensi datang aktual
    let actualInSec = datangSecs.length > 0 ? Math.min(...datangSecs) : null;
    let earlyInMinutes = 0;
    let lateInMinutes = 0;
    let isLate = false;

    if (actualInSec !== null) {
      if (actualInSec <= STANDARD_IN_SEC) {
        earlyInMinutes = (STANDARD_IN_SEC - actualInSec) / 60;
      } else {
        isLate = true;
        lateInMinutes = (actualInSec - STANDARD_IN_SEC) / 60;
      }
    }

    // Evaluasi Kepulangan (Sen-Rab 15:10, Kam 13:10, Jum 11:00; Sab-Min DIKECUALIKAN)
    let actualOutSec = pulangSecs.length > 0 ? Math.max(...pulangSecs) : null;
    let earlyOutMinutes = 0;
    let lateOutMinutes = 0;
    const standardOutSec = STANDARD_OUT_BY_DAY[dow];

    if (!isWeekend && standardOutSec !== null && actualOutSec !== null) {
      if (actualOutSec < standardOutSec) {
        earlyOutMinutes = (standardOutSec - actualOutSec) / 60;
      } else if (actualOutSec > standardOutSec) {
        lateOutMinutes = (actualOutSec - standardOutSec) / 60;
      }
    }

    return {
      tanggal_iso: tanggalIso,
      dayOfWeek: dow,
      hariName: HARI_NAMES[dow],
      hariShort: HARI_SHORT[dow],
      isWeekend,
      hasHadir,
      hasDinasLuar,
      hasSakit,
      hasIzin,
      isPresentWork: hasHadir || hasDinasLuar,
      actualInSec,
      actualOutSec,
      effectiveInSec,
      effectiveOutSec,
      autoFilledIn,
      autoFilledOut,
      durationMinutes,
      durationHours: durationMinutes / 60,
      earlyInMinutes,
      lateInMinutes,
      isLate,
      earlyOutMinutes,
      lateOutMinutes
    };
  }

  /**
   * Menentukan Lencana Kinerja Pekanan (Target minimal 37,5 jam/pekan)
   */
  function getPerformanceBadge(weeklyHours) {
    const h = Number(weeklyHours) || 0;
    if (h > 40) {
      return {
        tier: 'sangat_baik',
        label: 'Kinerja Sangat Baik',
        badgeClass: 'bg-emerald-100 text-emerald-800 border-emerald-300',
        dotClass: 'bg-emerald-500',
        chartColor: '#10B981'
      };
    }
    if (h >= 37.5) {
      return {
        tier: 'baik',
        label: 'Kinerja Baik',
        badgeClass: 'bg-blue-100 text-blue-800 border-blue-300',
        dotClass: 'bg-blue-600',
        chartColor: '#2563EB'
      };
    }
    if (h >= 35) {
      return {
        tier: 'cukup_baik',
        label: 'Kinerja Cukup Baik',
        badgeClass: 'bg-amber-100 text-amber-800 border-amber-300',
        dotClass: 'bg-amber-500',
        chartColor: '#F59E0B'
      };
    }
    return {
      tier: 'kurang_baik',
      label: 'Kinerja Kurang Baik',
      badgeClass: 'bg-rose-100 text-rose-800 border-rose-300',
      dotClass: 'bg-rose-500',
      chartColor: '#F43F5E'
    };
  }

  /**
   * Generator Catatan Evaluatif Otomatis (positif, membangun, personal, & profesional)
   */
  function generateEvaluativeNarrative(metrics) {
    const nama = metrics.nama || 'Bapak/Ibu Guru';
    const avgHoursStr = metrics.avgWeeklyHours.toFixed(1).replace('.', ',');
    const badgeTier = metrics.badge.tier;
    const totalPresent = metrics.hadirDays + metrics.dinasLuarDays;
    const lateCount = metrics.lateCount;
    const arrivalRecords = metrics.arrivalCount;

    let pembuka = '';
    if (badgeTier === 'sangat_baik') {
      pembuka = `Dedikasi ${nama} sangat membanggakan dengan capaian rata-rata ${avgHoursStr} jam kerja/pekan (melampaui standar 37,5 jam).`;
    } else if (badgeTier === 'baik') {
      pembuka = `Kinerja ${nama} berjalan sangat stabil dan memenuhi standar beban kerja sekolah dengan rata-rata ${avgHoursStr} jam kerja/pekan.`;
    } else if (badgeTier === 'cukup_baik') {
      pembuka = `Kontribusi ${nama} cukup baik dengan rata-rata ${avgHoursStr} jam kerja/pekan, sedikit lagi mencapai target optimal 37,5 jam/pekan.`;
    } else {
      pembuka = `Terima kasih atas pengabdian ${nama}. Saat ini akumulasi tercatat rata-rata ${avgHoursStr} jam kerja/pekan; pastikan presensi datang dan pulang selalu tercatat lengkap setiap hari bertugas.`;
    }

    let ketepatan = '';
    if (arrivalRecords > 0) {
      if (lateCount === 0) {
        ketepatan = ` Kedisiplinan waktu hadir sangat patut diapresiasi karena selalu hadir tepat waktu sebelum pukul 07.40 WIB.`;
      } else if (lateCount <= 2) {
        ketepatan = ` Ketepatan waktu datang secara umum sudah baik (tercatat ${lateCount} kali melewati 07.40 WIB) dan dapat terus ditingkatkan.`;
      } else {
        ketepatan = ` Perlu sedikit penyesuaian jadwal keberangkatan agar kehadiran pagi lebih konsisten sebelum pukul 07.40 WIB.`;
      }
    } else if (totalPresent > 0) {
      ketepatan = ` Mohon pastikan melakukan rekam presensi datang di pagi hari agar pencatatan jam kerja semakin akurat.`;
    }

    let kehadiran = '';
    if (metrics.dinasLuarDays > 0 && metrics.hadirDays > 0) {
      kehadiran = ` Sinergi kehadiran tatap muka (${metrics.hadirDays} hari) dan tugas Dinas Luar (${metrics.dinasLuarDays} hari) terlaksana dengan sangat bertanggung jawab.`;
    } else if (totalPresent > 0) {
      kehadiran = ` Partisipasi kehadiran aktif sebanyak ${totalPresent} hari menjadi teladan positif bagi lingkungan sekolah.`;
    }

    return `${pembuka}${ketepatan}${kehadiran}`;
  }

  /**
   * Menghitung analisis lengkap untuk seluruh guru pada rentang tanggal [startISO, endISO]
   */
  function analyzeTeachersPeriod(teachersList, rawAttendanceList, startISO, endISO, options = {}) {
    const todayIsoWib = options.todayIsoWib || getTodayIsoWib();
    const normalizedLogs = (rawAttendanceList || [])
      .map(normalizeAttendanceRecord)
      .filter((l) => l && l.tanggal_iso >= startISO && l.tanggal_iso <= endISO);

    // Hitung jumlah pekan pada rentang tanggal
    const startUtc = parseIsoDateToUtcNoon(startISO);
    const endUtc = parseIsoDateToUtcNoon(endISO);
    const totalDaysInRange =
      startUtc && endUtc ? Math.max(1, Math.floor((endUtc - startUtc) / 86400000) + 1) : 7;
    const weeksCount = options.forceSingleWeek ? 1 : Math.max(1, totalDaysInRange / 7);

    // Indeks guru dari master Teachers + guru yang muncul di log presensi
    const teacherMap = new Map();
    (teachersList || []).forEach((t, idx) => {
      const id = String(t.id || '').trim();
      const nip = String(t.nip || '-').trim();
      const nama = String(t.nama || t.nama_guru || 'Tanpa Nama').trim();
      const mapKey = id || `${nama.toLowerCase()}__${nip}`;
      teacherMap.set(mapKey, {
        id: id || `TCH-AUTO-${idx + 1}`,
        nama,
        nip: nip || '-',
        aktif: t.aktif !== undefined ? String(t.aktif) : 'true',
        logs: []
      });
    });

    normalizedLogs.forEach((log) => {
      let target = null;
      for (const entry of teacherMap.values()) {
        if (
          (log.teacher_id && entry.id === log.teacher_id) ||
          (log.nip && log.nip !== '-' && entry.nip === log.nip) ||
          (log.nama && entry.nama.toLowerCase() === log.nama.toLowerCase())
        ) {
          target = entry;
          break;
        }
      }
      if (!target) {
        const fallbackKey = log.teacher_id || `${log.nama.toLowerCase()}__${log.nip}`;
        target = {
          id: log.teacher_id || fallbackKey,
          nama: log.nama || 'Guru Tidak Terdaftar',
          nip: log.nip || '-',
          aktif: 'true',
          logs: []
        };
        teacherMap.set(fallbackKey, target);
      }
      target.logs.push(log);
    });

    const results = [];

    teacherMap.forEach((teacher) => {
      // Kelompokkan log guru berdasarkan tanggal_iso
      const logsByDate = new Map();
      teacher.logs.forEach((l) => {
        if (!logsByDate.has(l.tanggal_iso)) logsByDate.set(l.tanggal_iso, []);
        logsByDate.get(l.tanggal_iso).push(l);
      });

      const dailyDetails = [];
      let totalMinutes = 0;
      let hadirDays = 0;
      let dinasLuarDays = 0;
      let sakitDays = 0;
      let izinDays = 0;

      // Metrik Kedatangan
      let arrivalCount = 0;
      let totalArrivalSec = 0;
      let totalEarlyInMin = 0;
      let lateCount = 0;
      let totalLateInMin = 0;

      // Metrik Kepulangan (Sen-Jum)
      let departureWeekdayCount = 0;
      let totalEarlyOutMin = 0;
      let totalLateOutMin = 0;

      // Distribusi Jam Harian Senin (1) .. Minggu (0)
      const weekdayMinutes = [0, 0, 0, 0, 0, 0, 0]; // index 0=Min, 1=Sen .. 6=Sab

      logsByDate.forEach((dayLogs, tanggalIso) => {
        const evalDay = evaluateSingleDay(tanggalIso, dayLogs, todayIsoWib);
        dailyDetails.push(evalDay);

        totalMinutes += evalDay.durationMinutes;
        weekdayMinutes[evalDay.dayOfWeek] += evalDay.durationMinutes;

        if (evalDay.hasHadir) hadirDays += 1;
        if (evalDay.hasDinasLuar) dinasLuarDays += 1;
        if (evalDay.hasSakit) sakitDays += 1;
        if (evalDay.hasIzin) izinDays += 1;

        if (evalDay.actualInSec !== null) {
          arrivalCount += 1;
          totalArrivalSec += evalDay.actualInSec;
          totalEarlyInMin += evalDay.earlyInMinutes;
          if (evalDay.isLate) {
            lateCount += 1;
            totalLateInMin += evalDay.lateInMinutes;
          }
        }

        if (!evalDay.isWeekend && evalDay.actualOutSec !== null) {
          departureWeekdayCount += 1;
          totalEarlyOutMin += evalDay.earlyOutMinutes;
          totalLateOutMin += evalDay.lateOutMinutes;
        }
      });

      dailyDetails.sort((a, b) => a.tanggal_iso.localeCompare(b.tanggal_iso));

      const totalHours = totalMinutes / 60;
      const avgWeeklyHours = totalHours / weeksCount;
      const badge = getPerformanceBadge(avgWeeklyHours);

      const avgArrivalSec = arrivalCount > 0 ? totalArrivalSec / arrivalCount : null;
      const avgEarlyInMinutes = arrivalCount > 0 ? totalEarlyInMin / arrivalCount : 0;
      const avgLateInMinutes = lateCount > 0 ? totalLateInMin / lateCount : 0;

      const avgEarlyOutMinutes = departureWeekdayCount > 0 ? totalEarlyOutMin / departureWeekdayCount : 0;
      const avgLateOutMinutes = departureWeekdayCount > 0 ? totalLateOutMin / departureWeekdayCount : 0;

      const totalActiveAttendance = hadirDays + dinasLuarDays;
      const totalAbsenceLeave = sakitDays + izinDays;

      // Susun array jam Senin -> Minggu [Sen, Sel, Rab, Kam, Jum, Sab, Min]
      const monToSunHours = [1, 2, 3, 4, 5, 6, 0].map((dow) =>
        Number((weekdayMinutes[dow] / 60).toFixed(2))
      );

      const record = {
        id: teacher.id,
        nama: teacher.nama,
        nip: teacher.nip,
        aktif: teacher.aktif,
        totalMinutes,
        totalHours,
        avgWeeklyHours,
        badge,
        hadirDays,
        dinasLuarDays,
        sakitDays,
        izinDays,
        totalActiveAttendance,
        totalAbsenceLeave,
        arrivalCount,
        avgArrivalSec,
        avgArrivalFormatted: formatSecondsToHHMM(avgArrivalSec),
        avgEarlyInMinutes,
        lateCount,
        avgLateInMinutes,
        departureWeekdayCount,
        avgEarlyOutMinutes,
        avgLateOutMinutes,
        monToSunHours,
        dailyDetails,
        evaluativeNote: ''
      };

      record.evaluativeNote = generateEvaluativeNarrative(record);
      results.push(record);
    });

    return results;
  }

  /**
   * Fungsi jembatan resmi untuk dipakai oleh js/rekap.js (Tahap 4)
   * Menghitung rata-rata jam kerja per pekan untuk 1 guru pada rentang [startISO, endISO]
   */
  function hitungRataJamKerjaPerPekan(guruLogs, startISO, endISO) {
    const analyzed = analyzeTeachersPeriod(
      [{ id: 'SINGLE', nama: 'Guru', nip: '-' }],
      guruLogs || [],
      startISO,
      endISO
    );
    return analyzed.length > 0 ? analyzed[0].avgWeeklyHours : 0;
  }

  const AnalyticsEngine = {
    STANDARD_IN_SEC,
    STANDARD_OUT_BY_DAY,
    DEFAULT_MISSING_IN_SEC,
    DEFAULT_MISSING_OUT_SEC,
    getTodayIsoWib,
    getWeekRangeFromIso,
    getPreviousFullWeekRange,
    parseTimeToSeconds,
    formatSecondsToHHMM,
    normalizeAttendanceRecord,
    evaluateSingleDay,
    getPerformanceBadge,
    generateEvaluativeNarrative,
    analyzeTeachersPeriod,
    hitungRataJamKerjaPerPekan
  };

  global.AnalyticsEngine = AnalyticsEngine;
  global.hitungRataJamKerjaPerPekan = hitungRataJamKerjaPerPekan;
})(window);