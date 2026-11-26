// /bayar page — Mobile-first (iPhone 12 Pro 390px)
(async function () {
  const { sb, escapeHtml, formatRupiah, showToast } = window.MTM;
  const root = document.getElementById('bayar-root');

  const params = new URLSearchParams(window.location.search);
  let bookingId = params.get('id') || localStorage.getItem('mtm_active_booking_id');
  let payType = params.get('type') || 'auto'; // 'dp' | 'final' | 'auto'

  async function renderPaymentView() {
    root.innerHTML = `<div class="card"><div class="row-wrap"><div class="spinner"></div><span class="text-sm text-muted">Memuat tagihan pembayaran...</span></div></div>`;

    if (!bookingId) {
      // Show list of bookings awaiting DP or final payment so user can pick if opened directly
      const { data: pending } = await sb
        .from('bookings')
        .select('*')
        .or('status.eq.menunggu_dp,status.eq.selesai_mekanik')
        .order('created_at', { ascending: false })
        .limit(10);

      if (!pending || pending.length === 0) {
        root.innerHTML = `
          <div class="card stack-md" style="text-align:center;">
            <h1 class="card-title">Tidak Ada Tagihan Aktif</h1>
            <p class="card-subtitle">Belum ada tagihan DP atau pelunasan yang menunggu pembayaran saat ini.</p>
            <a href="/booking/" class="btn btn-primary btn-block">Kembali ke Halaman Booking</a>
          </div>
        `;
        return;
      }

      root.innerHTML = `
        <div class="card stack-md">
          <div>
            <p class="section-label">Pilih Tagihan</p>
            <h1 class="card-title">Tagihan Menunggu Pembayaran</h1>
          </div>
          <div class="stack-sm">
            ${pending
              .map((b) => {
                const isDp = b.status === 'menunggu_dp' && !b.dp_paid;
                const amt = isDp ? 20000 : b.remaining_due;
                const t = isDp ? 'dp' : 'final';
                return `
                  <a href="/bayar/?id=${b.id}&type=${t}" class="card-sm" style="border:1px solid var(--border);display:flex;justify-content:space-between;align-items:center;">
                    <div>
                      <div class="mono text-xs fw-bold">${escapeHtml(b.queue_number)}</div>
                      <div class="fw-bold text-sm">${escapeHtml(b.customer_name)}</div>
                      <div class="text-xs text-muted">${isDp ? 'Uang Muka Layanan Panggilan' : 'Pembayaran Akhir Servis'}</div>
                    </div>
                    <div class="mono fw-bold text-sm">${formatRupiah(amt)}</div>
                  </a>
                `;
              })
              .join('')}
          </div>
        </div>
      `;
      return;
    }

    const { data: b, error } = await sb.from('bookings').select('*').eq('id', bookingId).maybeSingle();
    if (error || !b) {
      root.innerHTML = `<div class="card"><div class="alert alert-red">Data transaksi tidak ditemukan.</div></div>`;
      return;
    }

    if (payType === 'auto') {
      payType = b.service_mode === 'Layanan Panggilan' && !b.dp_paid ? 'dp' : 'final';
    }

    const isDp = payType === 'dp';
    const alreadyPaid = isDp ? b.dp_paid : b.final_paid;
    const amountToPay = isDp ? Number(b.dp_amount || 20000) : Number(b.remaining_due || 0);
    const titleText = isDp
      ? 'Uang Muka Layanan Panggilan'
      : 'Pelunasan Akhir Servis & Suku Cadang';

    if (alreadyPaid) {
      root.innerHTML = `
        <div class="card stack-md" style="text-align:center;padding:24px 18px;">
          <span class="badge badge-green" style="margin:0 auto;">LUNAS / BERHASIL</span>
          <h1 class="page-title" style="font-size:1.3rem;">Pembayaran Berhasil</h1>
          <p class="page-desc">${escapeHtml(titleText)} sebesar <strong class="mono">${formatRupiah(amountToPay)}</strong> telah diterima.</p>

          <div class="stack-sm" style="background:var(--surface-soft);border:1px solid var(--border);border-radius:12px;padding:14px;text-align:left;font-size:0.84rem;">
            <div class="row-between"><span class="text-muted">Dibayar ke</span><span class="fw-bold">The Mummy Tactical Bengkel Official</span></div>
            <div class="row-between"><span class="text-muted">No. Antrean</span><span class="mono fw-bold">${escapeHtml(b.queue_number)}</span></div>
            <div class="row-between"><span class="text-muted">Pelanggan</span><span class="fw-bold">${escapeHtml(b.customer_name)}</span></div>
          </div>

          <a href="/booking/" class="btn btn-primary btn-block">Kembali ke Monitor Antrean</a>
        </div>
      `;
      return;
    }

    root.innerHTML = `
      <div class="card stack-md" style="padding:22px 18px;">
        <div class="row-between">
          <span class="badge badge-amber">Menunggu Pembayaran</span>
          <span class="mono text-xs text-muted">QRIS SIMULASI</span>
        </div>

        <div>
          <p class="section-label" style="margin-bottom:2px;">Informasi Pembayaran</p>
          <h1 class="card-title" style="font-size:1.15rem;">${escapeHtml(titleText)}</h1>
        </div>

        <div style="background:var(--accent);color:#fff;border-radius:14px;padding:18px;text-align:center;">
          <div class="text-xs" style="opacity:0.8;">Nominal yang Harus Dibayar</div>
          <div class="mono" style="font-size:1.8rem;font-weight:800;margin-top:4px;">${formatRupiah(amountToPay)}</div>
        </div>

        <div class="stack-sm" style="background:var(--surface-soft);border:1px solid var(--border);border-radius:12px;padding:14px;font-size:0.84rem;">
          <div class="row-between"><span class="text-muted">Dibayar ke</span><span class="fw-bold">The Mummy Tactical Bengkel Official</span></div>
          <div class="row-between"><span class="text-muted">No. Antrean</span><span class="mono fw-bold">${escapeHtml(b.queue_number)}</span></div>
          <div class="row-between"><span class="text-muted">Pelanggan</span><span class="fw-bold">${escapeHtml(b.customer_name)}</span></div>
          <div class="row-between"><span class="text-muted">Layanan</span><span class="fw-bold">${escapeHtml(b.service_name)}</span></div>
          ${
            !isDp
              ? `
            <div style="height:1px;background:var(--border);"></div>
            <div class="row-between"><span class="text-muted">Biaya Jasa</span><span class="mono">${formatRupiah(b.final_service_fee)}</span></div>
            <div class="row-between"><span class="text-muted">Suku Cadang</span><span class="mono">${formatRupiah(b.parts_total)}</span></div>
            ${b.dp_paid ? `<div class="row-between" style="color:var(--green);"><span>Potongan DP (Sudah Dibayar)</span><span class="mono">-${formatRupiah(b.dp_amount)}</span></div>` : ''}
          `
              : ''
          }
        </div>

        <button id="btn-confirm-pay" class="btn btn-green btn-block">Bayar Sekarang (${formatRupiah(amountToPay)})</button>
      </div>
    `;

    document.getElementById('btn-confirm-pay').addEventListener('click', async (ev) => {
      const btn = ev.currentTarget;
      btn.disabled = true;
      btn.textContent = 'Memproses Pembayaran...';

      const nowIso = new Date().toISOString();
      let updatePayload = {};
      if (isDp) {
        updatePayload = {
          dp_paid: true,
          dp_paid_at: nowIso,
          status: b.mechanic_id ? 'dikerjakan' : 'menunggu_dp'
        };
      } else {
        updatePayload = {
          final_paid: true,
          final_paid_at: nowIso,
          payment_method: 'QRIS'
        };
      }

      const { error: upErr } = await sb.from('bookings').update(updatePayload).eq('id', b.id);
      if (upErr) {
        showToast('Gagal memproses pembayaran: ' + upErr.message, 'error');
        btn.disabled = false;
        btn.textContent = `Bayar Sekarang (${formatRupiah(amountToPay)})`;
        return;
      }

      if (isDp && b.mechanic_id) {
        await sb.from('employees').update({ is_busy: true }).eq('id', b.mechanic_id);
      }

      showToast('Pembayaran berhasil dikonfirmasi ke database!', 'green');
      await renderPaymentView();
    });
  }

  await renderPaymentView();
})();
