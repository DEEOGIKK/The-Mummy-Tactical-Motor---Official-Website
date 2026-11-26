// /kasir page — Desktop-first POS cockpit (queue cards left, active detail/checkout right)
// Smooth Realtime updates without blind polling wipes + persistent QR display
(async function () {
  const {
    sb,
    escapeHtml,
    formatRupiah,
    formatWitaFull,
    generateArrivalWindow,
    showToast,
    unlockAudio,
    playChime,
    getPayUrl,
    renderQrInto,
    requireStaffLogin,
    clearStaffSession,
    statusLabel
  } = window.MTM;

  const root = document.getElementById('kasir-root');
  const clockEl = document.getElementById('kasir-clock');
  const audioBtn = document.getElementById('btn-audio-unlock');
  const switchBtn = document.getElementById('btn-switch-kasir');

  function tickClock() {
    const str = new Date()
      .toLocaleTimeString('id-ID', {
        timeZone: 'Asia/Makassar',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hour12: false
      })
      .replace(/\./g, ':');
    clockEl.textContent = `${str} WITA`;
  }
  tickClock();
  setInterval(tickClock, 1000);

  audioBtn.addEventListener('click', () => {
    unlockAudio();
    playChime(false);
    audioBtn.textContent = '🔔 Suara Aktif';
    audioBtn.style.background = 'var(--green-bg)';
    audioBtn.style.color = 'var(--green)';
    audioBtn.style.borderColor = 'var(--green-border)';
  });

  switchBtn.addEventListener('click', () => {
    clearStaffSession();
    window.location.reload();
  });

  let currentStaff = null;
  let queueList = [];
  let mechanics = [];
  let selectedBookingId = null;
  let selectedParts = [];
  let sopAnnouncements = [];
  let seenUrgentIds = new Set();
  let paymentTab = 'CASH'; // 'CASH' | 'QRIS'
  let overrideFeeDraft = null;
  let overrideReasonDraft = '';
  let cashReceivedDraft = '';
  let qrGeneratedForBookingId = null;
  let lastDataSignature = '';

  async function loadAll(isRealtimeTrigger = false, forceRender = false) {
    const [{ data: bookings }, { data: mechs }, { data: sops }] = await Promise.all([
      sb
        .from('bookings')
        .select('*')
        .eq('is_archived', false)
        .neq('status', 'dibatalkan')
        .order('created_at', { ascending: true }),
      sb.from('employees').select('*').eq('role', 'mekanik').order('id', { ascending: true }),
      sb.from('sop_announcements').select('*').order('created_at', { ascending: false }).limit(3)
    ]);

    const prevIds = new Set(queueList.map((q) => q.id));
    const nextQueue = bookings || [];
    const nextMechs = mechs || [];
    const nextSops = sops || [];

    // Check urgent Layanan Panggilan
    const urgentPending = nextQueue.find(
      (b) => b.service_mode === 'Layanan Panggilan' && b.status === 'menunggu_konfirmasi'
    );
    if (urgentPending && !seenUrgentIds.has(urgentPending.id)) {
      seenUrgentIds.add(urgentPending.id);
      selectedBookingId = urgentPending.id;
      playChime(true);
      showToast(`URGENT Layanan Panggilan masuk: ${urgentPending.customer_name}!`, 'amber');
    } else if (isRealtimeTrigger) {
      const newConfirmNeeded = nextQueue.find(
        (b) => !prevIds.has(b.id) && b.status === 'menunggu_konfirmasi'
      );
      if (newConfirmNeeded) {
        playChime(false);
        showToast(`Booking baru butuh konfirmasi: ${newConfirmNeeded.queue_number}`, 'amber');
      }
    }

    if (selectedBookingId && !nextQueue.some((b) => b.id === selectedBookingId)) {
      selectedBookingId = nextQueue.length > 0 ? nextQueue[0].id : null;
    } else if (!selectedBookingId && nextQueue.length > 0) {
      selectedBookingId = nextQueue[0].id;
    }

    let nextParts = [];
    if (selectedBookingId) {
      const { data: parts } = await sb
        .from('booking_parts')
        .select('*')
        .eq('booking_id', selectedBookingId)
        .order('created_at', { ascending: true });
      nextParts = parts || [];
    }

    const signature = JSON.stringify({ nextQueue, nextMechs, nextSops, nextParts, selectedBookingId });
    if (!forceRender && signature === lastDataSignature) {
      return; // Nothing changed — keep DOM & inputs intact
    }
    lastDataSignature = signature;

    queueList = nextQueue;
    mechanics = nextMechs;
    sopAnnouncements = nextSops;
    selectedParts = nextParts;

    render();
  }

  function render() {
    const selected = queueList.find((b) => b.id === selectedBookingId) || null;
    const idleMechs = mechanics.filter((m) => m.attendance_status === 'Hadir' && !m.is_busy);

    const sopStrip =
      sopAnnouncements.length > 0
        ? `
      <div class="card card-sm" style="background:var(--surface-soft);">
        <div class="row-between" style="flex-wrap:wrap;">
          <span class="text-xs fw-bold">📋 SOP Owner:</span>
          <span class="text-xs text-muted">${escapeHtml(sopAnnouncements[0].title)} — ${escapeHtml(sopAnnouncements[0].content)}</span>
        </div>
      </div>`
        : '';

    const queueCardsHtml =
      queueList.length === 0
        ? `<div class="alert alert-info">Belum ada antrean pelanggan aktif saat ini.</div>`
        : `
      <div class="kasir-queue-grid">
        ${queueList
          .map((b) => {
            const st = statusLabel(b.status);
            const isSelected = b.id === selectedBookingId;
            const isUrgent =
              b.service_mode === 'Layanan Panggilan' &&
              ['menunggu_konfirmasi', 'menunggu_dp'].includes(b.status);
            return `
            <button type="button" class="queue-card ${isSelected ? 'selected' : ''} ${isUrgent ? 'urgent' : ''}" data-select-id="${b.id}">
              <div class="row-between" style="width:100%;">
                <span class="mono text-xs fw-bold" style="font-size:0.72rem;">${escapeHtml(b.queue_number)}</span>
                ${isUrgent ? '<span class="badge badge-red" style="font-size:0.65rem;padding:2px 6px;">PANGGILAN</span>' : ''}
              </div>
              <div class="fw-bold" style="font-size:0.94rem;">${escapeHtml(b.customer_name)}</div>
              <div class="text-xs text-muted">${escapeHtml(b.service_name)}</div>
              <div class="row-between" style="width:100%;margin-top:4px;">
                <span class="badge ${st.cls}" style="font-size:0.68rem;">${escapeHtml(st.text)}</span>
              </div>
            </button>
          `;
          })
          .join('')}
      </div>
    `;

    let detailHtml = `
      <div class="card">
        <div class="alert alert-info">Pilih salah satu kartu antrean pelanggan di sebelah kiri untuk melihat detail &amp; memproses transaksi.</div>
      </div>
    `;

    if (selected) {
      const b = selected;
      const st = statusLabel(b.status);
      const isCall = b.service_mode === 'Layanan Panggilan';

      const mechanicPickerHtml = `
        <div class="stack-sm" style="padding:14px;border:1px solid var(--border);border-radius:12px;background:var(--surface-soft);">
          <div class="fw-bold text-sm">Pilih Mekanik (Hanya Mekanik Idle &amp; Hadir)</div>
          ${
            idleMechs.length === 0
              ? `<div class="alert alert-amber">Semua mekanik sedang mengerjakan motor lain atau sedang izin.</div>`
              : `<div class="row-wrap">
                  ${idleMechs
                    .map(
                      (m) => `
                    <button type="button" class="btn btn-primary btn-sm" data-assign-mech="${m.id}" data-mech-name="${escapeHtml(m.name)}">
                      🔧 Tugaskan ${escapeHtml(m.name)}
                    </button>
                  `
                    )
                    .join('')}
                </div>`
          }
        </div>
      `;

      let workflowSection = '';

      if (b.status === 'menunggu_konfirmasi') {
        if (isCall) {
          workflowSection = `
            <div class="alert alert-amber">
              <strong>Layanan Panggilan (Prioritas Urgent!)</strong>
              <span>Lokasi pelanggan: ${escapeHtml(b.customer_address || 'Pin Peta')} (${b.distance_km || 0} km dari bengkel). Pilih mekanik di bawah untuk mengirim instruksi DP Rp 20.000 ke pelanggan.</span>
            </div>
            ${mechanicPickerHtml}
          `;
        } else {
          workflowSection = `
            <div class="alert alert-amber">
              <strong>Menunggu Konfirmasi Kasir (Input Manual)</strong>
              <span>Pelanggan menginputkan data manual. Konfirmasi sekarang agar nomor antrean &amp; estimasi jam datang tampil di layar pelanggan.</span>
            </div>
            <button type="button" id="btn-confirm-manual" class="btn btn-primary">✓ Konfirmasi Booking &amp; Terbitkan Antrean</button>
          `;
        }
      } else if (b.status === 'menunggu_dp') {
        workflowSection = `
          <div class="alert alert-amber">
            <strong>Menunggu Pelanggan Membayar Uang Muka (DP Rp 20.000)</strong>
            <span>Mekanik dipilih: <strong>${escapeHtml(b.mechanic_name)}</strong>. Status otomatis menjadi "Dikerjakan" setelah pelanggan bayar via QR.</span>
          </div>
          <div class="row-wrap">
            <button type="button" id="btn-refresh-dp" class="btn btn-primary">🔄 Refresh Pembayaran Uang Muka</button>
            <a href="${getPayUrl(b.id, 'dp')}" target="_blank" class="btn btn-secondary btn-sm">Buka Link /bayar DP (Simulasi) ↗</a>
          </div>
        `;
      } else if (b.status === 'terkonfirmasi') {
        if (!b.arrival_confirmed_at) {
          workflowSection = `
            <div class="stack-sm" style="padding:14px;border:1px solid var(--border);border-radius:12px;background:var(--surface-soft);">
              <div class="fw-bold text-sm">Konfirmasi Kehadiran Pelanggan (Kontrol Anti-Ketidaksadaran)</div>
              <p class="text-xs text-muted" style="margin:0;">Masukkan nomor WhatsApp pelanggan untuk memastikan kecocokan identitas tiket.</p>
              <form id="arrival-confirm-form" class="row-wrap">
                <input id="arrival-phone-input" class="input mono" style="max-width:260px;" type="tel" placeholder="Nomor WA (mis. ${escapeHtml(b.customer_whatsapp.slice(-4))} / lengkap)" required />
                <button type="submit" class="btn btn-primary btn-sm">Konfirmasi Kehadiran</button>
              </form>
              <span class="text-xs text-muted">Tercatat di sistem: <span class="mono">${escapeHtml(b.customer_whatsapp)}</span></span>
            </div>
          `;
        } else {
          workflowSection = `
            <div class="alert alert-green">
              <strong>Kehadiran Pelanggan Dikonfirmasi</strong>
              <span>Silakan pilih mekanik yang sedang kosong untuk langsung memulai pengerjaan.</span>
            </div>
            ${mechanicPickerHtml}
          `;
        }
      } else if (b.status === 'dikerjakan') {
        workflowSection = `
          <div class="alert alert-info">
            <strong>Sedang Dikerjakan oleh ${escapeHtml(b.mechanic_name || '-')}</strong>
            <span>Menunggu mekanik menyelesaikan pekerjaan dan mengajukan pengambilan stok (jika ada).</span>
          </div>
          ${
            selectedParts.length > 0
              ? `
            <div class="stack-sm">
              <span class="section-label">Stok Diambil Mekanik Sejauh Ini</span>
              <div class="table-wrap">
                <table class="data-table">
                  <thead><tr><th>Barang</th><th>Qty</th><th>Harga</th><th>Subtotal</th></tr></thead>
                  <tbody>
                    ${selectedParts
                      .map(
                        (p) =>
                          `<tr><td>${escapeHtml(p.item_name)}</td><td class="mono">${p.qty}</td><td class="mono">${formatRupiah(p.unit_sell_price)}</td><td class="mono">${formatRupiah(p.subtotal)}</td></tr>`
                      )
                      .join('')}
                  </tbody>
                </table>
              </div>
            </div>
          `
              : ''
          }
        `;
      } else if (b.status === 'selesai_mekanik') {
        const currentFee =
          overrideFeeDraft !== null ? overrideFeeDraft : Number(b.final_service_fee || b.base_service_fee);
        const partsTotal = selectedParts.reduce((s, p) => s + Number(p.subtotal || 0), 0);
        const dpCut = b.dp_paid ? Number(b.dp_amount || 20000) : 0;
        const netDue = Math.max(0, currentFee + partsTotal - dpCut);
        const feeChanged = currentFee !== Number(b.base_service_fee);
        const showQr = qrGeneratedForBookingId === b.id;

        if (b.final_paid) {
          workflowSection = `
            <div class="alert alert-green">
              <strong>Pembayaran Berhasil (${escapeHtml(b.payment_method)})!</strong>
              <span>Struk / e-Nota siap dicetak. Klik "Selesai" untuk mengarsipkan ke database Owner.</span>
            </div>

            <div class="receipt-paper receipt-printable">
              <div style="text-align:center;">
                <div class="fw-bold" style="font-size:0.95rem;">THE MUMMY TACTICAL MOTOR</div>
                <div>Jl. Arjuna, Desa Megati, Selemadeg Timur</div>
                <div>e-Nota Resmi Digital</div>
              </div>
              <hr class="receipt-divider" />
              <div class="receipt-row"><span>No. Antrean</span><span>${escapeHtml(b.queue_number)}</span></div>
              <div class="receipt-row"><span>Waktu</span><span>${escapeHtml(formatWitaFull(b.final_paid_at || new Date()))}</span></div>
              <div class="receipt-row"><span>Pelanggan</span><span>${escapeHtml(b.customer_name)}</span></div>
              <div class="receipt-row"><span>Motor</span><span>${escapeHtml(b.motor_type)}</span></div>
              <div class="receipt-row"><span>Mekanik</span><span>${escapeHtml(b.mechanic_name || '-')}</span></div>
              <hr class="receipt-divider" />
              <div class="receipt-row"><span>Jasa: ${escapeHtml(b.service_name)}</span><span>${formatRupiah(b.final_service_fee)}</span></div>
              ${selectedParts
                .map(
                  (p) =>
                    `<div class="receipt-row"><span>${escapeHtml(p.item_name)} x${p.qty}</span><span>${formatRupiah(p.subtotal)}</span></div>`
                )
                .join('')}
              <hr class="receipt-divider" />
              <div class="receipt-row"><span>Total Kotor</span><span>${formatRupiah(b.grand_total)}</span></div>
              ${b.dp_paid ? `<div class="receipt-row"><span>Potongan DP (Lunas)</span><span>-${formatRupiah(b.dp_amount)}</span></div>` : ''}
              <div class="receipt-row fw-bold"><span>TOTAL DIBAYAR (${escapeHtml(b.payment_method)})</span><span>${formatRupiah(b.remaining_due)}</span></div>
              ${
                b.payment_method === 'CASH' && b.cash_received
                  ? `<div class="receipt-row"><span>Tunai Diterima</span><span>${formatRupiah(b.cash_received)}</span></div>
                     <div class="receipt-row"><span>Kembalian</span><span>${formatRupiah(b.cash_change || 0)}</span></div>`
                  : ''
              }
              <hr class="receipt-divider" />
              <div style="text-align:center;">Terima kasih atas kepercayaan Anda!</div>
            </div>

            <div class="row-between">
              <button type="button" id="btn-print-receipt" class="btn btn-secondary">🖨 Print Struk</button>
              <button type="button" id="btn-archive-done" class="btn btn-green">✓ Selesai &amp; Simpan ke Arsip e-Nota</button>
            </div>
          `;
        } else {
          const initialCashChange = cashReceivedDraft
            ? Math.max(0, Number(cashReceivedDraft) - netDue)
            : 0;
          workflowSection = `
            <div class="stack-md">
              <div>
                <p class="section-label">Rincian Suku Cadang dari Mekanik</p>
                ${
                  selectedParts.length === 0
                    ? `<div class="text-sm text-muted">Tidak ada penambahan suku cadang.</div>`
                    : `<div class="table-wrap">
                        <table class="data-table">
                          <thead><tr><th>Item</th><th>Qty</th><th>Harga Satuan</th><th>Subtotal</th></tr></thead>
                          <tbody>
                            ${selectedParts
                              .map(
                                (p) =>
                                  `<tr><td>${escapeHtml(p.item_name)}</td><td class="mono">${p.qty}</td><td class="mono">${formatRupiah(p.unit_sell_price)}</td><td class="mono">${formatRupiah(p.subtotal)}</td></tr>`
                              )
                              .join('')}
                          </tbody>
                        </table>
                      </div>`
                }
              </div>

              <div class="stack-sm" style="padding:14px;border:1px solid var(--border);border-radius:12px;background:var(--surface-soft);">
                <div class="field">
                  <label for="kasir-fee-input">Nominal Jasa (Rp) — Patokan Awal: <span class="mono">${formatRupiah(b.base_service_fee)}</span></label>
                  <input id="kasir-fee-input" class="input mono" type="number" min="0" step="1000" value="${currentFee}" />
                </div>

                <div id="override-reason-wrap" class="field ${feeChanged ? '' : 'hidden'}">
                  <label for="override-reason-input" style="color:var(--amber);">Alasan Perubahan Nominal Jasa (Wajib Min. 10 Karakter — Tercatat di Audit Owner) *</label>
                  <input id="override-reason-input" class="input" type="text" placeholder="Contoh: Tambahan pengerjaan pembongkaran bodi &amp; pembersihan CVT" value="${escapeHtml(overrideReasonDraft)}" />
                </div>

                <div style="height:1px;background:var(--border);margin:4px 0;"></div>
                <div class="row-between text-sm"><span class="text-muted">Total Suku Cadang</span><span class="mono">${formatRupiah(partsTotal)}</span></div>
                ${
                  b.dp_paid
                    ? `<div class="row-between text-sm" style="color:var(--green);font-weight:600;"><span>Dipotong Uang Muka (DP) sudah dibayar</span><span class="mono">-${formatRupiah(b.dp_amount)}</span></div>`
                    : ''
                }
                <div class="row-between" style="font-size:1.1rem;font-weight:800;">
                  <span>Total yang Harus Dibayar</span>
                  <span id="kasir-net-due" class="mono">${formatRupiah(netDue)}</span>
                </div>
              </div>

              <div class="stack-sm">
                <div class="row-wrap">
                  <button type="button" id="tab-pay-cash" class="tab-btn ${paymentTab === 'CASH' ? 'active' : ''}">💵 Bayar CASH</button>
                  <button type="button" id="tab-pay-qris" class="tab-btn ${paymentTab === 'QRIS' ? 'active' : ''}">📱 Bayar QRIS</button>
                </div>

                <div id="cash-panel" class="card card-sm stack-sm ${paymentTab === 'CASH' ? '' : 'hidden'}">
                  <div class="field">
                    <label for="cash-received-input">Nominal Bayar Customer (Rp)</label>
                    <input id="cash-received-input" class="input mono" type="number" min="0" step="1000" placeholder="${netDue}" value="${escapeHtml(cashReceivedDraft)}" />
                  </div>
                  <div class="row-between text-sm">
                    <span class="text-muted">Kembalian</span>
                    <span id="cash-change-label" class="mono fw-bold">${formatRupiah(initialCashChange)}</span>
                  </div>
                  <button type="button" id="btn-pay-cash" class="btn btn-green">Proses Pembayaran Cash</button>
                </div>

                <div id="qris-panel" class="card card-sm stack-md ${paymentTab === 'QRIS' ? '' : 'hidden'}" style="text-align:center;">
                  <div class="text-sm">Klik "Terbitkan QRIS Tagihan Akhir" untuk mengunci nominal lalu minta pelanggan scan QR menuju <span class="mono">/bayar</span>.</div>
                  <button type="button" id="btn-generate-final-qr" class="btn btn-primary btn-sm" style="margin:0 auto;">Terbitkan / Update QRIS (${formatRupiah(netDue)})</button>
                  <div id="final-qr-wrap" class="qr-frame ${showQr ? '' : 'hidden'}" style="margin:0 auto;">
                    <div id="final-qr-box"></div>
                    <a id="final-qr-link" href="${getPayUrl(b.id, 'final')}" target="_blank" class="btn btn-sm btn-secondary">Buka /bayar (Simulasi Scan) ↗</a>
                  </div>
                </div>
              </div>
            </div>
          `;
        }
      }

      detailHtml = `
        <div class="card stack-md">
          <div class="row-between">
            <div>
              <span class="mono text-xs text-muted">${escapeHtml(b.queue_number)}</span>
              <h2 class="card-title" style="font-size:1.25rem;margin-top:2px;">${escapeHtml(b.customer_name)}</h2>
            </div>
            <span class="badge ${st.cls}">${escapeHtml(st.text)}</span>
          </div>

          <div class="kpi-grid" style="grid-template-columns:repeat(auto-fit, minmax(170px, 1fr));gap:10px;">
            <div class="card-sm" style="background:var(--surface-soft);border:1px solid var(--border);">
              <div class="text-xs text-muted">No. WhatsApp</div>
              <div class="mono fw-bold text-sm">${escapeHtml(b.customer_whatsapp)}</div>
            </div>
            <div class="card-sm" style="background:var(--surface-soft);border:1px solid var(--border);">
              <div class="text-xs text-muted">Jenis Jasa</div>
              <div class="fw-bold text-sm">${escapeHtml(b.service_name)}</div>
              ${b.service_notes ? `<div class="text-xs text-muted">${escapeHtml(b.service_notes)}</div>` : ''}
              ${b.selected_oil_name ? `<div class="text-xs text-muted">${escapeHtml(b.selected_oil_name)}</div>` : ''}
            </div>
            <div class="card-sm" style="background:var(--surface-soft);border:1px solid var(--border);">
              <div class="text-xs text-muted">Jenis / Nama Motor</div>
              <div class="fw-bold text-sm">${escapeHtml(b.motor_type)}</div>
            </div>
            <div class="card-sm" style="background:var(--surface-soft);border:1px solid var(--border);">
              <div class="text-xs text-muted">Jenis Layanan &amp; Diterima</div>
              <div class="fw-bold text-sm">${escapeHtml(b.service_mode)}</div>
              <div class="text-xs text-muted">${escapeHtml(formatWitaFull(b.created_at))}</div>
            </div>
          </div>

          ${workflowSection}
        </div>
      `;
    }

    root.innerHTML = `
      ${sopStrip}
      <div class="kasir-cockpit">
        <section class="stack-sm">
          <div class="row-between">
            <div>
              <p class="section-label" style="margin-bottom:2px;">Antrean Aktif (Terlama di Kiri Atas)</p>
              <h1 class="card-title">Daftar Pelanggan (${queueList.length})</h1>
            </div>
            <button type="button" id="btn-refresh-kasir" class="btn btn-sm btn-secondary">🔄 Refresh</button>
          </div>
          ${queueCardsHtml}
        </section>

        <section>${detailHtml}</section>
      </div>
    `;

    // Render QR if currently active for this booking
    if (selected && qrGeneratedForBookingId === selected.id && paymentTab === 'QRIS') {
      renderQrInto(document.getElementById('final-qr-box'), getPayUrl(selected.id, 'final'), 190);
    }

    document.getElementById('btn-refresh-kasir')?.addEventListener('click', () => loadAll(false, true));

    document.querySelectorAll('[data-select-id]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        selectedBookingId = Number(btn.dataset.selectId);
        overrideFeeDraft = null;
        overrideReasonDraft = '';
        cashReceivedDraft = '';
        await loadAll(false, true);
      });
    });

    if (!selected) return;
    const b = selected;

    document.getElementById('btn-confirm-manual')?.addEventListener('click', async () => {
      const { error } = await sb
        .from('bookings')
        .update({
          status: 'terkonfirmasi',
          cashier_confirmed_at: new Date().toISOString(),
          recommended_arrival_window: b.recommended_arrival_window || generateArrivalWindow()
        })
        .eq('id', b.id);
      if (error) return showToast(error.message, 'error');
      showToast('Pesanan dikonfirmasi & nomor antrean aktif!', 'green');
      await loadAll(false, true);
    });

    document.getElementById('arrival-confirm-form')?.addEventListener('submit', async (ev) => {
      ev.preventDefault();
      const inputVal = document.getElementById('arrival-phone-input').value.replace(/\D/g, '');
      const realDigits = String(b.customer_whatsapp || '').replace(/\D/g, '');
      if (inputVal.length < 4 || !realDigits.endsWith(inputVal)) {
        showToast('Nomor WhatsApp pelanggan tidak cocok!', 'error');
        return;
      }
      const { error } = await sb
        .from('bookings')
        .update({ arrival_confirmed_at: new Date().toISOString() })
        .eq('id', b.id);
      if (error) return showToast(error.message, 'error');
      showToast('Kehadiran pelanggan terkonfirmasi!', 'green');
      await loadAll(false, true);
    });

    document.querySelectorAll('[data-assign-mech]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const mechId = Number(btn.dataset.assignMech);
        const mechName = btn.dataset.mechName;
        const isCall = b.service_mode === 'Layanan Panggilan';

        if (isCall) {
          const { error } = await sb
            .from('bookings')
            .update({
              mechanic_id: mechId,
              mechanic_name: mechName,
              status: b.dp_paid ? 'dikerjakan' : 'menunggu_dp',
              cashier_confirmed_at: new Date().toISOString()
            })
            .eq('id', b.id);
          if (error) return showToast(error.message, 'error');
          if (b.dp_paid) {
            await sb.from('employees').update({ is_busy: true }).eq('id', mechId);
          }
          showToast(`Mekanik ${mechName} dipilih. Menunggu DP Rp 20.000 dari pelanggan.`, 'green');
        } else {
          const { error } = await sb
            .from('bookings')
            .update({
              mechanic_id: mechId,
              mechanic_name: mechName,
              status: 'dikerjakan'
            })
            .eq('id', b.id);
          if (error) return showToast(error.message, 'error');
          await sb.from('employees').update({ is_busy: true }).eq('id', mechId);
          showToast(`Pekerjaan diserahkan ke ${mechName}!`, 'green');
        }
        await loadAll(false, true);
      });
    });

    document.getElementById('btn-refresh-dp')?.addEventListener('click', async () => {
      const { data: fresh } = await sb.from('bookings').select('*').eq('id', b.id).single();
      if (fresh?.dp_paid) {
        await sb.from('bookings').update({ status: 'dikerjakan' }).eq('id', b.id);
        if (fresh.mechanic_id) {
          await sb.from('employees').update({ is_busy: true }).eq('id', fresh.mechanic_id);
        }
        showToast('DP Rp 20.000 terdeteksi lunas! Mekanik langsung OTW.', 'green');
      } else {
        showToast('Pelanggan belum menyelesaikan pembayaran DP Rp 20.000.', 'amber');
      }
      await loadAll(false, true);
    });

    // Checkout bindings
    const feeInput = document.getElementById('kasir-fee-input');
    const reasonWrap = document.getElementById('override-reason-wrap');
    const reasonInput = document.getElementById('override-reason-input');
    const netDueEl = document.getElementById('kasir-net-due');
    const cashInput = document.getElementById('cash-received-input');
    const cashChangeEl = document.getElementById('cash-change-label');

    function calcCurrentCheckout() {
      const fee = Number(feeInput?.value || 0);
      const partsTotal = selectedParts.reduce((s, p) => s + Number(p.subtotal || 0), 0);
      const dpCut = b.dp_paid ? Number(b.dp_amount || 20000) : 0;
      const grandTotal = fee + partsTotal;
      const netDue = Math.max(0, grandTotal - dpCut);
      return { fee, partsTotal, dpCut, grandTotal, netDue };
    }

    feeInput?.addEventListener('input', () => {
      const { fee, netDue } = calcCurrentCheckout();
      overrideFeeDraft = fee;
      const changed = fee !== Number(b.base_service_fee);
      reasonWrap?.classList.toggle('hidden', !changed);
      if (netDueEl) netDueEl.textContent = formatRupiah(netDue);
    });

    reasonInput?.addEventListener('input', () => {
      overrideReasonDraft = reasonInput.value;
    });

    cashInput?.addEventListener('input', () => {
      cashReceivedDraft = cashInput.value;
      const { netDue } = calcCurrentCheckout();
      const paid = Number(cashInput.value || 0);
      const change = Math.max(0, paid - netDue);
      if (cashChangeEl) cashChangeEl.textContent = formatRupiah(change);
    });

    document.getElementById('tab-pay-cash')?.addEventListener('click', () => {
      paymentTab = 'CASH';
      render();
    });

    document.getElementById('tab-pay-qris')?.addEventListener('click', () => {
      paymentTab = 'QRIS';
      render();
    });

    async function persistPriceBeforePay() {
      const { fee, grandTotal, netDue } = calcCurrentCheckout();
      const changed = fee !== Number(b.base_service_fee);
      const reason = (reasonInput?.value || '').trim();
      if (changed && reason.length < 10) {
        showToast('Nominal jasa diubah! Wajib isi alasan minimal 10 karakter.', 'error');
        reasonInput?.focus();
        return null;
      }

      if (changed) {
        await sb.from('price_override_logs').insert({
          booking_id: b.id,
          queue_number: b.queue_number,
          original_fee: b.base_service_fee,
          new_fee: fee,
          diff_amount: fee - Number(b.base_service_fee),
          reason,
          changed_by: `${currentStaff.name} (Kasir)`
        });
      }

      return { fee, grandTotal, netDue };
    }

    document.getElementById('btn-pay-cash')?.addEventListener('click', async () => {
      const calc = await persistPriceBeforePay();
      if (!calc) return;
      const cashReceived = Number(cashInput?.value || 0);
      if (cashReceived < calc.netDue) {
        showToast('Nominal uang cash dari customer kurang dari total tagihan!', 'error');
        return;
      }
      const { error } = await sb
        .from('bookings')
        .update({
          final_service_fee: calc.fee,
          grand_total: calc.grandTotal,
          remaining_due: calc.netDue,
          payment_method: 'CASH',
          cash_received: cashReceived,
          cash_change: cashReceived - calc.netDue,
          final_paid: true,
          final_paid_at: new Date().toISOString()
        })
        .eq('id', b.id);

      if (error) return showToast(error.message, 'error');
      showToast('Pembayaran Cash berhasil!', 'green');
      await loadAll(false, true);
    });

    document.getElementById('btn-generate-final-qr')?.addEventListener('click', async () => {
      const calc = await persistPriceBeforePay();
      if (!calc) return;
      const { error } = await sb
        .from('bookings')
        .update({
          final_service_fee: calc.fee,
          grand_total: calc.grandTotal,
          remaining_due: calc.netDue
        })
        .eq('id', b.id);
      if (error) return showToast(error.message, 'error');

      qrGeneratedForBookingId = b.id;
      const qrWrap = document.getElementById('final-qr-wrap');
      const qrBox = document.getElementById('final-qr-box');
      const payUrl = getPayUrl(b.id, 'final');
      qrWrap.classList.remove('hidden');
      renderQrInto(qrBox, payUrl, 190);
      showToast('QRIS tagihan akhir siap discan pelanggan!', 'green');
    });

    document.getElementById('btn-print-receipt')?.addEventListener('click', () => {
      window.print();
    });

    document.getElementById('btn-archive-done')?.addEventListener('click', async () => {
      const { error } = await sb
        .from('bookings')
        .update({
          status: 'lunas_selesai',
          is_archived: true
        })
        .eq('id', b.id);
      if (error) return showToast(error.message, 'error');
      showToast(
        `e-Nota ${b.queue_number} otomatis tersimpan ke arsip database keuangan (Cloud Backup Tersinkronisasi) & dapat dilihat di halaman /owner.`,
        'green'
      );
      selectedBookingId = null;
      overrideFeeDraft = null;
      overrideReasonDraft = '';
      cashReceivedDraft = '';
      qrGeneratedForBookingId = null;
      await loadAll(false, true);
    });
  }

  requireStaffLogin(['kasir', 'owner'], root, async (staff) => {
    currentStaff = staff;
    await loadAll(false, true);

    sb.channel('kasir-live')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'bookings' }, () => loadAll(true, false))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'booking_parts' }, () => loadAll(false, false))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'employees' }, () => loadAll(false, false))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'sop_announcements' }, () => loadAll(false, false))
      .subscribe();
  });
})();
