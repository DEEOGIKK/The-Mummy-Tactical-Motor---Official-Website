// /home page — Mobile-first (iPhone 12 Pro 390px)
(async function () {
  const { sb, cfg, escapeHtml, isWorkshopOpenWita, toWaLink } = window.MTM;
  const root = document.getElementById('home-root');

  root.innerHTML = `<div class="card"><div class="row-wrap"><div class="spinner"></div><span class="text-sm text-muted">Memuat informasi bengkel...</span></div></div>`;

  const [{ data: settings }, { data: services }] = await Promise.all([
    sb.from('workshop_settings').select('*').eq('id', 1).maybeSingle(),
    sb.from('services').select('*').eq('is_active', true).order('sort_order', { ascending: true })
  ]);

  const ws = settings || {
    workshop_name: cfg.DEFAULT_WORKSHOP.name,
    workshop_address: 'Jl. Arjuna, Desa Megati, Selemadeg Timur',
    workshop_lat: cfg.DEFAULT_WORKSHOP.lat,
    workshop_lng: cfg.DEFAULT_WORKSHOP.lng,
    whatsapp_number: cfg.DEFAULT_WORKSHOP.whatsapp
  };

  const activeBookingId = localStorage.getItem('mtm_active_booking_id');

  function renderHome(wsData, servicesData) {
    const openNow = isWorkshopOpenWita();
    const waHref = toWaLink(
      wsData.whatsapp_number,
      'Halo Admin The Mummy Tactical Motor, saya ingin konsultasi mengenai servis motor.'
    );
    const mapsHref = `https://www.google.com/maps/search/?api=1&query=${wsData.workshop_lat},${wsData.workshop_lng}`;

    root.innerHTML = `
      <section class="card stack-md" style="padding:22px 18px;">
        <div class="row-between">
          <span class="badge ${openNow ? 'badge-green' : 'badge-amber'}">
            <span class="live-dot" style="background:${openNow ? '#15803D' : '#B45309'};"></span>
            ${openNow ? 'Sedang Buka' : 'Di Luar Jam Operasional'}
          </span>
          <span class="mono text-xs text-muted">WITA</span>
        </div>

        <div>
          <h1 class="page-title">${escapeHtml(wsData.workshop_name)}</h1>
          <p class="page-desc" style="font-size:0.96rem;color:var(--text);font-weight:500;margin-top:6px;">
            Servis motor, tanpa antre lama.
          </p>
        </div>

        <div class="stack-sm" style="background:var(--surface-soft);border:1px solid var(--border);border-radius:12px;padding:14px;">
          <div class="row-between">
            <span class="text-xs text-muted">Jam Operasional</span>
            <span class="text-sm fw-bold">Buka 08.00 – 17.00 WITA</span>
          </div>
          <div style="height:1px;background:var(--border);"></div>
          <div class="stack-sm" style="gap:3px;">
            <span class="text-xs text-muted">Lokasi Bengkel</span>
            <a href="${mapsHref}" target="_blank" rel="noopener" class="text-sm fw-bold" style="text-decoration:underline;text-underline-offset:3px;">
              Jl. Arjuna, Desa Megati, Selemadeg Timur ↗
            </a>
          </div>
        </div>

        <div class="stack-sm">
          <a href="/booking/" class="btn btn-primary btn-block">Booking Sekarang</a>
          <a href="${waHref}" target="_blank" rel="noopener" class="btn btn-secondary btn-block">Konsultasi via WhatsApp</a>
          ${
            activeBookingId
              ? `<a href="/booking/" class="btn btn-sm btn-secondary btn-block" style="border-style:dashed;">Lihat Status Antrean Aktif Saya →</a>`
              : ''
          }
        </div>
      </section>

      <section class="card stack-sm">
        <div class="row-between">
          <div>
            <p class="section-label" style="margin-bottom:2px;">Daftar Layanan</p>
            <h2 class="card-title">Estimasi Harga &amp; Durasi</h2>
          </div>
          <a href="/booking/" class="text-xs fw-bold" style="color:var(--accent);">Pilih →</a>
        </div>

        <div class="stack-sm">
          ${(servicesData || [])
            .map(
              (s) => `
            <div class="card-sm" style="border:1px solid var(--border);background:var(--surface-soft);display:flex;justify-content:space-between;align-items:center;gap:10px;">
              <div>
                <div class="fw-bold text-sm">${escapeHtml(s.name)}</div>
                <div class="text-xs text-muted">${escapeHtml(s.duration_label)}</div>
              </div>
              <div style="text-align:right;">
                <div class="mono text-xs fw-bold">${escapeHtml(s.price_label)}</div>
                <span class="badge ${s.is_call_service_available ? 'badge-green' : 'badge-neutral'}" style="margin-top:4px;font-size:0.68rem;">
                  ${s.is_call_service_available ? 'Panggilan Tersedia' : 'Bengkel Only'}
                </span>
              </div>
            </div>
          `
            )
            .join('')}
        </div>
      </section>

      <footer style="padding:10px 4px 24px;text-align:center;">
        <p class="text-xs text-muted" style="margin:0 0 8px;">Portal Operasional Internal</p>
        <div class="row-wrap" style="justify-content:center;">
          <a href="/mekanik/" class="nav-pill" style="background:var(--surface);border-color:var(--border);">Mekanik</a>
          <a href="/kasir/" class="nav-pill" style="background:var(--surface);border-color:var(--border);">Kasir</a>
          <a href="/owner/" class="nav-pill" style="background:var(--surface);border-color:var(--border);">Owner</a>
        </div>
      </footer>
    `;
  }

  renderHome(ws, services);

  sb.channel('home-services-live')
    .on('postgres_changes', { event: '*', schema: 'public', table: 'services' }, async () => {
      const { data: freshServices } = await sb
        .from('services')
        .select('*')
        .eq('is_active', true)
        .order('sort_order', { ascending: true });
      renderHome(ws, freshServices || []);
    })
    .subscribe();
})();
