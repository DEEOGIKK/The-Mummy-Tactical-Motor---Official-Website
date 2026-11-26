// Shared Supabase client, formatters, geo helpers, audio alerts & lightweight PIN auth

(function () {
  const cfg = window.MTM_CONFIG;
  if (!window.supabase) {
    console.error('Supabase JS library failed to load.');
    return;
  }

  const sb = window.supabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_KEY, {
    realtime: {
      params: { eventsPerSecond: 10 }
    }
  });

  function formatRupiah(amount) {
    const num = Number(amount || 0);
    return 'Rp ' + num.toLocaleString('id-ID');
  }

  function escapeHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function formatWitaTime(dateInput) {
    const d = dateInput ? new Date(dateInput) : new Date();
    return d.toLocaleTimeString('id-ID', {
      timeZone: 'Asia/Makassar',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false
    }).replace('.', ':') + ' WITA';
  }

  function formatWitaFull(dateInput) {
    const d = dateInput ? new Date(dateInput) : new Date();
    const dateStr = d.toLocaleDateString('id-ID', {
      timeZone: 'Asia/Makassar',
      day: '2-digit',
      month: 'short',
      year: 'numeric'
    });
    return `${dateStr}, ${formatWitaTime(d)}`;
  }

  function getWitaDateISO(dateInput) {
    const d = dateInput ? new Date(dateInput) : new Date();
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Makassar',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit'
    }).formatToParts(d);
    const get = (t) => parts.find((p) => p.type === t)?.value || '';
    return `${get('year')}-${get('month')}-${get('day')}`;
  }

  function isWorkshopOpenWita() {
    const now = new Date();
    const hourStr = new Intl.DateTimeFormat('en-US', {
      timeZone: 'Asia/Makassar',
      hour: '2-digit',
      hour12: false
    }).format(now);
    const h = Number(hourStr);
    return h >= 8 && h < 17;
  }

  function generateQueueNumber(sequenceIndex) {
    const d = new Date();
    const parts = new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Makassar',
      day: '2-digit',
      month: '2-digit',
      year: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false
    }).formatToParts(d);
    const get = (t) => parts.find((p) => p.type === t)?.value || '00';
    const seq = String(sequenceIndex).padStart(2, '0');
    const rand = String(Math.floor(Math.random() * 90 + 10));
    return `TMT#${seq}#${get('day')}${get('month')}${get('year')}-${get('hour')}${get('minute')}${rand}`;
  }

  function generateArrivalWindow() {
    const now = new Date();
    // Recommend arrival starting 30 mins from now, 2-hour window
    const start = new Date(now.getTime() + 30 * 60 * 1000);
    const end = new Date(start.getTime() + 2 * 60 * 60 * 1000);
    const fmt = (dt) =>
      dt.toLocaleTimeString('id-ID', {
        timeZone: 'Asia/Makassar',
        hour: '2-digit',
        minute: '2-digit',
        hour12: false
      }).replace('.', ':');
    return `${fmt(start)} - ${fmt(end)} WITA`;
  }

  function haversineKm(lat1, lng1, lat2, lng2) {
    const toRad = (deg) => (deg * Math.PI) / 180;
    const R = 6371;
    const dLat = toRad(lat2 - lat1);
    const dLon = toRad(lng2 - lng1);
    const a =
      Math.sin(dLat / 2) ** 2 +
      Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
    return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  }

  function maskName(name) {
    const clean = String(name || '').trim();
    if (!clean) return 'Pelanggan';
    if (clean.startsWith('Pelanggan #')) return clean;
    const parts = clean.split(/\s+/);
    const first = parts[0];
    const rest = parts[1] ? ` ${parts[1][0].toUpperCase()}.` : '';
    return `${first}${rest}`;
  }

  function maskPhone(phone) {
    const digits = String(phone || '').replace(/\D/g, '');
    if (digits.length < 6) return '08XX-XXXX-XXXX';
    return `${digits.slice(0, 4)}-XXXX-XX${digits.slice(-2)}`;
  }

  function toWaLink(phone, text = '') {
    let digits = String(phone || '').replace(/\D/g, '');
    if (digits.startsWith('0')) digits = '62' + digits.slice(1);
    if (!digits.startsWith('62') && digits.length >= 8) digits = '62' + digits;
    const q = text ? `?text=${encodeURIComponent(text)}` : '';
    return `https://wa.me/${digits}${q}`;
  }

  function showToast(message, type = 'default') {
    let container = document.getElementById('mtm-toast-container');
    if (!container) {
      container = document.createElement('div');
      container.id = 'mtm-toast-container';
      container.className = 'toast-container';
      document.body.appendChild(container);
    }
    const toast = document.createElement('div');
    toast.className = `toast ${type !== 'default' ? type : ''}`;
    toast.textContent = message;
    container.appendChild(toast);
    setTimeout(() => {
      toast.remove();
    }, 4200);
  }

  // Web Audio API notification chime (no external audio file needed)
  let audioCtx = null;
  function unlockAudio() {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return false;
    if (!audioCtx) audioCtx = new Ctx();
    if (audioCtx.state === 'suspended') audioCtx.resume();
    return true;
  }

  function playChime(urgent = false) {
    try {
      if (!unlockAudio() || !audioCtx) return;
      const now = audioCtx.currentTime;
      const freqs = urgent ? [880, 1174.66, 880, 1174.66] : [659.25, 880];
      freqs.forEach((f, idx) => {
        const osc = audioCtx.createOscillator();
        const gain = audioCtx.createGain();
        osc.type = urgent ? 'triangle' : 'sine';
        osc.frequency.setValueAtTime(f, now + idx * 0.14);
        gain.gain.setValueAtTime(0.001, now + idx * 0.14);
        gain.gain.exponentialRampToValueAtTime(0.22, now + idx * 0.14 + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.14 + 0.13);
        osc.connect(gain);
        gain.connect(audioCtx.destination);
        osc.start(now + idx * 0.14);
        osc.stop(now + idx * 0.14 + 0.14);
      });
    } catch (e) {
      // Audio blocked before user interaction
    }
  }

  function getPayUrl(bookingId, type = 'dp') {
    // Uses current origin when testing locally, or mummytactical.pemstd.my.id in prod
    const base = window.location.origin.startsWith('http')
      ? window.location.origin
      : cfg.SUBDOMAIN_ORIGIN;
    return `${base}/bayar/?id=${encodeURIComponent(bookingId)}&type=${encodeURIComponent(type)}`;
  }

  function renderQrInto(el, text, size = 180) {
    if (!el) return;
    el.innerHTML = '';
    if (window.MTM_QR && typeof window.MTM_QR.toSvg === 'function') {
      try {
        el.innerHTML = window.MTM_QR.toSvg(text, size);
        return;
      } catch (err) {
        console.error('QR generation error:', err);
      }
    }
    el.innerHTML = `<div class="mono text-xs" style="padding:12px;border:1px solid #ccc;word-break:break-all;">${escapeHtml(text)}</div>`;
  }

  // Lightweight Staff Session (Profil + PIN) stored in sessionStorage
  function getStaffSession(requiredRole) {
    try {
      const raw = sessionStorage.getItem('mtm_staff_session');
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (requiredRole && parsed.role !== requiredRole && parsed.role !== 'owner') {
        return null;
      }
      return parsed;
    } catch {
      return null;
    }
  }

  function clearStaffSession() {
    sessionStorage.removeItem('mtm_staff_session');
  }

  async function requireStaffLogin(allowedRoles, mountEl, onSuccess) {
    const existing = getStaffSession();
    if (existing && allowedRoles.includes(existing.role)) {
      onSuccess(existing);
      return;
    }

    const { data: employees, error } = await sb
      .from('employees')
      .select('id, employee_code, name, role, job_title, pin_code, attendance_status')
      .in('role', allowedRoles)
      .order('id', { ascending: true });

    if (error || !employees || employees.length === 0) {
      mountEl.innerHTML = `<div class="card"><div class="alert alert-red">Gagal memuat profil staf: ${escapeHtml(error?.message || 'Tidak ada data')}</div></div>`;
      return;
    }

    const roleLabel = allowedRoles.join(' / ').toUpperCase();
    mountEl.innerHTML = `
      <div class="card" style="max-width:420px;margin:28px auto;">
        <div class="card-header">
          <div>
            <p class="section-label">Akses Internal • ${escapeHtml(roleLabel)}</p>
            <h2 class="card-title">Masuk Profil Staf</h2>
            <p class="card-subtitle">Pilih nama Anda dan masukkan PIN akses untuk melanjutkan.</p>
          </div>
          <span class="badge badge-dark">PIN</span>
        </div>
        <form id="mtm-pin-form" class="form-stack">
          <div class="field">
            <label for="mtm-emp-select">Profil Staf</label>
            <select id="mtm-emp-select" class="select" required>
              ${employees
                .map(
                  (e) =>
                    `<option value="${e.id}">${escapeHtml(e.name)} — ${escapeHtml(e.job_title)} (${escapeHtml(e.employee_code)})</option>`
                )
                .join('')}
            </select>
          </div>
          <div class="field">
            <label for="mtm-pin-input">PIN Akses</label>
            <input id="mtm-pin-input" class="input mono" type="password" inputmode="numeric" maxlength="6" placeholder="Masukkan PIN (mis. 1111)" required />
            <span class="field-hint">Demo PIN: Made (1111) • Komang (2222) • Putu Kasir (3333) • Owner (0000)</span>
          </div>
          <div id="mtm-pin-error" class="alert alert-red hidden"></div>
          <button type="submit" class="btn btn-primary btn-block">Masuk Sekarang</button>
        </form>
      </div>
    `;

    const form = document.getElementById('mtm-pin-form');
    const errBox = document.getElementById('mtm-pin-error');
    form.addEventListener('submit', (ev) => {
      ev.preventDefault();
      const empId = Number(document.getElementById('mtm-emp-select').value);
      const pin = document.getElementById('mtm-pin-input').value.trim();
      const emp = employees.find((e) => e.id === empId);
      if (!emp || emp.pin_code !== pin) {
        errBox.textContent = 'PIN tidak cocok. Silakan periksa kembali PIN Anda.';
        errBox.classList.remove('hidden');
        return;
      }
      const sessionObj = {
        id: emp.id,
        employee_code: emp.employee_code,
        name: emp.name,
        role: emp.role,
        job_title: emp.job_title
      };
      sessionStorage.setItem('mtm_staff_session', JSON.stringify(sessionObj));
      unlockAudio();
      onSuccess(sessionObj);
    });
  }

  function statusLabel(status) {
    const map = {
      menunggu_konfirmasi: { text: 'Menunggu Konfirmasi', cls: 'badge-amber' },
      terkonfirmasi: { text: 'Terkonfirmasi', cls: 'badge-blue' },
      menunggu_dp: { text: 'Menunggu DP 20K', cls: 'badge-amber' },
      dikerjakan: { text: 'Sedang Dikerjakan', cls: 'badge-dark' },
      selesai_mekanik: { text: 'Siap Bayar di Kasir', cls: 'badge-green' },
      lunas_selesai: { text: 'Lunas & Selesai', cls: 'badge-green' },
      dibatalkan: { text: 'Dibatalkan', cls: 'badge-red' }
    };
    return map[status] || { text: status, cls: 'badge-neutral' };
  }

  window.MTM = {
    sb,
    cfg,
    formatRupiah,
    escapeHtml,
    formatWitaTime,
    formatWitaFull,
    getWitaDateISO,
    isWorkshopOpenWita,
    generateQueueNumber,
    generateArrivalWindow,
    haversineKm,
    maskName,
    maskPhone,
    toWaLink,
    showToast,
    unlockAudio,
    playChime,
    getPayUrl,
    renderQrInto,
    getStaffSession,
    clearStaffSession,
    requireStaffLogin,
    statusLabel
  };
})();
