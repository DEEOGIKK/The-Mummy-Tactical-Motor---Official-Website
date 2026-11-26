// /booking page — Mobile-first (iPhone 12 Pro), expands to 2-col on desktop
// Live Realtime updates without blind DOM refreshes + live sync with Owner's Daftar Jasa
(async function () {
  const {
    sb,
    cfg,
    escapeHtml,
    formatRupiah,
    generateQueueNumber,
    generateArrivalWindow,
    haversineKm,
    toWaLink,
    showToast,
    getPayUrl,
    renderQrInto,
    statusLabel
  } = window.MTM;

  const root = document.getElementById('booking-root');
  root.innerHTML = `<div class="card"><div class="row-wrap"><div class="spinner"></div><span class="text-sm text-muted">Menyiapkan halaman booking...</span></div></div>`;

  const [{ data: settings }, { data: services }, { data: oilItems }] = await Promise.all([
    sb.from('workshop_settings').select('*').eq('id', 1).maybeSingle(),
    sb.from('services').select('*').eq('is_active', true).order('sort_order', { ascending: true }),
    sb.from('inventory_items').select('*').eq('category', 'oli').order('name', { ascending: true })
  ]);

  let ws = settings || {
    workshop_lat: cfg.DEFAULT_WORKSHOP.lat,
    workshop_lng: cfg.DEFAULT_WORKSHOP.lng,
    max_radius_km: 5.0,
    whatsapp_number: cfg.DEFAULT_WORKSHOP.whatsapp
  };

  let servicesList = services || [];
  let oilsList = oilItems || [];

  // State persisted across refresh & browser close/reopen
  let activeBookingId =
    localStorage.getItem('mtm_active_booking_id') ||
    sessionStorage.getItem('mtm_active_booking_id') ||
    null;
  let activeBooking = null;
  let bookingParts = [];
  let lastRightSignature = '';
  let waitTimerInterval = null;
  let otwAnimInterval = null;
  let realtimeSub = null;

  // Map instances
  let selectorMap = null;
  let selectorMarker = null;
  let selectedLat = ws.workshop_lat + 0.008;
  let selectedLng = ws.workshop_lng + 0.006;
  let selectedDistanceKm = haversineKm(ws.workshop_lat, ws.workshop_lng, selectedLat, selectedLng);

  let otwMap = null;
  let otwMechanicMarker = null;

  function persistBookingId(id) {
    if (id) {
      localStorage.setItem('mtm_active_booking_id', String(id));
      sessionStorage.setItem('mtm_active_booking_id', String(id));
      activeBookingId = String(id);
    } else {
      localStorage.removeItem('mtm_active_booking_id');
      sessionStorage.removeItem('mtm_active_booking_id');
      activeBookingId = null;
    }
  }

  function renderServicesTableRows() {
    const tbody = document.getElementById('services-table-body');
    if (!tbody) return;
    tbody.innerHTML = servicesList
      .map(
        (s) => `
      <tr>
        <td class="fw-bold">${escapeHtml(s.name)}</td>
        <td class="mono">${escapeHtml(s.price_label)}</td>
        <td>${escapeHtml(s.duration_label)}</td>
        <td>
          <span class="badge ${s.is_call_service_available ? 'badge-green' : 'badge-red'}">
            ${s.is_call_service_available ? 'Tersedia' : 'Tidak Tersedia'}
          </span>
        </td>
      </tr>
    `
      )
      .join('');
  }

  function renderServiceDropdownOptions(preserveVal) {
    const sel = document.getElementById('service-select');
    if (!sel) return;
    const prev = preserveVal ?? sel.value;
    sel.innerHTML = `
      <option value="">-- Pilih Jasa --</option>
      ${servicesList
        .map(
          (s) =>
            `<option value="${s.id}" data-slug="${escapeHtml(s.slug)}" data-call="${s.is_call_service_available}">${escapeHtml(s.name)} (${escapeHtml(s.price_label)})</option>`
        )
        .join('')}
    `;
    if (prev && servicesList.some((s) => String(s.id) === String(prev))) {
      sel.value = prev;
    }
  }

  function renderOilDropdownOptions(preserveVal) {
    const sel = document.getElementById('oil-select');
    if (!sel) return;
    const prev = preserveVal ?? sel.value;
    sel.innerHTML = `
      <option value="">-- Pilih Oli --</option>
      ${oilsList
        .map(
          (o) =>
            `<option value="${o.id}" data-stock="${o.stock}" data-price="${o.sell_price}">${escapeHtml(o.name)} — ${formatRupiah(o.sell_price)} (Stok: ${o.stock})</option>`
        )
        .join('')}
    `;
    if (prev && oilsList.some((o) => String(o.id) === String(prev))) {
      sel.value = prev;
    }
  }

  root.innerHTML = `
    <!-- Panel Atas: Tabel List Jasa -->
    <section class="card stack-sm">
      <div class="row-between">
        <div>
          <p class="section-label" style="margin-bottom:2px;">Panel Atas • Katalog Bengkel</p>
          <h1 class="card-title">Daftar Jasa &amp; Estimasi</h1>
        </div>
        <span class="badge badge-neutral">Live Database</span>
      </div>
      <div class="table-wrap">
        <table class="data-table">
          <thead>
            <tr>
              <th>Nama Jasa</th>
              <th>Estimasi Harga</th>
              <th>Waktu Pengerjaan</th>
              <th>Layanan Panggilan</th>
            </tr>
          </thead>
          <tbody id="services-table-body"></tbody>
        </table>
      </div>
    </section>

    <div class="booking-grid">
      <!-- Panel Kiri: Form Booking -->
      <section class="card stack-md">
        <div>
          <p class="section-label" style="margin-bottom:2px;">Panel Kiri • Form Pemesanan</p>
          <h2 class="card-title">Isi Data Servis Motor</h2>
          <p class="card-subtitle">Nomor WhatsApp wajib diisi untuk tiket antrean &amp; konfirmasi kasir.</p>
        </div>

        <form id="booking-form" class="form-stack">
          <div class="field">
            <label for="cust-name">Nama Pelanggan *</label>
            <input id="cust-name" class="input" type="text" placeholder="Contoh: Wayan S." required />
          </div>

          <div class="field">
            <label for="cust-wa">Nomor WhatsApp *</label>
            <input id="cust-wa" class="input mono" type="tel" inputmode="tel" placeholder="Contoh: 081234567890" required />
            <span class="field-hint">Digunakan untuk konfirmasi kedatangan di kasir &amp; kirim e-Nota.</span>
          </div>

          <div class="field">
            <label for="motor-select">Jenis Motor *</label>
            <select id="motor-select" class="select" required>
              <option value="">-- Pilih Jenis Motor --</option>
              <option value="Vario">Vario</option>
              <option value="Beat">Beat</option>
              <option value="NMAX">NMAX</option>
              <option value="Aerox">Aerox</option>
              <option value="Jupiter">Jupiter</option>
              <option value="Supra">Supra</option>
              <option value="__manual__">Ketik Manual...</option>
            </select>
          </div>

          <div id="manual-motor-wrap" class="field hidden">
            <label for="motor-manual">Ketik Jenis / Nama Motor *</label>
            <input id="motor-manual" class="input" type="text" placeholder="Contoh: Scoopy 2022 / CRF 150" />
          </div>

          <div class="field">
            <label for="service-select">Jasa yang Dipilih *</label>
            <select id="service-select" class="select" required></select>
          </div>

          <div id="servis-notes-wrap" class="field hidden">
            <label for="servis-notes">Keterangan Servis *</label>
            <input id="servis-notes" class="input" type="text" placeholder="Misal: ganti spakbor, ganti vbelt, setting kirian, dll" />
          </div>

          <div id="oil-select-wrap" class="field hidden">
            <label for="oil-select">Pilih Jenis Oli dari Stok *</label>
            <select id="oil-select" class="select"></select>
            <div id="oil-stock-alert" class="alert alert-red hidden"></div>
          </div>

          <div class="field">
            <label for="mode-select">Layanan *</label>
            <select id="mode-select" class="select" required>
              <option value="Datang ke Bengkel">Datang ke Bengkel</option>
              <option value="Layanan Panggilan">Layanan Panggilan (DP Rp 20.000)</option>
            </select>
            <span id="mode-lock-hint" class="field-hint hidden" style="color:var(--amber);font-weight:600;">
              Layanan Panggilan terkunci untuk jasa yang dipilih (hanya dikerjakan di bengkel).
            </span>
          </div>

          <!-- Layanan Panggilan Privacy Consent & Interactive Map -->
          <div id="call-service-wrap" class="stack-sm hidden">
            <label class="checkbox-row">
              <input id="consent-checkbox" type="checkbox" />
              <span>Saya setuju data kontak &amp; lokasi digunakan untuk layanan servis bengkel.</span>
            </label>

            <div id="map-selector-section" class="stack-sm hidden" style="padding:12px;border:1px solid var(--border);border-radius:12px;background:var(--surface-soft);">
              <div class="row-between">
                <span class="text-xs fw-bold">Peta Digital Interaktif (Radius Maks. ${ws.max_radius_km} km)</span>
                <button type="button" id="btn-gps" class="btn btn-sm btn-secondary">📍 Gunakan GPS Saya</button>
              </div>
              <div id="selector-map" class="map-box"></div>
              <div class="field">
                <label for="cust-address">Patokan Alamat / Banjar</label>
                <input id="cust-address" class="input" type="text" placeholder="Contoh: Sebelah Balai Banjar Megati Kelod" />
              </div>
              <div id="radius-status-box" class="alert alert-info"></div>
            </div>
          </div>

          <button type="submit" id="btn-submit-booking" class="btn btn-primary btn-block" disabled>
            Booking Sekarang
          </button>
        </form>
      </section>

      <!-- Panel Kanan: Live Status, Queue, QR DP, OTW Map -->
      <section class="card stack-md" id="right-panel">
        <div class="row-between">
          <div>
            <p class="section-label" style="margin-bottom:2px;">Panel Kanan • Status Antrean</p>
            <h2 class="card-title">Monitor Pesanan Anda</h2>
          </div>
          <span class="live-dot" title="Tersinkronisasi Realtime"></span>
        </div>
        <div id="right-panel-body" class="stack-md">
          <div class="alert alert-info">
            Belum ada pesanan aktif di perangkat ini. Isi form di sebelah kiri untuk membuat antrean baru.
          </div>
        </div>
      </section>
    </div>
  `;

  renderServicesTableRows();
  renderServiceDropdownOptions();
  renderOilDropdownOptions();

  // DOM References
  const formEl = document.getElementById('booking-form');
  const custNameEl = document.getElementById('cust-name');
  const custWaEl = document.getElementById('cust-wa');
  const motorSelectEl = document.getElementById('motor-select');
  const manualMotorWrap = document.getElementById('manual-motor-wrap');
  const motorManualEl = document.getElementById('motor-manual');
  const serviceSelectEl = document.getElementById('service-select');
  const servisNotesWrap = document.getElementById('servis-notes-wrap');
  const servisNotesEl = document.getElementById('servis-notes');
  const oilSelectWrap = document.getElementById('oil-select-wrap');
  const oilSelectEl = document.getElementById('oil-select');
  const oilStockAlert = document.getElementById('oil-stock-alert');
  const modeSelectEl = document.getElementById('mode-select');
  const modeLockHint = document.getElementById('mode-lock-hint');
  const callServiceWrap = document.getElementById('call-service-wrap');
  const consentCheckbox = document.getElementById('consent-checkbox');
  const mapSelectorSection = document.getElementById('map-selector-section');
  const btnGps = document.getElementById('btn-gps');
  const custAddressEl = document.getElementById('cust-address');
  const radiusStatusBox = document.getElementById('radius-status-box');
  const btnSubmit = document.getElementById('btn-submit-booking');
  const rightBody = document.getElementById('right-panel-body');

  function getSelectedService() {
    const id = Number(serviceSelectEl.value);
    return servicesList.find((s) => s.id === id) || null;
  }

  function updateRadiusUI() {
    selectedDistanceKm = haversineKm(ws.workshop_lat, ws.workshop_lng, selectedLat, selectedLng);
    const within = selectedDistanceKm <= Number(ws.max_radius_km || 5);
    const waConsult = toWaLink(
      ws.whatsapp_number,
      `Halo admin, lokasi saya berjarak ${selectedDistanceKm.toFixed(2)} km dari bengkel. Saya ingin konsultasi servis.`
    );
    if (within) {
      radiusStatusBox.className = 'alert alert-green';
      radiusStatusBox.innerHTML = `
        <strong>Dalam Jangkauan (${selectedDistanceKm.toFixed(2)} km)</strong>
        <span>Lokasi berada dalam radius maksimal ${ws.max_radius_km} km dari bengkel.</span>
      `;
    } else {
      radiusStatusBox.className = 'alert alert-red';
      radiusStatusBox.innerHTML = `
        <strong>Di Luar Jangkauan (${selectedDistanceKm.toFixed(2)} km)</strong>
        <span>Layanan tidak tersedia di lokasi anda, silahkan konsultasi atau datang ke bengkel langsung.</span>
        <a href="${waConsult}" target="_blank" rel="noopener" class="btn btn-sm btn-secondary" style="margin-top:6px;width:fit-content;">Konsultasi WhatsApp ↗</a>
      `;
    }
    return within;
  }

  function initSelectorMap() {
    if (selectorMap) {
      setTimeout(() => selectorMap.invalidateSize(), 120);
      return;
    }
    selectorMap = L.map('selector-map').setView([selectedLat, selectedLng], 14);
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap'
    }).addTo(selectorMap);

    L.circle([ws.workshop_lat, ws.workshop_lng], {
      radius: Number(ws.max_radius_km || 5) * 1000,
      color: '#18261F',
      fillColor: '#18261F',
      fillOpacity: 0.08,
      weight: 1.5
    }).addTo(selectorMap);

    L.marker([ws.workshop_lat, ws.workshop_lng])
      .addTo(selectorMap)
      .bindPopup('<b>Bengkel The Mummy Tactical Motor</b><br>Jl. Arjuna, Desa Megati');

    selectorMarker = L.marker([selectedLat, selectedLng], { draggable: true })
      .addTo(selectorMap)
      .bindPopup('Lokasi Anda (Geser pin atau klik peta)')
      .openPopup();

    selectorMarker.on('dragend', () => {
      const pos = selectorMarker.getLatLng();
      selectedLat = pos.lat;
      selectedLng = pos.lng;
      updateRadiusUI();
      validateForm();
    });

    selectorMap.on('click', (e) => {
      selectedLat = e.latlng.lat;
      selectedLng = e.latlng.lng;
      selectorMarker.setLatLng([selectedLat, selectedLng]);
      updateRadiusUI();
      validateForm();
    });

    updateRadiusUI();
  }

  function validateForm() {
    const nameOk = custNameEl.value.trim().length >= 2;
    const waDigits = custWaEl.value.replace(/\D/g, '');
    const waOk = waDigits.length >= 9;

    const motorVal = motorSelectEl.value;
    const motorOk =
      motorVal && (motorVal !== '__manual__' || motorManualEl.value.trim().length >= 2);

    const svc = getSelectedService();
    let serviceOk = Boolean(svc);
    if (svc && svc.slug === 'servis') {
      serviceOk = servisNotesEl.value.trim().length >= 3;
    }
    if (svc && svc.slug === 'ganti-oli') {
      const opt = oilSelectEl.selectedOptions[0];
      const stock = opt ? Number(opt.dataset.stock || 0) : 0;
      if (!oilSelectEl.value) {
        oilStockAlert.classList.add('hidden');
        serviceOk = false;
      } else if (stock <= 0) {
        oilStockAlert.textContent = 'Stok oli habis. Silakan pilih jenis oli lain yang masih tersedia.';
        oilStockAlert.classList.remove('hidden');
        serviceOk = false;
      } else {
        oilStockAlert.classList.add('hidden');
        serviceOk = true;
      }
    } else {
      oilStockAlert.classList.add('hidden');
    }

    let modeOk = true;
    if (modeSelectEl.value === 'Layanan Panggilan') {
      if (!svc || !svc.is_call_service_available) {
        modeOk = false;
      } else if (!consentCheckbox.checked) {
        modeOk = false;
      } else {
        modeOk = updateRadiusUI();
      }
    }

    btnSubmit.disabled = !(nameOk && waOk && motorOk && serviceOk && modeOk);
  }

  motorSelectEl.addEventListener('change', () => {
    manualMotorWrap.classList.toggle('hidden', motorSelectEl.value !== '__manual__');
    validateForm();
  });

  serviceSelectEl.addEventListener('change', () => {
    const svc = getSelectedService();
    const isServis = svc?.slug === 'servis';
    const isOli = svc?.slug === 'ganti-oli';

    servisNotesWrap.classList.toggle('hidden', !isServis);
    oilSelectWrap.classList.toggle('hidden', !isOli);

    const callOpt = modeSelectEl.querySelector('option[value="Layanan Panggilan"]');
    if (svc && !svc.is_call_service_available) {
      callOpt.disabled = true;
      modeSelectEl.value = 'Datang ke Bengkel';
      modeLockHint.classList.remove('hidden');
    } else {
      callOpt.disabled = false;
      modeLockHint.classList.add('hidden');
    }
    modeSelectEl.dispatchEvent(new Event('change'));
    validateForm();
  });

  modeSelectEl.addEventListener('change', () => {
    const isCall = modeSelectEl.value === 'Layanan Panggilan';
    callServiceWrap.classList.toggle('hidden', !isCall);
    if (!isCall) {
      mapSelectorSection.classList.add('hidden');
    } else if (consentCheckbox.checked) {
      mapSelectorSection.classList.remove('hidden');
      initSelectorMap();
    }
    validateForm();
  });

  consentCheckbox.addEventListener('change', () => {
    if (consentCheckbox.checked && modeSelectEl.value === 'Layanan Panggilan') {
      mapSelectorSection.classList.remove('hidden');
      initSelectorMap();
    } else {
      mapSelectorSection.classList.add('hidden');
    }
    validateForm();
  });

  btnGps.addEventListener('click', () => {
    if (!navigator.geolocation) {
      showToast('Browser Anda tidak mendukung GPS.', 'error');
      return;
    }
    btnGps.disabled = true;
    btnGps.textContent = 'Mencari GPS...';
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        selectedLat = pos.coords.latitude;
        selectedLng = pos.coords.longitude;
        if (selectorMap && selectorMarker) {
          selectorMap.setView([selectedLat, selectedLng], 15);
          selectorMarker.setLatLng([selectedLat, selectedLng]);
        }
        updateRadiusUI();
        validateForm();
        btnGps.disabled = false;
        btnGps.textContent = '📍 Gunakan GPS Saya';
        showToast('Lokasi GPS berhasil diambil.', 'green');
      },
      () => {
        btnGps.disabled = false;
        btnGps.textContent = '📍 Gunakan GPS Saya';
        showToast('Izin GPS ditolak/gagal. Silakan klik titik lokasi di peta.', 'amber');
      },
      { enableHighAccuracy: true, timeout: 8000 }
    );
  });

  [custNameEl, custWaEl, motorManualEl, servisNotesEl, oilSelectEl].forEach((el) => {
    el.addEventListener('input', validateForm);
    el.addEventListener('change', validateForm);
  });

  formEl.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    btnSubmit.disabled = true;
    btnSubmit.textContent = 'Mengirim Pesanan...';

    const svc = getSelectedService();
    const isManualMotor = motorSelectEl.value === '__manual__';
    const motorName = isManualMotor ? motorManualEl.value.trim() : motorSelectEl.value;
    const isManualService = svc.slug === 'servis';
    const notes = isManualService ? servisNotesEl.value.trim() : null;
    const isCall = modeSelectEl.value === 'Layanan Panggilan';

    let selectedOilId = null;
    let selectedOilName = null;
    if (svc.slug === 'ganti-oli' && oilSelectEl.value) {
      selectedOilId = Number(oilSelectEl.value);
      const oilObj = oilsList.find((o) => o.id === selectedOilId);
      selectedOilName = oilObj ? oilObj.name : null;
    }

    const needsConfirm = isManualMotor || isManualService || isCall;
    const { count } = await sb.from('bookings').select('id', { count: 'exact', head: true });
    const queueNo = generateQueueNumber((count || 0) + 1);

    const initialStatus = needsConfirm ? 'menunggu_konfirmasi' : 'terkonfirmasi';
    const baseFee = Number(svc.default_price || 75000);

    const payload = {
      queue_number: queueNo,
      customer_name: custNameEl.value.trim(),
      customer_whatsapp: custWaEl.value.trim(),
      motor_type: motorName,
      is_manual_motor: isManualMotor,
      service_id: svc.id,
      service_name: svc.name,
      service_notes: notes,
      selected_oil_item_id: selectedOilId,
      selected_oil_name: selectedOilName,
      service_mode: modeSelectEl.value,
      requires_cashier_confirm: needsConfirm,
      cashier_confirmed_at: needsConfirm ? null : new Date().toISOString(),
      recommended_arrival_window: isCall ? null : generateArrivalWindow(),
      customer_lat: isCall ? selectedLat : null,
      customer_lng: isCall ? selectedLng : null,
      customer_address: isCall ? custAddressEl.value.trim() || 'Titik Peta Terpilih' : null,
      distance_km: isCall ? Number(selectedDistanceKm.toFixed(2)) : null,
      consent_privacy: isCall ? consentCheckbox.checked : true,
      status: initialStatus,
      dp_amount: isCall ? 20000 : 0,
      dp_paid: false,
      base_service_fee: baseFee,
      final_service_fee: baseFee,
      parts_total: 0,
      grand_total: baseFee,
      remaining_due: baseFee,
      priority_weight: isCall ? 5 : 1
    };

    const { data, error } = await sb.from('bookings').insert(payload).select().single();
    btnSubmit.textContent = 'Booking Sekarang';

    if (error) {
      showToast('Gagal menyimpan booking: ' + error.message, 'error');
      validateForm();
      return;
    }

    persistBookingId(data.id);
    activeBooking = data;
    bookingParts = [];
    lastRightSignature = JSON.stringify({ activeBooking, bookingParts });
    showToast('Pesanan berhasil dikirim ke sistem!', 'green');
    renderRightPanel();
    startRealtimeForBooking(data.id);
    validateForm();
  });

  function clearTimers() {
    if (waitTimerInterval) {
      clearInterval(waitTimerInterval);
      waitTimerInterval = null;
    }
    if (otwAnimInterval) {
      clearInterval(otwAnimInterval);
      otwAnimInterval = null;
    }
  }

  function renderRightPanel() {
    clearTimers();
    if (!activeBooking) {
      rightBody.innerHTML = `
        <div class="alert alert-info">
          Belum ada pesanan aktif di perangkat ini. Isi form di sebelah kiri untuk membuat antrean baru.
        </div>
      `;
      return;
    }

    const b = activeBooking;
    const st = statusLabel(b.status);
    const mapsWorkshopUrl = `https://www.google.com/maps/search/?api=1&query=${ws.workshop_lat},${ws.workshop_lng}`;

    // 1. Menunggu Konfirmasi Kasir
    if (b.status === 'menunggu_konfirmasi') {
      rightBody.innerHTML = `
        <div class="stack-md" style="padding:18px;border:1px solid var(--amber-border);background:#FFFBEB;border-radius:14px;">
          <div class="row-wrap">
            <div class="spinner"></div>
            <div>
              <div class="fw-bold">Menunggu konfirmasi, biasanya kurang dari 1 menit</div>
              <div class="text-xs text-muted">
                ${
                  b.service_mode === 'Layanan Panggilan'
                    ? 'Mekanik sedang dipanggil & diverifikasi kasir...'
                    : 'Pesanan manual Anda sedang dicek oleh kasir.'
                }
              </div>
            </div>
          </div>
          <div class="row-between">
            <span class="mono text-xs text-muted">Tiket: ${escapeHtml(b.queue_number)}</span>
            <span id="wait-elapsed" class="mono text-xs fw-bold">00:00</span>
          </div>
          <div id="retry-confirm-wrap" class="hidden stack-sm">
            <div class="alert alert-amber" style="padding:10px;">
              Konfirmasi lebih dari 1 menit. Anda dapat mengirim ulang ping notifikasi ke kasir.
            </div>
            <button type="button" id="btn-retry-confirm" class="btn btn-amber btn-sm">Coba Lagi (Kirim Ulang Notifikasi)</button>
          </div>
        </div>
      `;

      const startTime = new Date(b.updated_at || b.created_at).getTime();
      const updateTimer = () => {
        const elapsed = Math.max(0, Math.floor((Date.now() - startTime) / 1000));
        const mm = String(Math.floor(elapsed / 60)).padStart(2, '0');
        const ss = String(elapsed % 60).padStart(2, '0');
        const el = document.getElementById('wait-elapsed');
        if (el) el.textContent = `${mm}:${ss}`;
        const retryWrap = document.getElementById('retry-confirm-wrap');
        if (retryWrap && elapsed >= 60) {
          retryWrap.classList.remove('hidden');
        }
      };
      updateTimer();
      waitTimerInterval = setInterval(updateTimer, 1000);

      document.getElementById('btn-retry-confirm')?.addEventListener('click', async () => {
        await sb.from('bookings').update({ updated_at: new Date().toISOString() }).eq('id', b.id);
        showToast('Notifikasi ulang dikirim ke kasir!', 'amber');
        await fetchActiveBooking(true);
      });
      return;
    }

    // 2. Layanan Panggilan — Menunggu Pembayaran DP Rp 20.000
    if (b.service_mode === 'Layanan Panggilan' && b.status === 'menunggu_dp' && !b.dp_paid) {
      const dpUrl = getPayUrl(b.id, 'dp');
      rightBody.innerHTML = `
        <div class="stack-md" style="text-align:center;">
          <div class="alert alert-amber" style="text-align:left;">
            <strong>Mekanik Siap ke Lokasi Anda (${escapeHtml(b.mechanic_name || 'Mekanik TMT')})</strong>
            <span>Silahkan scan QR code di bawah untuk membayar uang muka sebesar <strong>Rp 20.000</strong>.</span>
          </div>

          <div class="qr-frame" style="margin:0 auto;">
            <div id="dp-qr-box"></div>
            <div class="mono text-xs text-muted">${escapeHtml(b.queue_number)}</div>
          </div>

          <a href="${dpUrl}" class="btn btn-primary btn-block">Buka Halaman /bayar (Simulasi Scan QR)</a>
          <button type="button" id="btn-check-dp" class="btn btn-secondary btn-sm">Cek Status Pembayaran</button>
        </div>
      `;
      renderQrInto(document.getElementById('dp-qr-box'), dpUrl, 190);
      document.getElementById('btn-check-dp')?.addEventListener('click', () => fetchActiveBooking(true));
      return;
    }

    // 3. Layanan Panggilan — DP Lunas & Mekanik Sedang OTW (30-second animated map)
    if (b.service_mode === 'Layanan Panggilan' && b.status === 'dikerjakan') {
      const startIso = b.dp_paid_at || b.mechanic_started_at || b.updated_at;
      const startMs = new Date(startIso).getTime();

      rightBody.innerHTML = `
        <div class="stack-md">
          <div class="row-between">
            <span class="badge badge-green">DP Rp 20.000 Lunas</span>
            <span id="otw-eta-badge" class="badge badge-dark mono">Mekanik OTW • 30s</span>
          </div>
          <div class="alert alert-green">
            <strong>Mekanik (${escapeHtml(b.mechanic_name || '-')}) sedang OTW ke lokasi Anda</strong>
            <span class="text-xs">Posisi mekanik bergerak real-time di peta (simulasi 30 detik, tersimpan walau halaman di-refresh).</span>
          </div>
          <div id="otw-map" class="map-box"></div>
          <div class="row-between text-xs text-muted">
            <span class="mono">${escapeHtml(b.queue_number)}</span>
            <span>Jarak: ${b.distance_km || 0} km</span>
          </div>
        </div>
      `;

      setTimeout(() => {
        if (otwMap) {
          otwMap.remove();
          otwMap = null;
        }
        const custLat = b.customer_lat || ws.workshop_lat + 0.01;
        const custLng = b.customer_lng || ws.workshop_lng + 0.01;
        otwMap = L.map('otw-map').setView([(ws.workshop_lat + custLat) / 2, (ws.workshop_lng + custLng) / 2], 14);
        L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
          attribution: '&copy; OpenStreetMap'
        }).addTo(otwMap);

        L.polyline([[ws.workshop_lat, ws.workshop_lng], [custLat, custLng]], {
          color: '#18261F',
          dashArray: '6, 6',
          weight: 2.5
        }).addTo(otwMap);

        L.marker([ws.workshop_lat, ws.workshop_lng]).addTo(otwMap).bindPopup('Bengkel TMT');
        L.marker([custLat, custLng]).addTo(otwMap).bindPopup('Lokasi Anda');

        const mechIcon = L.divIcon({
          html: '<div style="background:#B45309;color:#fff;padding:4px 8px;border-radius:999px;font-size:11px;font-weight:700;border:2px solid #fff;box-shadow:0 2px 6px rgba(0,0,0,0.3);white-space:nowrap;">🛵 Mekanik</div>',
          className: '',
          iconSize: [86, 26],
          iconAnchor: [43, 13]
        });

        otwMechanicMarker = L.marker([ws.workshop_lat, ws.workshop_lng], { icon: mechIcon }).addTo(otwMap);

        const updatePos = () => {
          const elapsedSec = (Date.now() - startMs) / 1000;
          const progress = Math.min(1, Math.max(0, elapsedSec / 30));
          const curLat = ws.workshop_lat + (custLat - ws.workshop_lat) * progress;
          const curLng = ws.workshop_lng + (custLng - ws.workshop_lng) * progress;
          otwMechanicMarker.setLatLng([curLat, curLng]);
          const rem = Math.max(0, Math.ceil(30 - elapsedSec));
          const badge = document.getElementById('otw-eta-badge');
          if (badge) {
            badge.textContent = progress >= 1 ? 'Mekanik Tiba di Lokasi' : `Mekanik OTW • ${rem}d`;
          }
          if (progress >= 1 && otwAnimInterval) {
            clearInterval(otwAnimInterval);
            otwAnimInterval = null;
          }
        };
        updatePos();
        otwAnimInterval = setInterval(updatePos, 400);
      }, 60);
      return;
    }

    // 4. Datang ke Bengkel Confirmed / Active / Selesai
    const partsHtml =
      bookingParts.length > 0
        ? `
      <div class="stack-sm" style="margin-top:8px;">
        <span class="text-xs fw-bold">Suku Cadang Tambahan:</span>
        ${bookingParts
          .map(
            (p) =>
              `<div class="row-between text-xs"><span>${escapeHtml(p.item_name)} x${p.qty}</span><span class="mono">${formatRupiah(p.subtotal)}</span></div>`
          )
          .join('')}
      </div>`
        : '';

    const finalQrHtml =
      b.status === 'selesai_mekanik' && !b.final_paid
        ? `
      <div class="alert alert-green stack-sm">
        <strong>Pekerjaan Mekanik Selesai!</strong>
        <span>Silakan lakukan pembayaran akhir di Kasir atau scan QRIS di bawah ini.</span>
        <div class="row-between text-sm fw-bold">
          <span>Estimasi Total Akhir</span>
          <span class="mono">${formatRupiah(b.remaining_due)}</span>
        </div>
        ${partsHtml}
        <div class="qr-frame" style="margin:8px auto;">
          <div id="cust-final-qr"></div>
          <span class="mono text-xs text-muted">QRIS Tagihan Akhir</span>
        </div>
        <a href="${getPayUrl(b.id, 'final')}" class="btn btn-green btn-sm" style="margin-top:6px;">Buka Halaman Bayar QRIS →</a>
      </div>
    `
        : '';

    rightBody.innerHTML = `
      <div class="stack-md">
        <div class="row-between">
          <span class="badge ${st.cls}">${escapeHtml(st.text)}</span>
          <span class="text-xs text-muted">${escapeHtml(b.service_mode)}</span>
        </div>

        <div style="padding:18px;border:1px solid var(--border);border-radius:14px;background:var(--surface-soft);text-align:center;">
          <div class="section-label">Nomor Antrean Anda</div>
          <div class="mono" style="font-size:1.38rem;font-weight:800;letter-spacing:-0.02em;word-break:break-all;">
            ${escapeHtml(b.queue_number)}
          </div>
          ${
            b.recommended_arrival_window
              ? `<div class="text-xs text-muted" style="margin-top:8px;">Estimasi jam rekomendasi datang:</div>
                 <div class="fw-bold text-sm" style="margin-top:2px;">${escapeHtml(b.recommended_arrival_window)}</div>`
              : ''
          }
        </div>

        <div class="stack-sm" style="font-size:0.84rem;">
          <div class="row-between"><span class="text-muted">Pelanggan</span><span class="fw-bold">${escapeHtml(b.customer_name)}</span></div>
          <div class="row-between"><span class="text-muted">Motor</span><span class="fw-bold">${escapeHtml(b.motor_type)}</span></div>
          <div class="row-between"><span class="text-muted">Jasa</span><span class="fw-bold">${escapeHtml(b.service_name)}${b.selected_oil_name ? ' (' + escapeHtml(b.selected_oil_name) + ')' : ''}</span></div>
          ${b.mechanic_name ? `<div class="row-between"><span class="text-muted">Mekanik</span><span class="fw-bold">${escapeHtml(b.mechanic_name)}</span></div>` : ''}
        </div>

        ${
          b.service_mode === 'Datang ke Bengkel' && b.status !== 'lunas_selesai'
            ? `<a href="${mapsWorkshopUrl}" target="_blank" rel="noopener" class="btn btn-secondary btn-block">📍 Buka Google Maps ke Bengkel</a>`
            : ''
        }

        ${finalQrHtml}

        ${
          b.final_paid || b.status === 'lunas_selesai'
            ? `
          <div class="alert alert-green">
            <strong>Transaksi Lunas &amp; Selesai</strong>
            <span>e-Nota telah tersimpan aman di sistem bengkel. Terima kasih telah menggunakan The Mummy Tactical Motor!</span>
          </div>
          <button type="button" id="btn-reset-booking" class="btn btn-primary btn-block">Buat Booking Baru</button>
        `
            : `<button type="button" id="btn-reset-booking" class="btn btn-sm btn-secondary" style="border-style:dashed;">Ganti / Buat Booking Lain</button>`
        }
      </div>
    `;

    if (b.status === 'selesai_mekanik' && !b.final_paid) {
      renderQrInto(document.getElementById('cust-final-qr'), getPayUrl(b.id, 'final'), 160);
    }

    document.getElementById('btn-reset-booking')?.addEventListener('click', () => {
      persistBookingId(null);
      activeBooking = null;
      bookingParts = [];
      lastRightSignature = '';
      renderRightPanel();
    });
  }

  async function fetchActiveBooking(forceRender = false) {
    if (!activeBookingId) return;
    const [{ data: b }, { data: parts }] = await Promise.all([
      sb.from('bookings').select('*').eq('id', activeBookingId).maybeSingle(),
      sb.from('booking_parts').select('*').eq('booking_id', activeBookingId)
    ]);

    const nextBooking = b || null;
    const nextParts = parts || [];
    const sig = JSON.stringify({ nextBooking, nextParts });
    if (!forceRender && sig === lastRightSignature) {
      return; // Avoid re-rendering DOM or recreating Leaflet/QR when unchanged
    }
    lastRightSignature = sig;

    if (!nextBooking) {
      persistBookingId(null);
      activeBooking = null;
      bookingParts = [];
    } else {
      activeBooking = nextBooking;
      bookingParts = nextParts;
    }
    renderRightPanel();
  }

  async function reloadCatalog() {
    const [{ data: newServices }, { data: newOils }] = await Promise.all([
      sb.from('services').select('*').eq('is_active', true).order('sort_order', { ascending: true }),
      sb.from('inventory_items').select('*').eq('category', 'oli').order('name', { ascending: true })
    ]);
    if (newServices) {
      servicesList = newServices;
      renderServicesTableRows();
      renderServiceDropdownOptions();
    }
    if (newOils) {
      oilsList = newOils;
      renderOilDropdownOptions();
    }
    validateForm();
  }

  function startRealtimeForBooking(id) {
    if (realtimeSub) {
      sb.removeChannel(realtimeSub);
    }
    realtimeSub = sb
      .channel(`booking-track-${id}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'bookings', filter: `id=eq.${id}` },
        () => fetchActiveBooking(false)
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'booking_parts', filter: `booking_id=eq.${id}` },
        () => fetchActiveBooking(false)
      )
      .subscribe();
  }

  // Subscribe to Owner catalog updates (services & oil inventory)
  sb.channel('booking-catalog-live')
    .on('postgres_changes', { event: '*', schema: 'public', table: 'services' }, reloadCatalog)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'inventory_items' }, reloadCatalog)
    .subscribe();

  if (activeBookingId) {
    await fetchActiveBooking(true);
    if (activeBooking) {
      startRealtimeForBooking(activeBooking.id);
    }
  }
})();
