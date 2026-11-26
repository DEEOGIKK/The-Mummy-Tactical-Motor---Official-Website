// /mekanik page — Mobile-first (iPhone 12 Pro 390px)
// Smooth Realtime updates (no blind refresh), persistent panel states, and part deletion
(async function () {
  const {
    sb,
    escapeHtml,
    formatRupiah,
    showToast,
    requireStaffLogin,
    clearStaffSession
  } = window.MTM;

  const root = document.getElementById('mekanik-root');
  const clockEl = document.getElementById('mekanik-clock');
  const switchBtn = document.getElementById('btn-switch-mekanik');

  function updateClock() {
    const now = new Date();
    const str = now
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
  updateClock();
  setInterval(updateClock, 1000);

  switchBtn.addEventListener('click', () => {
    clearStaffSession();
    window.location.reload();
  });

  let currentStaff = null;
  let activeTask = null;
  let taskParts = [];
  let availableStock = [];
  let sopData = { notes: '', announcements: [] };
  let timerInterval = null;
  let lastSignature = '';

  // UI state preserved across realtime updates
  let detailsOpen = true;
  let stockPanelOpen = false;
  let sopOpen = false;
  let finishModalOpen = false;
  let draftPartId = '';
  let draftPartQty = '1';

  function clearTimer() {
    if (timerInterval) {
      clearInterval(timerInterval);
      timerInterval = null;
    }
  }

  function formatElapsed(fromIso) {
    if (!fromIso) return '00:00:00';
    const sec = Math.max(0, Math.floor((Date.now() - new Date(fromIso).getTime()) / 1000));
    const h = String(Math.floor(sec / 3600)).padStart(2, '0');
    const m = String(Math.floor((sec % 3600) / 60)).padStart(2, '0');
    const s = String(sec % 60).padStart(2, '0');
    return `${h}:${m}:${s}`;
  }

  async function loadData(forceRender = false) {
    if (!currentStaff) return;

    const [
      { data: tasks },
      { data: stock },
      { data: settings },
      { data: announcements }
    ] = await Promise.all([
      sb
        .from('bookings')
        .select('*')
        .eq('mechanic_id', currentStaff.id)
        .eq('status', 'dikerjakan')
        .order('priority_weight', { ascending: false })
        .order('created_at', { ascending: true })
        .limit(1),
      sb
        .from('inventory_items')
        .select('*')
        .gt('stock', 0)
        .order('name', { ascending: true }),
      sb.from('workshop_settings').select('sop_notes').eq('id', 1).maybeSingle(),
      sb.from('sop_announcements').select('*').order('created_at', { ascending: false }).limit(3)
    ]);

    const nextTask = tasks && tasks.length > 0 ? tasks[0] : null;
    const nextStock = stock || [];
    const nextSop = {
      notes: settings?.sop_notes || '',
      announcements: announcements || []
    };

    let nextParts = [];
    if (nextTask) {
      const { data: parts } = await sb
        .from('booking_parts')
        .select('*')
        .eq('booking_id', nextTask.id)
        .order('created_at', { ascending: true });
      nextParts = parts || [];
    }

    const prevTaskId = activeTask?.id;
    const signature = JSON.stringify({ nextTask, nextParts, nextStock, nextSop });
    if (!forceRender && signature === lastSignature) {
      return; // Nothing changed: do NOT touch the DOM!
    }
    lastSignature = signature;

    activeTask = nextTask;
    availableStock = nextStock;
    sopData = nextSop;
    taskParts = nextParts;

    if (!activeTask) {
      stockPanelOpen = false;
      finishModalOpen = false;
      draftPartId = '';
      draftPartQty = '1';
    } else if (prevTaskId && prevTaskId !== activeTask.id) {
      stockPanelOpen = false;
      finishModalOpen = false;
      draftPartId = '';
      draftPartQty = '1';
    }

    render();
  }

  function render() {
    clearTimer();
    const greeting = `Hai ${currentStaff.name.split(' ')[0]}!`;

    const sopHtml = `
      <details id="sop-details" class="card card-sm" ${sopOpen ? 'open' : ''}>
        <summary style="cursor:pointer;font-weight:700;font-size:0.86rem;list-style:none;display:flex;justify-content:space-between;align-items:center;">
          <span>📋 Catatan SOP &amp; Instruksi Owner</span>
          <span class="badge badge-neutral">${sopData.announcements.length} Info</span>
        </summary>
        <div class="stack-sm" style="margin-top:10px;font-size:0.8rem;">
          ${sopData.announcements
            .map(
              (a) => `
            <div style="padding:8px 10px;border:1px solid var(--border);border-radius:8px;background:var(--surface-soft);">
              <div class="fw-bold">${escapeHtml(a.title)}</div>
              <div class="text-muted">${escapeHtml(a.content)}</div>
            </div>
          `
            )
            .join('')}
          ${
            sopData.notes
              ? `<div class="text-xs text-muted" style="white-space:pre-line;padding-top:4px;">${escapeHtml(sopData.notes)}</div>`
              : ''
          }
        </div>
      </details>
    `;

    if (!activeTask) {
      root.innerHTML = `
        <section class="card">
          <div class="row-between">
            <div>
              <p class="section-label" style="margin-bottom:2px;">${escapeHtml(currentStaff.job_title)}</p>
              <h1 class="page-title">${escapeHtml(greeting)}</h1>
            </div>
            <span class="badge badge-green">Siap Tugas</span>
          </div>
          <p class="page-desc" style="margin-top:6px;">Belum ada motor yang ditugaskan ke Anda saat ini. Kartu akan muncul otomatis saat kasir memilih Anda.</p>
        </section>
        ${sopHtml}
      `;
      document.getElementById('sop-details')?.addEventListener('toggle', (e) => {
        sopOpen = e.target.open;
      });
      return;
    }

    const b = activeTask;
    const isWorking = Boolean(b.mechanic_started_at);
    const waitStart = b.arrival_confirmed_at || b.dp_paid_at || b.created_at;
    const partsTotal = taskParts.reduce((sum, p) => sum + Number(p.subtotal || 0), 0);
    const estTotal = Number(b.final_service_fee || b.base_service_fee || 0) + partsTotal;

    root.innerHTML = `
      <section class="card card-sm">
        <div class="row-between">
          <div>
            <p class="section-label" style="margin-bottom:2px;">${escapeHtml(currentStaff.job_title)}</p>
            <h1 class="page-title" style="font-size:1.3rem;">${escapeHtml(greeting)}</h1>
          </div>
          <span class="badge ${isWorking ? 'badge-dark' : 'badge-amber'}">
            ${isWorking ? 'Sedang Dikerjakan' : 'Siap Dimulai'}
          </span>
        </div>
      </section>

      <!-- Single Active Job Card -->
      <section class="card stack-md" style="border:1.5px solid var(--accent);">
        <div class="row-between">
          <div>
            <span class="mono text-xs text-muted">${escapeHtml(b.queue_number)}</span>
            <h2 class="card-title" style="font-size:1.15rem;margin-top:2px;">${escapeHtml(b.customer_name)}</h2>
          </div>
          <span class="badge ${b.service_mode === 'Layanan Panggilan' ? 'badge-amber' : 'badge-neutral'}">
            ${escapeHtml(b.service_mode)}
          </span>
        </div>

        <div class="stack-sm" style="background:var(--surface-soft);border:1px solid var(--border);border-radius:12px;padding:12px;font-size:0.86rem;">
          <div class="row-between"><span class="text-muted">Jenis Jasa</span><span class="fw-bold">${escapeHtml(b.service_name)}</span></div>
          ${b.service_notes ? `<div class="row-between"><span class="text-muted">Keterangan</span><span class="fw-bold">${escapeHtml(b.service_notes)}</span></div>` : ''}
          ${b.selected_oil_name ? `<div class="row-between"><span class="text-muted">Oli Dipilih</span><span class="fw-bold">${escapeHtml(b.selected_oil_name)}</span></div>` : ''}
          <div class="row-between"><span class="text-muted">Motor</span><span class="fw-bold">${escapeHtml(b.motor_type)}</span></div>
          <div class="row-between">
            <span class="text-muted">Waktu Menunggu</span>
            <span id="mekanik-wait-timer" class="mono fw-bold" style="color:var(--amber);">${formatElapsed(waitStart)}</span>
          </div>
        </div>

        <button type="button" id="btn-toggle-details" class="btn btn-sm btn-secondary btn-block">
          ${detailsOpen ? 'Tutup Detail Pekerjaan ▲' : 'Buka Detail Pekerjaan ▼'}
        </button>

        <div id="mekanik-details" class="stack-md ${detailsOpen ? '' : 'hidden'}">
          ${
            !isWorking
              ? `<button type="button" id="btn-start-work" class="btn btn-primary btn-block">▶ Mulai Kerjakan</button>`
              : `<button type="button" id="btn-finish-work" class="btn btn-green btn-block">✓ Selesaikan Pekerjaan</button>`
          }

          <button type="button" id="btn-toggle-stock" class="btn btn-secondary btn-block">
            📦 ${stockPanelOpen ? 'Tutup Pengambilan Stok' : 'Ajukan Pengambilan Stok'} ${taskParts.length > 0 ? `(${taskParts.length} item)` : ''}
          </button>

          <div id="stock-panel" class="stack-sm ${stockPanelOpen ? '' : 'hidden'}" style="padding:12px;border:1px solid var(--border);border-radius:12px;background:var(--surface-soft);">
            <div class="fw-bold text-sm">Ambil Suku Cadang / Oli dari Gudang</div>
            <p class="text-xs text-muted" style="margin:0;">Hanya barang dengan stok &gt; 0 yang tampil. Item yang dihapus akan mengembalikan stok gudang otomatis.</p>

            <form id="add-part-form" class="form-stack" style="gap:10px;">
              <div class="field">
                <label for="part-select">Pilih Barang (Tersedia)</label>
                <select id="part-select" class="select" required>
                  <option value="">-- Pilih Barang --</option>
                  ${availableStock
                    .map(
                      (item) =>
                        `<option value="${item.id}" ${String(item.id) === String(draftPartId) ? 'selected' : ''}>${escapeHtml(item.name)} — ${formatRupiah(item.sell_price)} (Stok: ${item.stock} ${escapeHtml(item.unit)})</option>`
                    )
                    .join('')}
                </select>
              </div>
              <div class="field">
                <label for="part-qty">Jumlah</label>
                <input id="part-qty" class="input mono" type="number" min="1" value="${escapeHtml(draftPartQty)}" required />
              </div>
              <button type="submit" id="btn-submit-part" class="btn btn-amber btn-sm btn-block">+ Tambah ke Tagihan Pelanggan</button>
            </form>

            ${
              taskParts.length > 0
                ? `
              <div class="table-wrap" style="margin-top:6px;">
                <table class="data-table">
                  <thead>
                    <tr>
                      <th>Barang</th>
                      <th>Qty</th>
                      <th>Subtotal</th>
                      <th>Aksi</th>
                    </tr>
                  </thead>
                  <tbody>
                    ${taskParts
                      .map(
                        (p) => `
                      <tr>
                        <td>${escapeHtml(p.item_name)}</td>
                        <td class="mono">${p.qty}</td>
                        <td class="mono">${formatRupiah(p.subtotal)}</td>
                        <td>
                          <button type="button" class="btn btn-danger btn-sm" style="min-height:30px;padding:4px 8px;font-size:0.75rem;" data-remove-part="${p.id}">Hapus</button>
                        </td>
                      </tr>
                    `
                      )
                      .join('')}
                  </tbody>
                </table>
              </div>
            `
                : ''
            }

            <div class="stack-sm" style="border-top:1px solid var(--border);padding-top:8px;font-size:0.84rem;">
              <div class="row-between"><span class="text-muted">Harga Jasa Standar</span><span class="mono">${formatRupiah(b.final_service_fee)}</span></div>
              <div class="row-between"><span class="text-muted">Total Suku Cadang</span><span class="mono">${formatRupiah(partsTotal)}</span></div>
              <div class="row-between fw-bold"><span>Estimasi Total Biaya</span><span class="mono">${formatRupiah(estTotal)}</span></div>
            </div>
          </div>
        </div>
      </section>

      ${sopHtml}

      <!-- Modal Konfirmasi Anti-Ketidaksadaran (Ketik Nama Jasa) -->
      <div id="finish-modal" class="modal-backdrop ${finishModalOpen ? '' : 'hidden'}">
        <div class="modal-card stack-md">
          <div>
            <p class="section-label">Kontrol Keamanan &amp; Kesadaran</p>
            <h3 class="card-title">Konfirmasi Penyelesaian Jasa</h3>
            <p class="card-subtitle">Ketik nama jasa yang dikerjakan (<strong class="mono">${escapeHtml(b.service_name)}</strong>) untuk memastikan pekerjaan sesuai.</p>
          </div>
          <form id="finish-confirm-form" class="form-stack">
            <div class="field">
              <label for="confirm-service-input">Nama Jasa *</label>
              <input id="confirm-service-input" class="input" type="text" placeholder="Ketik: ${escapeHtml(b.service_name)}" required />
            </div>
            <div id="finish-error" class="alert alert-red hidden"></div>
            <div class="row-between">
              <button type="button" id="btn-cancel-finish" class="btn btn-secondary">Batal</button>
              <button type="submit" class="btn btn-green">Konfirmasi Selesai</button>
            </div>
          </form>
        </div>
      </div>
    `;

    // Pure text update on timer — never touches DOM structure
    timerInterval = setInterval(() => {
      const tEl = document.getElementById('mekanik-wait-timer');
      if (tEl) tEl.textContent = formatElapsed(waitStart);
    }, 1000);

    document.getElementById('sop-details')?.addEventListener('toggle', (e) => {
      sopOpen = e.target.open;
    });

    document.getElementById('btn-toggle-details').addEventListener('click', () => {
      detailsOpen = !detailsOpen;
      document.getElementById('mekanik-details').classList.toggle('hidden', !detailsOpen);
      document.getElementById('btn-toggle-details').textContent = detailsOpen
        ? 'Tutup Detail Pekerjaan ▲'
        : 'Buka Detail Pekerjaan ▼';
    });

    document.getElementById('btn-toggle-stock').addEventListener('click', () => {
      stockPanelOpen = !stockPanelOpen;
      document.getElementById('stock-panel').classList.toggle('hidden', !stockPanelOpen);
      document.getElementById('btn-toggle-stock').textContent = `📦 ${
        stockPanelOpen ? 'Tutup Pengambilan Stok' : 'Ajukan Pengambilan Stok'
      }${taskParts.length > 0 ? ` (${taskParts.length} item)` : ''}`;
    });

    document.getElementById('part-select')?.addEventListener('change', (e) => {
      draftPartId = e.target.value;
    });
    document.getElementById('part-qty')?.addEventListener('input', (e) => {
      draftPartQty = e.target.value;
    });

    document.getElementById('btn-start-work')?.addEventListener('click', async () => {
      const { error } = await sb
        .from('bookings')
        .update({ mechanic_started_at: new Date().toISOString() })
        .eq('id', b.id);
      if (error) {
        showToast('Gagal memulai pekerjaan: ' + error.message, 'error');
        return;
      }
      showToast('Pekerjaan dimulai! Timer aktif.', 'green');
      await loadData(true);
    });

    document.getElementById('add-part-form')?.addEventListener('submit', async (ev) => {
      ev.preventDefault();
      const itemId = Number(document.getElementById('part-select').value);
      const qty = Number(document.getElementById('part-qty').value);
      if (!itemId || qty <= 0) return;

      const submitBtn = document.getElementById('btn-submit-part');
      submitBtn.disabled = true;
      submitBtn.textContent = 'Menambahkan...';

      const { error } = await sb.rpc('mechanic_add_part', {
        p_booking_id: b.id,
        p_item_id: itemId,
        p_qty: qty,
        p_employee_id: currentStaff.id
      });

      if (error) {
        showToast(error.message, 'error');
        submitBtn.disabled = false;
        submitBtn.textContent = '+ Tambah ke Tagihan Pelanggan';
        return;
      }
      draftPartId = '';
      draftPartQty = '1';
      stockPanelOpen = true;
      showToast('Pengambilan stok berhasil ditambahkan ke tagihan.', 'green');
      await loadData(true);
    });

    document.querySelectorAll('[data-remove-part]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const partId = Number(btn.dataset.removePart);
        btn.disabled = true;
        btn.textContent = '...';
        const { error } = await sb.rpc('mechanic_remove_part', {
          p_booking_part_id: partId
        });
        if (error) {
          showToast(error.message, 'error');
          btn.disabled = false;
          btn.textContent = 'Hapus';
          return;
        }
        stockPanelOpen = true;
        showToast('Stok dihapus dari tagihan & dikembalikan ke gudang.', 'green');
        await loadData(true);
      });
    });

    const modal = document.getElementById('finish-modal');
    document.getElementById('btn-finish-work')?.addEventListener('click', () => {
      finishModalOpen = true;
      modal.classList.remove('hidden');
      document.getElementById('confirm-service-input').focus();
    });

    document.getElementById('btn-cancel-finish')?.addEventListener('click', () => {
      finishModalOpen = false;
      modal.classList.add('hidden');
    });

    document.getElementById('finish-confirm-form')?.addEventListener('submit', async (ev) => {
      ev.preventDefault();
      const typed = document.getElementById('confirm-service-input').value.trim();
      const errBox = document.getElementById('finish-error');
      if (typed.toLowerCase() !== b.service_name.trim().toLowerCase()) {
        errBox.textContent = `Nama jasa harus sesuai: "${b.service_name}"`;
        errBox.classList.remove('hidden');
        return;
      }

      const { error: updErr } = await sb
        .from('bookings')
        .update({
          status: 'selesai_mekanik',
          mechanic_finished_at: new Date().toISOString(),
          mechanic_confirm_service_text: typed
        })
        .eq('id', b.id);

      if (updErr) {
        errBox.textContent = updErr.message;
        errBox.classList.remove('hidden');
        return;
      }

      await sb.from('employees').update({ is_busy: false }).eq('id', currentStaff.id);
      finishModalOpen = false;
      modal.classList.add('hidden');
      showToast('Pekerjaan selesai & diteruskan ke kasir!', 'green');
      await loadData(true);
    });
  }

  requireStaffLogin(['mekanik', 'owner'], root, async (staff) => {
    currentStaff = staff;
    await loadData(true);

    sb.channel('mekanik-live')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'bookings' }, () => loadData(false))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'booking_parts' }, () => loadData(false))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'inventory_items' }, () => loadData(false))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'sop_announcements' }, () => loadData(false))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'workshop_settings' }, () => loadData(false))
      .subscribe();
  });
})();
