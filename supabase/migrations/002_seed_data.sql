-- Seed Data for The Mummy Tactical Motor

insert into public.workshop_settings (id) values (1) on conflict (id) do nothing;

insert into public.sop_announcements (title, content, category, author_name)
select * from (values
  ('Aturan Layanan Panggilan (Radius 5 KM)', 'Layanan panggilan maksimal 5 km dari Jl. Arjuna, Desa Megati. Pelanggan wajib bayar DP Rp 20.000 via QRIS sebelum mekanik berangkat.', 'SOP', 'Bli Gede (Owner)'),
  ('Kebijakan Cat Full Body & Charge Aki', 'Cat Full Body tidak tersedia untuk layanan panggilan (wajib datang ke bengkel, estimasi 1-2 minggu). Charge aki memerlukan 12-48 jam.', 'Info', 'Bli Gede (Owner)'),
  ('Kontrol Anti-Ketidaksadaran & Audit Harga', 'Mekanik wajib ketik nama jasa saat selesai. Kasir wajib verifikasi nomor WA dan isi alasan min. 10 karakter saat mengubah nominal jasa.', 'Peringatan', 'Bli Gede (Owner)')
) as v(title, content, category, author_name)
where not exists (select 1 from public.sop_announcements);

insert into public.services (slug, name, price_min, price_max, default_price, price_label, duration_label, is_call_service_available, sort_order)
values
  ('cat-full-body', 'Cat Full Body', 500000, 1000000, 750000, '500k - 1.000k', '1 - 2 minggu', false, 1),
  ('ganti-oli', 'Ganti Oli', 75000, 150000, 95000, '75k - 150k', '< 10 menit', true, 2),
  ('servis', 'Servis', 50000, 1000000, 100000, '50k - 1.000k', 'Menyesuaikan bobot servis', true, 3),
  ('charge-aki', 'Charge Aki Motor / Mobil / Truck', 50000, 200000, 75000, '50k - 200k', '12 jam - 48 jam', true, 4)
on conflict (slug) do nothing;

insert into public.inventory_items (item_code, name, category, stock, min_stock, weekly_usage_avg, buy_price, sell_price, unit)
values
  ('OLI-001', 'Oli Yamalube Matic 0.8L', 'oli', 14, 5, 12.0, 42000, 60000, 'botol'),
  ('OLI-002', 'Oli MPX2 Honda Matic 0.8L', 'oli', 4, 5, 10.0, 44000, 62000, 'botol'),
  ('OLI-003', 'Oli Motul Scooter LE 1L', 'oli', 0, 4, 6.0, 78000, 110000, 'botol'),
  ('OLI-004', 'Oli Enduro Racing 4T 1L', 'oli', 9, 4, 7.0, 45000, 65000, 'botol'),
  ('BUS-001', 'Busi NGK Standard', 'busi', 18, 5, 8.0, 15000, 25000, 'pcs'),
  ('BUS-002', 'Busi NGK Iridium IX', 'busi', 3, 4, 5.0, 65000, 95000, 'pcs'),
  ('KMP-001', 'Kampas Rem Depan Vario / Beat', 'kampas', 10, 4, 6.0, 32000, 55000, 'set'),
  ('KMP-002', 'Kampas Rem Belakang Tromol', 'kampas', 0, 4, 4.0, 28000, 48000, 'set'),
  ('CAT-001', 'Paket Cat & Pernis Samurai Paint', 'cat', 6, 3, 2.0, 140000, 220000, 'paket'),
  ('AKI-001', 'Air Zuur & Cairan Aki', 'aki', 12, 4, 5.0, 12000, 25000, 'botol'),
  ('VBL-001', 'V-Belt & Roller Set Matic', 'lainnya', 4, 5, 4.0, 95000, 145000, 'set')
on conflict (item_code) do nothing;

insert into public.employees (employee_code, name, role, job_title, phone, base_salary, attendance_status, is_busy, pin_code)
values
  ('KRY-01', 'Made Wirawan', 'mekanik', 'Mekanik Senior', '0812-XXXX-XX11', 2800000, 'Hadir', false, '1111'),
  ('KRY-02', 'Komang Adi', 'mekanik', 'Mekanik Panggilan', '0813-XXXX-XX22', 2600000, 'Hadir', false, '2222'),
  ('KRY-03', 'Putu Sari', 'kasir', 'Kasir & Frontdesk', '0819-XXXX-XX33', 2400000, 'Hadir', false, '3333'),
  ('OWN-01', 'Bli Gede', 'owner', 'Owner Bengkel', '0811-XXXX-XX00', 0, 'Hadir', false, '0000')
on conflict (employee_code) do nothing;
