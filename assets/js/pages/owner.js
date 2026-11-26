// /owner page — Tablet-first (iPad Mini 6 ~744px), clean on mobile & desktop
// Live Realtime updates across KPIs + all tabs + new "Daftar Jasa (/booking)" tab
(async function () {
  const {
    sb,
    escapeHtml,
    formatRupiah,
    formatWitaFull,
    getWitaDateISO,
    maskName,
    maskPhone,
    toWaLink,
    showToast,
    requireStaffLogin,
    clearStaffSession,
    statusLabel
  } = window.MTM;

  const root = document.getElementById('owner-root');
  document.getElementById('btn-switch-owner').addEventListener('click', () => {
    clearStaffSession();
    window.location.reload();
  });

  let activeTab = 'ringkasan'; // ringkasan | jasa | stok | pelanggan | karyawan | pengeluaran | enota
  let enotaSearch = '';
  let lastDataSignature = '';
  let state = {
    settings: null,
    services: [],
    inventory: [],
    employees: [],
    bookings: [],
    overrideLogs: [],
    expenses: [],
    sops: []
  };

  function isModalOpen() {
    const modal = document.getElementById('owner-modal');
    return modal && !modal.classList.contains('hidden');
  }

  async function loadAll(forceRender = false) {
    const [
      { data: settings },
      { data: services },
      { data: inventory },
      { data: employees },
      { data: bookings },
      { data: overrideLogs },
      { data: expenses },
      { data: sops }
    ] = await Promise.all([
      sb.from('workshop_settings').select('*').eq('id', 1).maybeSingle(),
      sb.from('services').select('*').order('sort_order', { ascending: true }).order('id', { ascending: true }),
      sb.from('inventory_items').select('*').order('item_code', { ascending: true }),
      sb.from('employees').select('*').order('id', { ascending: true }),
      sb.from('bookings').select('*').order('created_at', { ascending: false }),
      sb.from('price_override_logs').select('*').order('created_at', { ascending: false }),
      sb.from('expenses').select('*').order('expense_date', { ascending: false }).order('id', { ascending: false }),
      sb.from('sop_announcements').select('*').order('created_at', { ascending: false })
    ]);

    const nextState = {
      settings: settings || { daily_revenue_target: 1500000, sop_notes: '' },
      services: services || [],
      inventory: inventory || [],
      employees: employees || [],
      bookings: bookings || [],
      overrideLogs: overrideLogs || [],
      expenses: expenses || [],
      sops: sops || []
    };

    const sig = JSON.stringify(nextState);
    if (!forceRender && sig === lastDataSignature) {
      return;
    }
    lastDataSignature = sig;
    state = nextState;

    // If modal is open during a background realtime event, update KPI header & tab without closing modal!
    if (isModalOpen() && !forceRender) {
      renderKpiAndBanner();
      renderActiveTab();
      return;
    }

    render();
  }

  function computeKpis() {
    const todayWita = getWitaDateISO();
    const todayPaid = state.bookings.filter(
      (b) => (b.final_paid || b.status === 'lunas_selesai') && getWitaDateISO(b.final_paid_at || b.created_at) === todayWita
    );

    const omzetJasa = todayPaid.reduce((s, b) => s + Number(b.final_service_fee || 0), 0);
    const omzetParts = todayPaid.reduce((s, b) => s + Number(b.parts_total || 0), 0);
    const omzetTotal = omzetJasa + omzetParts;
    const targetOmzet = Number(state.settings?.daily_revenue_target || 1500000);
    const pctTarget = targetOmzet > 0 ? Math.min(100, Math.round((omzetTotal / targetOmzet) * 100)) : 100;

    const activeQueueCount = state.bookings.filter((b) => !b.is_archived && b.status !== 'dibatalkan').length;
    const todayBookings = state.bookings.filter((b) => getWitaDateISO(b.created_at) === todayWita && b.status !== 'dibatalkan');
    const bengkelCount = todayBookings.filter((b) => b.service_mode === 'Datang ke Bengkel').length;
    const panggilanCount = todayBookings.filter((b) => b.service_mode === 'Layanan Panggilan').length;

    const operationalStaff = state.employees.filter((e) => e.role !== 'owner');
    const presentStaffCount = operationalStaff.filter((e) => e.attendance_status === 'Hadir').length;

    const lowOrEmptyItems = state.inventory.filter((i) => i.stock <= i.min_stock);
    const pendingDpBookings = state.bookings.filter(
      (b) => b.service_mode === 'Layanan Panggilan' && !b.is_archived && (b.status === 'menunggu_dp' || (b.dp_paid && !b.final_paid))
    );

    return {
      todayWita,
      omzetJasa,
      omzetParts,
      omzetTotal,
      targetOmzet,
      pctTarget,
      activeQueueCount,
      bengkelCount,
      panggilanCount,
      operationalStaff,
      presentStaffCount,
      lowOrEmptyItems,
      pendingDpBookings
    };
  }

  function renderKpiAndBanner() {
    const kpiHost = document.getElementById('owner-kpi-host');
    const bannerHost = document.getElementById('owner-banner-host');
    if (!kpiHost || !bannerHost) return;

    const k = computeKpis();
    kpiHost.innerHTML = `
      <div class="card card-sm stack-sm">
        <div class="row-between">
          <span class="text-xs text-muted fw-bold">OMZET HARI INI</span>
          <button type="button" id="btn-edit-target" class="badge badge-neutral" style="cursor:pointer;border:none;">Target: ${formatRupiah(k.targetOmzet)} ✎</button>
        </div>
        <div class="mono" style="font-size:1.35rem;font-weight:800;">${formatRupiah(k.omzetTotal)}</div>
        <div style="height:6px;background:var(--surface-muted);border-radius:999px;overflow:hidden;">
          <div style="height:100%;width:${k.pctTarget}%;background:${k.omzetTotal >= k.targetOmzet ? 'var(--green)' : 'var(--amber)'};"></div>
        </div>
        <div class="row-between text-xs">
          <span>Jasa: <strong class="mono">${formatRupiah(k.omzetJasa)}</strong></span>
          <span>Part: <strong class="mono">${formatRupiah(k.omzetParts)}</strong></span>
        </div>
      </div>

      <div class="card card-sm stack-sm">
        <span class="text-xs text-muted fw-bold">ANTREAN &amp; DISTRIBUSI LAYANAN</span>
        <div class="mono" style="font-size:1.35rem;font-weight:800;">${k.activeQueueCount} Aktif</div>
        <div class="text-xs text-muted">Total layanan masuk hari ini:</div>
        <div class="row-between text-xs fw-bold">
          <span>Bengkel: ${k.bengkelCount}</span>
          <span>Panggilan: ${k.panggilanCount}</span>
        </div>
      </div>

      <div class="card card-sm stack-sm">
        <span class="text-xs text-muted fw-bold">KARYAWAN HADIR</span>
        <div class="mono" style="font-size:1.35rem;font-weight:800;">${k.presentStaffCount} / ${k.operationalStaff.length}</div>
        <div class="text-xs text-muted">Status SDM operasional hari ini</div>
        <div class="row-wrap">
          ${k.operationalStaff
            .map(
              (e) =>
                `<span class="badge ${e.attendance_status === 'Hadir' ? 'badge-green' : 'badge-amber'}" style="font-size:0.68rem;">${escapeHtml(e.name.split(' ')[0])}: ${escapeHtml(e.attendance_status)}</span>`
            )
            .join('')}
        </div>
      </div>

      <div class="card card-sm stack-sm">
        <span class="text-xs text-muted fw-bold">PERINGATAN STOK GUDANG</span>
        <div class="mono" style="font-size:1.35rem;font-weight:800;color:${k.lowOrEmptyItems.length > 0 ? 'var(--red)' : 'var(--green)'};">
          ${k.lowOrEmptyItems.length} Jenis Menipis/Habis
        </div>
        <div class="text-xs text-muted">
          ${
            k.lowOrEmptyItems.length > 0
              ? escapeHtml(k.lowOrEmptyItems.slice(0, 2).map((i) => `${i.name} (${i.stock})`).join(', '))
              : 'Semua stok suku cadang aman'
          }
        </div>
      </div>
    `;

    const anomalies = [];
    if (k.omzetTotal < k.targetOmzet) {
      anomalies.push(`Omzet hari ini (${formatRupiah(k.omzetTotal)}) masih di bawah patokan harian (${formatRupiah(k.targetOmzet)}).`);
    }
    if (k.pendingDpBookings.length > 0) {
      anomalies.push(`Terdapat ${k.pendingDpBookings.length} transaksi DP Rp 20.000 yang belum diselesaikan sampai pelunasan akhir.`);
    }

    bannerHost.innerHTML =
      anomalies.length > 0
        ? `
      <div class="alert alert-amber">
        <strong>⚠ Peringatan Anomali Operasional &amp; Omzet (Blok 2)</strong>
        ${anomalies.map((a) => `<span>• ${escapeHtml(a)}</span>`).join('')}
      </div>`
        : '';

    document.getElementById('btn-edit-target')?.addEventListener('click', () => {
      openModal(`
        <h3 class="card-title">Atur Patokan Omzet Harian</h3>
        <form id="target-form" class="form-stack">
          <div class="field">
            <label for="target-input">Patokan Minimum Omzet Harian (Rp)</label>
            <input id="target-input" class="input mono" type="number" min="0" step="50000" value="${k.targetOmzet}" required />
          </div>
          <div class="row-between">
            <button type="button" class="btn btn-secondary" onclick="document.getElementById('owner-modal').classList.add('hidden')">Batal</button>
            <button type="submit" class="btn btn-primary">Simpan Target</button>
          </div>
        </form>
      `);
      document.getElementById('target-form').addEventListener('submit', async (ev) => {
        ev.preventDefault();
        const val = Number(document.getElementById('target-input').value);
        await sb.from('workshop_settings').update({ daily_revenue_target: val }).eq('id', 1);
        closeModal();
        showToast('Patokan omzet harian diperbarui!', 'green');
        await loadAll(true);
      });
    });
  }

  function render() {
    root.innerHTML = `
      <div class="row-between">
        <span class="text-xs text-muted">Ringkasan Utama • Sinkronisasi Realtime</span>
        <span class="badge badge-green"><span class="live-dot"></span> Live Update Aktif</span>
      </div>

      <!-- Top KPI Cards (Blok 1) -->
      <section id="owner-kpi-host" class="kpi-grid"></section>

      <div id="owner-banner-host"></div>

      <!-- Tab Bar -->
      <nav class="tabs-bar">
        <button type="button" class="tab-btn ${activeTab === 'ringkasan' ? 'active' : ''}" data-tab="ringkasan">📊 Ringkasan, Audit &amp; SOP</button>
        <button type="button" class="tab-btn ${activeTab === 'jasa' ? 'active' : ''}" data-tab="jasa">🛠️ Daftar Jasa (/booking)</button>
        <button type="button" class="tab-btn ${activeTab === 'stok' ? 'active' : ''}" data-tab="stok">📦 Stok &amp; Prediksi</button>
        <button type="button" class="tab-btn ${activeTab === 'pelanggan' ? 'active' : ''}" data-tab="pelanggan">👥 Pelanggan (UU PDP)</button>
        <button type="button" class="tab-btn ${activeTab === 'karyawan' ? 'active' : ''}" data-tab="karyawan">🔧 Karyawan &amp; Gaji</button>
        <button type="button" class="tab-btn ${activeTab === 'pengeluaran' ? 'active' : ''}" data-tab="pengeluaran">💸 Pengeluaran</button>
        <button type="button" class="tab-btn ${activeTab === 'enota' ? 'active' : ''}" data-tab="enota">🧾 Arsip e-Nota</button>
      </nav>

      <div id="owner-tab-content" class="stack-md"></div>

      <!-- Modal Container -->
      <div id="owner-modal" class="modal-backdrop hidden">
        <div id="owner-modal-card" class="modal-card stack-md"></div>
      </div>
    `;

    renderKpiAndBanner();

    document.querySelectorAll('[data-tab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        activeTab = btn.dataset.tab;
        document.querySelectorAll('[data-tab]').forEach((b) => {
          b.classList.toggle('active', b.dataset.tab === activeTab);
        });
        renderActiveTab();
      });
    });

    renderActiveTab();
  }

  function openModal(html) {
    const backdrop = document.getElementById('owner-modal');
    const card = document.getElementById('owner-modal-card');
    card.innerHTML = html;
    backdrop.classList.remove('hidden');
  }

  function closeModal() {
    document.getElementById('owner-modal')?.classList.add('hidden');
  }

  function openServiceModal(svc = null) {
    openModal(`
      <div>
        <p class="section-label">Katalog Layanan /booking &amp; /kasir</p>
        <h3 class="card-title">${svc ? 'Edit Jasa: ' + escapeHtml(svc.name) : 'Tambah Jasa Baru'}</h3>
      </div>
      <form id="service-crud-form" class="form-stack">
        <div class="field">
          <label for="sf-name">Nama Jasa *</label>
          <input id="sf-name" class="input" type="text" value="${escapeHtml(svc?.name || '')}" placeholder="Contoh: Tune Up Injeksi" required />
        </div>
        <div class="row-between">
          <div class="field" style="flex:1;">
            <label for="sf-slug">Slug Sistem *</label>
            <input id="sf-slug" class="input mono" type="text" value="${escapeHtml(svc?.slug || '')}" placeholder="tune-up" ${svc ? 'readonly' : 'required'} />
          </div>
          <div class="field" style="width:100px;">
            <label for="sf-order">Urutan</label>
            <input id="sf-order" class="input mono" type="number" min="1" value="${svc?.sort_order || state.services.length + 1}" required />
          </div>
        </div>
        <div class="field">
          <label for="sf-label">Label Estimasi Harga (tampil di /booking) *</label>
          <input id="sf-label" class="input" type="text" value="${escapeHtml(svc?.price_label || '')}" placeholder="Contoh: 75k - 150k" required />
        </div>
        <div class="row-between">
          <div class="field" style="flex:1;">
            <label for="sf-min">Harga Min (Rp)</label>
            <input id="sf-min" class="input mono" type="number" min="0" step="5000" value="${svc?.price_min ?? 50000}" required />
          </div>
          <div class="field" style="flex:1;">
            <label for="sf-max">Harga Max (Rp)</label>
            <input id="sf-max" class="input mono" type="number" min="0" step="5000" value="${svc?.price_max ?? 200000}" required />
          </div>
        </div>
        <div class="field">
          <label for="sf-default">Harga Standar Kasir (Rp) *</label>
          <input id="sf-default" class="input mono" type="number" min="0" step="5000" value="${svc?.default_price ?? 75000}" required />
        </div>
        <div class="field">
          <label for="sf-dur">Waktu Pengerjaan (tampil di /booking) *</label>
          <input id="sf-dur" class="input" type="text" value="${escapeHtml(svc?.duration_label || '')}" placeholder="Contoh: 30 - 60 menit" required />
        </div>
        <label class="checkbox-row">
          <input id="sf-call" type="checkbox" ${svc ? (svc.is_call_service_available ? 'checked' : '') : 'checked'} />
          <span>Tersedia untuk Layanan Panggilan</span>
        </label>
        <label class="checkbox-row">
          <input id="sf-active" type="checkbox" ${svc ? (svc.is_active ? 'checked' : '') : 'checked'} />
          <span>Tampilkan Jasa di Halaman /booking &amp; /home</span>
        </label>
        <div class="row-between">
          <button type="button" class="btn btn-secondary" onclick="document.getElementById('owner-modal').classList.add('hidden')">Batal</button>
          <button type="submit" class="btn btn-primary">Simpan Jasa</button>
        </div>
      </form>
    `);

    document.getElementById('service-crud-form').addEventListener('submit', async (ev) => {
      ev.preventDefault();
      const payload = {
        name: document.getElementById('sf-name').value.trim(),
        slug: document.getElementById('sf-slug').value.trim().toLowerCase().replace(/\s+/g, '-'),
        sort_order: Number(document.getElementById('sf-order').value),
        price_label: document.getElementById('sf-label').value.trim(),
        price_min: Number(document.getElementById('sf-min').value),
        price_max: Number(document.getElementById('sf-max').value),
        default_price: Number(document.getElementById('sf-default').value),
        duration_label: document.getElementById('sf-dur').value.trim(),
        is_call_service_available: document.getElementById('sf-call').checked,
        is_active: document.getElementById('sf-active').checked
      };
      if (payload.price_max < payload.price_min) {
        showToast('Harga Max harus lebih besar atau sama dengan Harga Min!', 'error');
        return;
      }
      const { error } = svc
        ? await sb.from('services').update(payload).eq('id', svc.id)
        : await sb.from('services').insert(payload);
      if (error) return showToast(error.message, 'error');
      closeModal();
      showToast('Daftar jasa diperbarui & langsung sinkron ke /booking!', 'green');
      await loadAll(true);
    });
  }

  function renderActiveTab() {
    const box = document.getElementById('owner-tab-content');
    if (!box) return;
    const todayWita = getWitaDateISO();

    // 1. RINGKASAN, AUDIT & SOP
    if (activeTab === 'ringkasan') {
      const operationalStaff = state.employees.filter((e) => e.role !== 'owner');
      box.innerHTML = `
        <div class="owner-two-col">
          <section class="card stack-sm">
            <div>
              <p class="section-label">Blok 4 • Manajemen SDM</p>
              <h2 class="card-title">Monitoring Kinerja &amp; Absensi Karyawan</h2>
            </div>
            <div class="stack-sm">
              ${operationalStaff
                .map((e) => {
                  const doneToday = state.bookings.filter(
                    (b) => b.mechanic_id === e.id && b.final_paid && getWitaDateISO(b.final_paid_at || b.created_at) === todayWita
                  ).length;
                  const activeNow = state.bookings.filter(
                    (b) => b.mechanic_id === e.id && b.status === 'dikerjakan'
                  ).length;
                  return `
                  <div class="card-sm" style="border:1px solid var(--border);background:var(--surface-soft);display:flex;justify-content:space-between;align-items:center;gap:10px;">
                    <div>
                      <div class="fw-bold text-sm">${escapeHtml(e.name)} <span class="text-xs text-muted">(${escapeHtml(e.job_title)})</span></div>
                      <div class="text-xs text-muted">
                        ${
                          e.role === 'mekanik'
                            ? `Unit hari ini: <strong>${doneToday} selesai</strong> • <strong>${activeNow} dikerjakan</strong>`
                            : 'Menangani antrean, konfirmasi &amp; e-Nota kasir'
                        }
                      </div>
                    </div>
                    <button type="button" class="btn btn-sm ${e.attendance_status === 'Hadir' ? 'btn-green' : 'btn-amber'}" data-toggle-att="${e.id}" data-cur-att="${e.attendance_status}">
                      ${escapeHtml(e.attendance_status)}
                    </button>
                  </div>
                `;
                })
                .join('')}
            </div>
          </section>

          <section class="card stack-sm">
            <div class="row-between">
              <div>
                <p class="section-label">Blok 3 • Ringkasan Harga Jasa</p>
                <h2 class="card-title">Patokan Harga Standar Layanan</h2>
              </div>
              <button type="button" id="btn-goto-jasa-tab" class="btn btn-sm btn-secondary">Kelola Tabel Jasa →</button>
            </div>
            <div class="stack-sm">
              ${state.services
                .map(
                  (s) => `
                <div class="card-sm" style="border:1px solid var(--border);display:flex;justify-content:space-between;align-items:center;gap:10px;">
                  <div>
                    <div class="fw-bold text-sm">${escapeHtml(s.name)} ${!s.is_active ? '<span class="badge badge-neutral">Nonaktif</span>' : ''}</div>
                    <div class="text-xs text-muted">Label: ${escapeHtml(s.price_label)} • Standar Kasir: <span class="mono">${formatRupiah(s.default_price)}</span></div>
                  </div>
                  <button type="button" class="btn btn-sm btn-secondary" data-edit-svc="${s.id}">Ubah</button>
                </div>
              `
                )
                .join('')}
            </div>
          </section>
        </div>

        <!-- Blok 2: Log Override Harga Kasir -->
        <section class="card stack-sm">
          <div>
            <p class="section-label">Blok 2 • Integritas Data (Triad CIA)</p>
            <h2 class="card-title">Log Audit Perubahan Harga Kasir</h2>
            <p class="card-subtitle">Merekam setiap perubahan nominal jasa dari harga standar beserta alasan minimal 10 karakter.</p>
          </div>
          <div class="table-wrap">
            <table class="data-table">
              <thead>
                <tr>
                  <th>Waktu</th>
                  <th>No. Antrean</th>
                  <th>Harga Standar</th>
                  <th>Harga Baru</th>
                  <th>Selisih</th>
                  <th>Alasan Kasir</th>
                  <th>Oleh</th>
                </tr>
              </thead>
              <tbody>
                ${
                  state.overrideLogs.length === 0
                    ? `<tr><td colspan="7" class="text-muted">Belum ada override harga oleh kasir.</td></tr>`
                    : state.overrideLogs
                        .map(
                          (l) => `
                      <tr>
                        <td class="text-xs">${escapeHtml(formatWitaFull(l.created_at))}</td>
                        <td class="mono text-xs fw-bold">${escapeHtml(l.queue_number)}</td>
                        <td class="mono">${formatRupiah(l.original_fee)}</td>
                        <td class="mono fw-bold">${formatRupiah(l.new_fee)}</td>
                        <td class="mono" style="color:${Number(l.diff_amount) >= 0 ? 'var(--green)' : 'var(--red)'};">
                          ${Number(l.diff_amount) >= 0 ? '+' : ''}${formatRupiah(l.diff_amount)}
                        </td>
                        <td>${escapeHtml(l.reason)}</td>
                        <td class="text-xs">${escapeHtml(l.changed_by)}</td>
                      </tr>
                    `
                        )
                        .join('')
                }
              </tbody>
            </table>
          </div>
        </section>

        <!-- Blok 5: Papan SOP & Kanal Kolaborasi Internal -->
        <section class="card stack-md">
          <div class="row-between">
            <div>
              <p class="section-label">Blok 5 • Kanal Kolaborasi Internal</p>
              <h2 class="card-title">Papan SOP &amp; Instruksi Owner</h2>
              <p class="card-subtitle">Otomatis tersinkronisasi ke halaman /kasir dan /mekanik.</p>
            </div>
            <button type="button" id="btn-add-sop" class="btn btn-primary btn-sm">+ Tambah Pengumuman SOP</button>
          </div>

          <div class="stack-sm">
            ${state.sops
              .map(
                (a) => `
              <div class="card-sm" style="border:1px solid var(--border);background:var(--surface-soft);display:flex;justify-content:space-between;align-items:flex-start;gap:10px;">
                <div>
                  <span class="badge ${a.category === 'Peringatan' ? 'badge-red' : a.category === 'SOP' ? 'badge-dark' : 'badge-blue'}">${escapeHtml(a.category)}</span>
                  <div class="fw-bold text-sm" style="margin-top:4px;">${escapeHtml(a.title)}</div>
                  <div class="text-xs text-muted" style="margin-top:2px;">${escapeHtml(a.content)}</div>
                </div>
                <button type="button" class="btn btn-sm btn-danger" data-del-sop="${a.id}">Hapus</button>
              </div>
            `
              )
              .join('')}
          </div>

          <form id="sop-notes-form" class="form-stack">
            <div class="field">
              <label for="sop-notes-textarea">Catatan SOP Umum</label>
              <textarea id="sop-notes-textarea" class="textarea">${escapeHtml(state.settings?.sop_notes || '')}</textarea>
            </div>
            <button type="submit" class="btn btn-secondary btn-sm" style="width:fit-content;">Simpan Catatan SOP Umum</button>
          </form>
        </section>
      `;

      document.getElementById('btn-goto-jasa-tab')?.addEventListener('click', () => {
        activeTab = 'jasa';
        render();
      });

      document.querySelectorAll('[data-toggle-att]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          const id = Number(btn.dataset.toggleAtt);
          const next = btn.dataset.curAtt === 'Hadir' ? 'Izin' : 'Hadir';
          await sb.from('employees').update({ attendance_status: next }).eq('id', id);
          showToast(`Status kehadiran diubah menjadi ${next}`, 'green');
          await loadAll(true);
        });
      });

      document.querySelectorAll('[data-edit-svc]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const svc = state.services.find((s) => s.id === Number(btn.dataset.editSvc));
          if (svc) openServiceModal(svc);
        });
      });

      document.getElementById('btn-add-sop').addEventListener('click', () => {
        openModal(`
          <h3 class="card-title">Tambah Instruksi SOP Baru</h3>
          <form id="add-sop-form" class="form-stack">
            <div class="field">
              <label>Kategori</label>
              <select id="sop-cat" class="select">
                <option value="SOP">SOP</option>
                <option value="Peringatan">Peringatan</option>
                <option value="Info">Info</option>
              </select>
            </div>
            <div class="field">
              <label>Judul Instruksi</label>
              <input id="sop-title" class="input" type="text" required />
            </div>
            <div class="field">
              <label>Isi Instruksi</label>
              <textarea id="sop-content" class="textarea" required></textarea>
            </div>
            <div class="row-between">
              <button type="button" class="btn btn-secondary" onclick="document.getElementById('owner-modal').classList.add('hidden')">Batal</button>
              <button type="submit" class="btn btn-primary">Publikasikan</button>
            </div>
          </form>
        `);
        document.getElementById('add-sop-form').addEventListener('submit', async (ev) => {
          ev.preventDefault();
          await sb.from('sop_announcements').insert({
            category: document.getElementById('sop-cat').value,
            title: document.getElementById('sop-title').value.trim(),
            content: document.getElementById('sop-content').value.trim(),
            author_name: 'Owner'
          });
          closeModal();
          showToast('SOP baru dipublikasikan ke Kasir & Mekanik!', 'green');
          await loadAll(true);
        });
      });

      document.querySelectorAll('[data-del-sop]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          await sb.from('sop_announcements').delete().eq('id', Number(btn.dataset.delSop));
          showToast('Pengumuman SOP dihapus.');
          await loadAll(true);
        });
      });

      document.getElementById('sop-notes-form').addEventListener('submit', async (ev) => {
        ev.preventDefault();
        await sb
          .from('workshop_settings')
          .update({ sop_notes: document.getElementById('sop-notes-textarea').value })
          .eq('id', 1);
        showToast('Catatan SOP umum tersimpan!', 'green');
        await loadAll(true);
      });
      return;
    }

    // 2. TAB DAFTAR JASA (/booking) — CRUD oleh Owner
    if (activeTab === 'jasa') {
      box.innerHTML = `
        <section class="card stack-md">
          <div class="row-between">
            <div>
              <p class="section-label">Katalog /booking &amp; /home • Kontrol Owner</p>
              <h2 class="card-title">Kelola Tabel Daftar Jasa</h2>
              <p class="card-subtitle">Semua perubahan pada tabel ini langsung memperbarui tabel &amp; pilihan jasa di halaman /booking dan /home.</p>
            </div>
            <button type="button" id="btn-add-service" class="btn btn-primary btn-sm">+ Tambah Jasa</button>
          </div>

          <div class="table-wrap">
            <table class="data-table">
              <thead>
                <tr>
                  <th>Urut</th>
                  <th>Nama Jasa</th>
                  <th>Estimasi Harga</th>
                  <th>Harga Standar Kasir</th>
                  <th>Waktu Pengerjaan</th>
                  <th>Layanan Panggilan</th>
                  <th>Status</th>
                  <th>Aksi</th>
                </tr>
              </thead>
              <tbody>
                ${state.services
                  .map(
                    (s) => `
                  <tr>
                    <td class="mono">${s.sort_order}</td>
                    <td class="fw-bold">${escapeHtml(s.name)}<div class="mono text-xs text-muted">${escapeHtml(s.slug)}</div></td>
                    <td class="mono">${escapeHtml(s.price_label)}</td>
                    <td class="mono fw-bold">${formatRupiah(s.default_price)}</td>
                    <td>${escapeHtml(s.duration_label)}</td>
                    <td>
                      <span class="badge ${s.is_call_service_available ? 'badge-green' : 'badge-red'}">
                        ${s.is_call_service_available ? 'Tersedia' : 'Tidak Tersedia'}
                      </span>
                    </td>
                    <td>
                      <span class="badge ${s.is_active ? 'badge-green' : 'badge-neutral'}">
                        ${s.is_active ? 'Aktif' : 'Nonaktif'}
                      </span>
                    </td>
                    <td>
                      <div class="row-wrap">
                        <button type="button" class="btn btn-sm btn-secondary" data-edit-svc="${s.id}">Edit</button>
                        <button type="button" class="btn btn-sm btn-danger" data-del-svc="${s.id}" data-svc-name="${escapeHtml(s.name)}">Hapus</button>
                      </div>
                    </td>
                  </tr>
                `
                  )
                  .join('')}
              </tbody>
            </table>
          </div>
        </section>
      `;

      document.getElementById('btn-add-service').addEventListener('click', () => openServiceModal(null));
      document.querySelectorAll('[data-edit-svc]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const svc = state.services.find((s) => s.id === Number(btn.dataset.editSvc));
          if (svc) openServiceModal(svc);
        });
      });
      document.querySelectorAll('[data-del-svc]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          const id = Number(btn.dataset.delSvc);
          const name = btn.dataset.svcName;
          const { error } = await sb.from('services').delete().eq('id', id);
          if (error) return showToast(error.message, 'error');
          showToast(`Jasa "${name}" dihapus dari katalog.`, 'amber');
          await loadAll(true);
        });
      });
      return;
    }

    // 3. TAB STOK & PREDIKSI
    if (activeTab === 'stok') {
      box.innerHTML = `
        <section class="card stack-md">
          <div class="row-between">
            <div>
              <p class="section-label">Blok 3 • SCM &amp; Analitik Prediktif</p>
              <h2 class="card-title">Kontrol Stok Gudang &amp; Prediksi Restock</h2>
              <p class="card-subtitle">Harga Beli (Modal) dipisah dari Harga Jual. Restock otomatis tercatat ke Pengeluaran.</p>
            </div>
            <button type="button" id="btn-new-item" class="btn btn-primary btn-sm">+ Tambah Barang Baru</button>
          </div>

          <div class="table-wrap">
            <table class="data-table">
              <thead>
                <tr>
                  <th>Kode</th>
                  <th>Nama Barang</th>
                  <th>Stok</th>
                  <th>Harga Beli (Modal)</th>
                  <th>Harga Jual</th>
                  <th>Status</th>
                  <th>Prediksi Habis &amp; Rekomendasi</th>
                  <th>Aksi</th>
                </tr>
              </thead>
              <tbody>
                ${state.inventory
                  .map((i) => {
                    const statusBadge =
                      i.stock <= 0
                        ? '<span class="badge badge-red">Habis</span>'
                        : i.stock <= i.min_stock
                          ? '<span class="badge badge-amber">Menipis</span>'
                          : '<span class="badge badge-green">Aman</span>';
                    const dailyUse = Number(i.weekly_usage_avg || 0) / 7;
                    const daysLeft = dailyUse > 0 ? Math.floor(i.stock / dailyUse) : 99;
                    const suggestRestock = Math.max(5, Math.ceil(Number(i.weekly_usage_avg || 5) * 1.5 - i.stock));
                    const predText =
                      i.stock <= 0
                        ? `Stok kosong! Disarankan restock ${suggestRestock} ${i.unit}`
                        : daysLeft <= 7
                          ? `Prediksi habis ±${daysLeft} hari, restock ${suggestRestock} ${i.unit}`
                          : `Cukup untuk ±${daysLeft} hari`;

                    return `
                    <tr>
                      <td class="mono text-xs">${escapeHtml(i.item_code)}</td>
                      <td class="fw-bold">${escapeHtml(i.name)}</td>
                      <td class="mono fw-bold">${i.stock} ${escapeHtml(i.unit)}</td>
                      <td class="mono">${formatRupiah(i.buy_price)}</td>
                      <td class="mono">${formatRupiah(i.sell_price)}</td>
                      <td>${statusBadge}</td>
                      <td class="text-xs text-muted">${escapeHtml(predText)}</td>
                      <td>
                        <button type="button" class="btn btn-sm btn-amber" data-restock-id="${i.id}">+ Tambah Stok</button>
                      </td>
                    </tr>
                  `;
                  })
                  .join('')}
              </tbody>
            </table>
          </div>
        </section>
      `;

      document.querySelectorAll('[data-restock-id]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const item = state.inventory.find((x) => x.id === Number(btn.dataset.restockId));
          if (!item) return;
          openModal(`
            <div>
              <p class="section-label">Otomasi Stok &amp; Pengeluaran</p>
              <h3 class="card-title">Tambah Stok: ${escapeHtml(item.name)}</h3>
            </div>
            <form id="restock-form" class="form-stack">
              <div class="field">
                <label for="restock-qty">Jumlah Stok yang Ditambah (${escapeHtml(item.unit)})</label>
                <input id="restock-qty" class="input mono" type="number" min="1" value="10" required />
              </div>
              <div class="field">
                <label for="restock-buy">Harga Beli Satuan / Modal (Rp)</label>
                <input id="restock-buy" class="input mono" type="number" min="0" step="500" value="${item.buy_price}" required />
                <span class="field-hint">Otomatis terisi Harga Beli (Modal) terakhir, dapat diubah jika harga supplier berubah.</span>
              </div>
              <div class="field">
                <label for="restock-total">Total Harga (Otomatis Masuk Pengeluaran)</label>
                <input id="restock-total" class="input mono fw-bold" type="text" readonly value="${formatRupiah(10 * item.buy_price)}" />
              </div>
              <div class="row-between">
                <button type="button" class="btn btn-secondary" onclick="document.getElementById('owner-modal').classList.add('hidden')">Batal</button>
                <button type="submit" class="btn btn-green">Bayar &amp; Tambah Stok</button>
              </div>
            </form>
          `);

          const qtyEl = document.getElementById('restock-qty');
          const buyEl = document.getElementById('restock-buy');
          const totEl = document.getElementById('restock-total');
          const syncTot = () => {
            totEl.value = formatRupiah(Number(qtyEl.value || 0) * Number(buyEl.value || 0));
          };
          qtyEl.addEventListener('input', syncTot);
          buyEl.addEventListener('input', syncTot);

          document.getElementById('restock-form').addEventListener('submit', async (ev) => {
            ev.preventDefault();
            const { error } = await sb.rpc('owner_restock_item', {
              p_item_id: item.id,
              p_qty: Number(qtyEl.value),
              p_buy_price: Number(buyEl.value)
            });
            if (error) return showToast(error.message, 'error');
            closeModal();
            showToast('Stok bertambah & otomatis tercatat ke tabel Pengeluaran!', 'green');
            await loadAll(true);
          });
        });
      });

      document.getElementById('btn-new-item').addEventListener('click', () => {
        openModal(`
          <h3 class="card-title">Tambah Barang Stok Baru</h3>
          <form id="new-item-form" class="form-stack">
            <div class="field"><label>Kode Barang</label><input id="ni-code" class="input mono" placeholder="PRT-001" required /></div>
            <div class="field"><label>Nama Barang</label><input id="ni-name" class="input" required /></div>
            <div class="field">
              <label>Kategori</label>
              <select id="ni-cat" class="select">
                <option value="oli">oli</option>
                <option value="busi">busi</option>
                <option value="kampas">kampas</option>
                <option value="cat">cat</option>
                <option value="aki">aki</option>
                <option value="lainnya">lainnya</option>
              </select>
            </div>
            <div class="row-between">
              <div class="field" style="flex:1;"><label>Stok Awal</label><input id="ni-stock" class="input mono" type="number" min="0" value="5" required /></div>
              <div class="field" style="flex:1;"><label>Satuan</label><input id="ni-unit" class="input" value="pcs" required /></div>
            </div>
            <div class="row-between">
              <div class="field" style="flex:1;"><label>Harga Beli (Modal)</label><input id="ni-buy" class="input mono" type="number" min="0" required /></div>
              <div class="field" style="flex:1;"><label>Harga Jual</label><input id="ni-sell" class="input mono" type="number" min="0" required /></div>
            </div>
            <div class="row-between">
              <button type="button" class="btn btn-secondary" onclick="document.getElementById('owner-modal').classList.add('hidden')">Batal</button>
              <button type="submit" class="btn btn-primary">Simpan Barang</button>
            </div>
          </form>
        `);
        document.getElementById('new-item-form').addEventListener('submit', async (ev) => {
          ev.preventDefault();
          const { error } = await sb.from('inventory_items').insert({
            item_code: document.getElementById('ni-code').value.trim().toUpperCase(),
            name: document.getElementById('ni-name').value.trim(),
            category: document.getElementById('ni-cat').value,
            stock: Number(document.getElementById('ni-stock').value),
            unit: document.getElementById('ni-unit').value.trim(),
            buy_price: Number(document.getElementById('ni-buy').value),
            sell_price: Number(document.getElementById('ni-sell').value)
          });
          if (error) return showToast(error.message, 'error');
          closeModal();
          showToast('Barang baru ditambahkan ke gudang!', 'green');
          await loadAll(true);
        });
      });
      return;
    }

    // 4. TAB PELANGGAN (UU PDP Anonymized)
    if (activeTab === 'pelanggan') {
      box.innerHTML = `
        <section class="card stack-md">
          <div>
            <p class="section-label">Tab Pelanggan • Privasi &amp; Anonimisasi UU PDP</p>
            <h2 class="card-title">Daftar Pelanggan &amp; Antrean</h2>
            <p class="card-subtitle">Nama dan nomor telepon ditampilkan dalam format disamarkan untuk kepatuhan etika &amp; privasi.</p>
          </div>
          <div class="table-wrap">
            <table class="data-table">
              <thead>
                <tr>
                  <th>No. Antrean</th>
                  <th>Nama (Anonim)</th>
                  <th>No. WA (Disamarkan)</th>
                  <th>Jenis Jasa &amp; Keterangan</th>
                  <th>Motor</th>
                  <th>Layanan</th>
                  <th>Status</th>
                  <th>Aksi</th>
                </tr>
              </thead>
              <tbody>
                ${state.bookings
                  .map((b, idx) => {
                    const st = statusLabel(b.status);
                    const anonName = b.customer_name.startsWith('Pelanggan #')
                      ? b.customer_name
                      : `Pelanggan #${String(idx + 1).padStart(2, '0')} (${maskName(b.customer_name)})`;
                    const maskedWa = maskPhone(b.customer_whatsapp);
                    const waUrl = toWaLink(b.customer_whatsapp, `Halo ${b.customer_name}, dari The Mummy Tactical Motor terkait antrean ${b.queue_number}.`);
                    return `
                    <tr>
                      <td class="mono text-xs fw-bold">${escapeHtml(b.queue_number)}</td>
                      <td class="fw-bold">${escapeHtml(anonName)}</td>
                      <td class="mono text-xs">${escapeHtml(maskedWa)}</td>
                      <td>
                        <div>${escapeHtml(b.service_name)}</div>
                        ${b.service_notes ? `<div class="text-xs text-muted">${escapeHtml(b.service_notes)}</div>` : ''}
                        ${b.selected_oil_name ? `<div class="text-xs text-muted">${escapeHtml(b.selected_oil_name)}</div>` : ''}
                      </td>
                      <td>${escapeHtml(b.motor_type)}</td>
                      <td class="text-xs">${escapeHtml(b.service_mode)}</td>
                      <td><span class="badge ${st.cls}">${escapeHtml(st.text)}</span></td>
                      <td>
                        <a href="${waUrl}" target="_blank" rel="noopener" class="btn btn-sm btn-secondary">📞 Hubungi WA</a>
                      </td>
                    </tr>
                  `;
                  })
                  .join('')}
              </tbody>
            </table>
          </div>
        </section>
      `;
      return;
    }

    // 5. TAB KARYAWAN
    if (activeTab === 'karyawan') {
      box.innerHTML = `
        <section class="card stack-md">
          <div class="row-between">
            <div>
              <p class="section-label">Tab Karyawan • CRUD &amp; Penggajian</p>
              <h2 class="card-title">Data Karyawan Bengkel</h2>
              <p class="card-subtitle">Klik "Bayar Gaji" untuk langsung mencatat pengeluaran gaji bulanan ke tabel Pengeluaran.</p>
            </div>
            <button type="button" id="btn-add-emp" class="btn btn-primary btn-sm">+ Tambah Karyawan</button>
          </div>
          <div class="table-wrap">
            <table class="data-table">
              <thead>
                <tr>
                  <th>ID</th>
                  <th>Nama</th>
                  <th>Jabatan</th>
                  <th>No. Telp</th>
                  <th>Gaji Pokok</th>
                  <th>Kehadiran</th>
                  <th>Aksi</th>
                </tr>
              </thead>
              <tbody>
                ${state.employees
                  .map(
                    (e) => `
                  <tr>
                    <td class="mono text-xs">${escapeHtml(e.employee_code)}</td>
                    <td class="fw-bold">${escapeHtml(e.name)}</td>
                    <td>${escapeHtml(e.job_title)}</td>
                    <td class="mono text-xs">${escapeHtml(e.phone)}</td>
                    <td class="mono">${formatRupiah(e.base_salary)}</td>
                    <td>
                      <button type="button" class="btn btn-sm ${e.attendance_status === 'Hadir' ? 'btn-green' : 'btn-amber'}" data-emp-att="${e.id}" data-cur="${e.attendance_status}">
                        ${escapeHtml(e.attendance_status)}
                      </button>
                    </td>
                    <td>
                      <div class="row-wrap">
                        <button type="button" class="btn btn-sm btn-secondary" data-edit-emp="${e.id}">Edit</button>
                        <a href="tel:${escapeHtml(e.phone.replace(/[^0-9+]/g, ''))}" class="btn btn-sm btn-secondary">Telepon</a>
                        ${
                          e.base_salary > 0
                            ? `<button type="button" class="btn btn-sm btn-amber" data-pay-salary="${e.id}">Bayar Gaji</button>`
                            : ''
                        }
                      </div>
                    </td>
                  </tr>
                `
                  )
                  .join('')}
              </tbody>
            </table>
          </div>
        </section>
      `;

      document.querySelectorAll('[data-emp-att]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          const next = btn.dataset.cur === 'Hadir' ? 'Izin' : 'Hadir';
          await sb.from('employees').update({ attendance_status: next }).eq('id', Number(btn.dataset.empAtt));
          showToast(`Kehadiran diperbarui ke ${next}`, 'green');
          await loadAll(true);
        });
      });

      document.querySelectorAll('[data-pay-salary]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          const emp = state.employees.find((x) => x.id === Number(btn.dataset.paySalary));
          if (!emp) return;
          const { error } = await sb.rpc('owner_pay_salary', { p_employee_id: emp.id });
          if (error) return showToast(error.message, 'error');
          showToast(`Gaji ${emp.name} (${formatRupiah(emp.base_salary)}) otomatis masuk ke tabel Pengeluaran!`, 'green');
          await loadAll(true);
        });
      });

      function openEmpModal(emp = null) {
        openModal(`
          <h3 class="card-title">${emp ? 'Edit Karyawan' : 'Tambah Karyawan Baru'}</h3>
          <form id="emp-form" class="form-stack">
            <div class="field"><label>ID Karyawan</label><input id="ef-code" class="input mono" value="${escapeHtml(emp?.employee_code || '')}" placeholder="KRY-04" required /></div>
            <div class="field"><label>Nama Karyawan</label><input id="ef-name" class="input" value="${escapeHtml(emp?.name || '')}" required /></div>
            <div class="field">
              <label>Role Sistem</label>
              <select id="ef-role" class="select">
                <option value="mekanik" ${emp?.role === 'mekanik' ? 'selected' : ''}>mekanik</option>
                <option value="kasir" ${emp?.role === 'kasir' ? 'selected' : ''}>kasir</option>
                <option value="owner" ${emp?.role === 'owner' ? 'selected' : ''}>owner</option>
              </select>
            </div>
            <div class="field"><label>Jabatan</label><input id="ef-job" class="input" value="${escapeHtml(emp?.job_title || '')}" required /></div>
            <div class="field"><label>No. Telp</label><input id="ef-phone" class="input mono" value="${escapeHtml(emp?.phone || '')}" required /></div>
            <div class="field"><label>Gaji Pokok (Rp)</label><input id="ef-salary" class="input mono" type="number" min="0" value="${emp?.base_salary || 2400000}" required /></div>
            <div class="field"><label>PIN Login</label><input id="ef-pin" class="input mono" value="${escapeHtml(emp?.pin_code || '1234')}" required /></div>
            <div class="row-between">
              <button type="button" class="btn btn-secondary" onclick="document.getElementById('owner-modal').classList.add('hidden')">Batal</button>
              <button type="submit" class="btn btn-primary">Simpan</button>
            </div>
          </form>
        `);
        document.getElementById('emp-form').addEventListener('submit', async (ev) => {
          ev.preventDefault();
          const payload = {
            employee_code: document.getElementById('ef-code').value.trim().toUpperCase(),
            name: document.getElementById('ef-name').value.trim(),
            role: document.getElementById('ef-role').value,
            job_title: document.getElementById('ef-job').value.trim(),
            phone: document.getElementById('ef-phone').value.trim(),
            base_salary: Number(document.getElementById('ef-salary').value),
            pin_code: document.getElementById('ef-pin').value.trim()
          };
          const { error } = emp
            ? await sb.from('employees').update(payload).eq('id', emp.id)
            : await sb.from('employees').insert(payload);
          if (error) return showToast(error.message, 'error');
          closeModal();
          showToast('Data karyawan berhasil disimpan!', 'green');
          await loadAll(true);
        });
      }

      document.getElementById('btn-add-emp').addEventListener('click', () => openEmpModal(null));
      document.querySelectorAll('[data-edit-emp]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const emp = state.employees.find((x) => x.id === Number(btn.dataset.editEmp));
          if (emp) openEmpModal(emp);
        });
      });
      return;
    }

    // 6. TAB PENGELUARAN
    if (activeTab === 'pengeluaran') {
      const todayExp = state.expenses
        .filter((e) => e.expense_date === todayWita)
        .reduce((s, e) => s + Number(e.total_amount || 0), 0);

      box.innerHTML = `
        <section class="card stack-md">
          <div class="row-between">
            <div>
              <p class="section-label">Tab Pengeluaran • Hak Akses Eksklusif Owner (Triad CIA)</p>
              <h2 class="card-title">Catatan Pengeluaran Bengkel</h2>
              <p class="card-subtitle">Pengeluaran hari ini: <strong class="mono">${formatRupiah(todayExp)}</strong>. Edit &amp; Hapus dikunci khusus Owner.</p>
            </div>
            <button type="button" id="btn-add-exp" class="btn btn-primary btn-sm">+ Tambah Pengeluaran</button>
          </div>

          <div class="table-wrap">
            <table class="data-table">
              <thead>
                <tr>
                  <th>ID Pengeluaran</th>
                  <th>Tanggal</th>
                  <th>Jenis</th>
                  <th>Nama Pengeluaran</th>
                  <th>Jumlah</th>
                  <th>Total (Rp)</th>
                  <th>Aksi (Owner)</th>
                </tr>
              </thead>
              <tbody>
                ${state.expenses
                  .map(
                    (ex) => `
                  <tr>
                    <td class="mono text-xs">${escapeHtml(ex.expense_code)}</td>
                    <td class="mono text-xs">${escapeHtml(ex.expense_date)}</td>
                    <td><span class="badge badge-neutral">${escapeHtml(ex.expense_type)}</span></td>
                    <td class="fw-bold">${escapeHtml(ex.expense_name)}</td>
                    <td class="mono">${ex.quantity}</td>
                    <td class="mono fw-bold">${formatRupiah(ex.total_amount)}</td>
                    <td>
                      <button type="button" class="btn btn-sm btn-secondary" data-edit-exp="${ex.id}">Edit / Hapus</button>
                    </td>
                  </tr>
                `
                  )
                  .join('')}
              </tbody>
            </table>
          </div>
        </section>
      `;

      document.getElementById('btn-add-exp').addEventListener('click', () => {
        openModal(`
          <h3 class="card-title">Catat Pengeluaran Operasional</h3>
          <form id="new-exp-form" class="form-stack">
            <div class="field"><label>Tanggal</label><input id="nx-date" class="input mono" type="date" value="${todayWita}" required /></div>
            <div class="field">
              <label>Jenis Pengeluaran</label>
              <select id="nx-type" class="select">
                <option value="Operasional Lain">Operasional Lain</option>
                <option value="Tambah Stok">Tambah Stok</option>
                <option value="Gaji Karyawan">Gaji Karyawan</option>
              </select>
            </div>
            <div class="field"><label>Nama Pengeluaran</label><input id="nx-name" class="input" required /></div>
            <div class="row-between">
              <div class="field" style="flex:1;"><label>Jumlah</label><input id="nx-qty" class="input mono" type="number" min="1" value="1" required /></div>
              <div class="field" style="flex:1;"><label>Biaya Satuan (Rp)</label><input id="nx-cost" class="input mono" type="number" min="0" required /></div>
            </div>
            <div class="row-between">
              <button type="button" class="btn btn-secondary" onclick="document.getElementById('owner-modal').classList.add('hidden')">Batal</button>
              <button type="submit" class="btn btn-primary">Simpan</button>
            </div>
          </form>
        `);
        document.getElementById('new-exp-form').addEventListener('submit', async (ev) => {
          ev.preventDefault();
          const qty = Number(document.getElementById('nx-qty').value);
          const cost = Number(document.getElementById('nx-cost').value);
          const code = `EXP-${Date.now().toString().slice(-6)}`;
          const { error } = await sb.from('expenses').insert({
            expense_code: code,
            expense_date: document.getElementById('nx-date').value,
            expense_type: document.getElementById('nx-type').value,
            expense_name: document.getElementById('nx-name').value.trim(),
            quantity: qty,
            unit_cost: cost,
            total_amount: qty * cost
          });
          if (error) return showToast(error.message, 'error');
          closeModal();
          showToast('Pengeluaran berhasil dicatat!', 'green');
          await loadAll(true);
        });
      });

      document.querySelectorAll('[data-edit-exp]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const ex = state.expenses.find((x) => x.id === Number(btn.dataset.editExp));
          if (!ex) return;
          openModal(`
            <div>
              <p class="section-label">Edit / Hapus Pengeluaran (Owner Only)</p>
              <h3 class="card-title mono">${escapeHtml(ex.expense_code)}</h3>
            </div>
            <form id="edit-exp-form" class="form-stack">
              <div class="field"><label>Tanggal</label><input id="ex-date" class="input mono" type="date" value="${escapeHtml(ex.expense_date)}" required /></div>
              <div class="field"><label>Nama Pengeluaran</label><input id="ex-name" class="input" value="${escapeHtml(ex.expense_name)}" required /></div>
              <div class="row-between">
                <div class="field" style="flex:1;"><label>Jumlah</label><input id="ex-qty" class="input mono" type="number" min="1" value="${ex.quantity}" required /></div>
                <div class="field" style="flex:1;"><label>Total (Rp)</label><input id="ex-total" class="input mono" type="number" min="0" value="${ex.total_amount}" required /></div>
              </div>
              <div class="row-between">
                <button type="button" id="btn-del-exp" class="btn btn-danger">Hapus</button>
                <div class="row-wrap">
                  <button type="button" class="btn btn-secondary" onclick="document.getElementById('owner-modal').classList.add('hidden')">Batal</button>
                  <button type="submit" class="btn btn-primary">Simpan Perubahan</button>
                </div>
              </div>
            </form>
          `);

          document.getElementById('edit-exp-form').addEventListener('submit', async (ev) => {
            ev.preventDefault();
            const qty = Number(document.getElementById('ex-qty').value);
            const tot = Number(document.getElementById('ex-total').value);
            await sb
              .from('expenses')
              .update({
                expense_date: document.getElementById('ex-date').value,
                expense_name: document.getElementById('ex-name').value.trim(),
                quantity: qty,
                unit_cost: Math.round(tot / Math.max(1, qty)),
                total_amount: tot
              })
              .eq('id', ex.id);
            closeModal();
            showToast('Pengeluaran diperbarui!', 'green');
            await loadAll(true);
          });

          document.getElementById('btn-del-exp').addEventListener('click', async () => {
            await sb.from('expenses').delete().eq('id', ex.id);
            closeModal();
            showToast('Baris pengeluaran dihapus.');
            await loadAll(true);
          });
        });
      });
      return;
    }

    // 7. TAB ARSIP e-NOTA
    if (activeTab === 'enota') {
      const archived = state.bookings.filter((b) => b.status === 'lunas_selesai' || b.is_archived);
      const q = enotaSearch.trim().toLowerCase();
      const filtered = q
        ? archived.filter(
            (b) =>
              b.queue_number.toLowerCase().includes(q) ||
              b.motor_type.toLowerCase().includes(q) ||
              getWitaDateISO(b.final_paid_at || b.created_at).includes(q)
          )
        : archived;

      box.innerHTML = `
        <section class="card stack-md">
          <div class="row-between" style="flex-wrap:wrap;">
            <div>
              <p class="section-label">Blok 6 • Solusi Nota Hilang</p>
              <h2 class="card-title">Arsip Digital e-Nota &amp; Laporan Keuangan</h2>
            </div>
            <span class="badge badge-green">☁ Status Cloud Backup: Tersinkronisasi</span>
          </div>

          <div class="field">
            <input id="enota-search" class="input" type="search" placeholder="Cari No. Antrean (TMT#...), Tanggal (YYYY-MM-DD), atau Jenis Motor..." value="${escapeHtml(enotaSearch)}" />
          </div>

          <div class="table-wrap">
            <table class="data-table">
              <thead>
                <tr>
                  <th>No. Antrean</th>
                  <th>Tanggal &amp; Waktu</th>
                  <th>Motor</th>
                  <th>Jasa</th>
                  <th>Jasa (Rp)</th>
                  <th>Suku Cadang</th>
                  <th>Total</th>
                  <th>Metode</th>
                  <th>Struk</th>
                </tr>
              </thead>
              <tbody>
                ${
                  filtered.length === 0
                    ? `<tr><td colspan="9" class="text-muted">Tidak ada arsip e-Nota yang cocok.</td></tr>`
                    : filtered
                        .map(
                          (b) => `
                      <tr>
                        <td class="mono text-xs fw-bold">${escapeHtml(b.queue_number)}</td>
                        <td class="text-xs">${escapeHtml(formatWitaFull(b.final_paid_at || b.created_at))}</td>
                        <td>${escapeHtml(b.motor_type)}</td>
                        <td>${escapeHtml(b.service_name)}</td>
                        <td class="mono">${formatRupiah(b.final_service_fee)}</td>
                        <td class="mono">${formatRupiah(b.parts_total)}</td>
                        <td class="mono fw-bold">${formatRupiah(b.grand_total)}</td>
                        <td><span class="badge badge-neutral">${escapeHtml(b.payment_method || '-')}</span></td>
                        <td><button type="button" class="btn btn-sm btn-secondary" data-view-nota="${b.id}">Lihat</button></td>
                      </tr>
                    `
                        )
                        .join('')
                }
              </tbody>
            </table>
          </div>
        </section>
      `;

      document.getElementById('enota-search').addEventListener('input', (ev) => {
        enotaSearch = ev.target.value;
        renderActiveTab();
        const inp = document.getElementById('enota-search');
        if (inp) {
          inp.focus();
          inp.setSelectionRange(enotaSearch.length, enotaSearch.length);
        }
      });

      document.querySelectorAll('[data-view-nota]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          const b = state.bookings.find((x) => x.id === Number(btn.dataset.viewNota));
          if (!b) return;
          const { data: parts } = await sb.from('booking_parts').select('*').eq('booking_id', b.id);
          openModal(`
            <div class="receipt-paper receipt-printable">
              <div style="text-align:center;">
                <div class="fw-bold">THE MUMMY TACTICAL MOTOR</div>
                <div>Arsip e-Nota Cloud</div>
              </div>
              <hr class="receipt-divider" />
              <div class="receipt-row"><span>No. Antrean</span><span>${escapeHtml(b.queue_number)}</span></div>
              <div class="receipt-row"><span>Tanggal</span><span>${escapeHtml(formatWitaFull(b.final_paid_at || b.created_at))}</span></div>
              <div class="receipt-row"><span>Motor</span><span>${escapeHtml(b.motor_type)}</span></div>
              <div class="receipt-row"><span>Mekanik</span><span>${escapeHtml(b.mechanic_name || '-')}</span></div>
              <hr class="receipt-divider" />
              <div class="receipt-row"><span>Jasa: ${escapeHtml(b.service_name)}</span><span>${formatRupiah(b.final_service_fee)}</span></div>
              ${(parts || [])
                .map((p) => `<div class="receipt-row"><span>${escapeHtml(p.item_name)} x${p.qty}</span><span>${formatRupiah(p.subtotal)}</span></div>`)
                .join('')}
              <hr class="receipt-divider" />
              <div class="receipt-row fw-bold"><span>TOTAL</span><span>${formatRupiah(b.grand_total)}</span></div>
              <div class="receipt-row"><span>Metode</span><span>${escapeHtml(b.payment_method || '-')}</span></div>
            </div>
            <div class="row-between">
              <button type="button" class="btn btn-secondary" onclick="window.print()">🖨 Print</button>
              <button type="button" class="btn btn-primary" onclick="document.getElementById('owner-modal').classList.add('hidden')">Tutup</button>
            </div>
          `);
        });
      });
    }
  }

  requireStaffLogin(['owner'], root, async () => {
    await loadAll(true);

    sb.channel('owner-live')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'bookings' }, () => loadAll(false))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'booking_parts' }, () => loadAll(false))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'inventory_items' }, () => loadAll(false))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'employees' }, () => loadAll(false))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'expenses' }, () => loadAll(false))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'price_override_logs' }, () => loadAll(false))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'services' }, () => loadAll(false))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'workshop_settings' }, () => loadAll(false))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'sop_announcements' }, () => loadAll(false))
      .subscribe();
  });
})();
