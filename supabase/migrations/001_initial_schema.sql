-- The Mummy Tactical Motor - Initial Database Schema
-- Saved for reproducibility and version control

create table if not exists public.workshop_settings (
  id bigint primary key default 1,
  daily_revenue_target numeric(12,0) not null default 1500000 check (daily_revenue_target >= 0),
  workshop_name text not null default 'The Mummy Tactical Motor',
  workshop_address text not null default 'Jl. Arjuna, Desa Megati, Selemadeg Timur, Tabanan, Bali',
  workshop_lat double precision not null default -8.4988,
  workshop_lng double precision not null default 115.0556,
  max_radius_km numeric(5,2) not null default 5.00 check (max_radius_km > 0),
  whatsapp_number text not null default '6281234567890',
  sop_notes text not null default '1. Batas radius layanan panggilan maksimal 5 km dari bengkel.
2. Layanan panggilan wajib DP Rp 20.000 sebelum mekanik berangkat.
3. Layanan Cat Full Body tidak tersedia untuk panggilan.
4. Mekanik wajib mengetik nama jasa saat menyelesaikan pekerjaan (kontrol anti-ketidaksadaran).
5. Kasir wajib mengisi alasan minimal 10 karakter jika mengubah harga standar.',
  updated_at timestamptz not null default now()
);

create table if not exists public.sop_announcements (
  id bigint generated always as identity primary key,
  title text not null,
  content text not null,
  category text not null default 'SOP' check (category in ('SOP', 'Peringatan', 'Info')),
  author_name text not null default 'Owner',
  created_at timestamptz not null default now()
);

create table if not exists public.services (
  id bigint generated always as identity primary key,
  slug text unique not null,
  name text not null,
  price_min numeric(12,0) not null check (price_min >= 0),
  price_max numeric(12,0) not null check (price_max >= price_min),
  default_price numeric(12,0) not null check (default_price >= 0),
  price_label text not null,
  duration_label text not null,
  is_call_service_available boolean not null default true,
  is_active boolean not null default true,
  sort_order integer not null default 1,
  updated_at timestamptz not null default now()
);

create table if not exists public.inventory_items (
  id bigint generated always as identity primary key,
  item_code text unique not null,
  name text not null,
  category text not null check (category in ('oli', 'busi', 'kampas', 'cat', 'aki', 'lainnya')),
  stock integer not null default 0 check (stock >= 0),
  min_stock integer not null default 5 check (min_stock >= 0),
  weekly_usage_avg numeric(8,2) not null default 4.00 check (weekly_usage_avg >= 0),
  buy_price numeric(12,0) not null check (buy_price >= 0),
  sell_price numeric(12,0) not null check (sell_price >= 0),
  unit text not null default 'pcs',
  updated_at timestamptz not null default now()
);

create table if not exists public.employees (
  id bigint generated always as identity primary key,
  employee_code text unique not null,
  name text not null,
  role text not null check (role in ('owner', 'kasir', 'mekanik')),
  job_title text not null,
  phone text not null,
  base_salary numeric(12,0) not null default 0 check (base_salary >= 0),
  attendance_status text not null default 'Hadir' check (attendance_status in ('Hadir', 'Izin')),
  is_busy boolean not null default false,
  pin_code text not null default '1234',
  created_at timestamptz not null default now()
);

create table if not exists public.bookings (
  id bigint generated always as identity primary key,
  queue_number text unique not null,
  customer_name text not null,
  customer_whatsapp text not null,
  motor_type text not null,
  is_manual_motor boolean not null default false,
  service_id bigint references public.services(id) on delete set null,
  service_name text not null,
  service_notes text,
  selected_oil_item_id bigint references public.inventory_items(id) on delete set null,
  selected_oil_name text,
  service_mode text not null check (service_mode in ('Datang ke Bengkel', 'Layanan Panggilan')),
  requires_cashier_confirm boolean not null default false,
  cashier_confirmed_at timestamptz,
  arrival_confirmed_at timestamptz,
  recommended_arrival_window text,
  customer_lat double precision,
  customer_lng double precision,
  customer_address text,
  distance_km numeric(6,2),
  consent_privacy boolean not null default false,
  status text not null default 'menunggu_konfirmasi' check (
    status in (
      'menunggu_konfirmasi',
      'terkonfirmasi',
      'menunggu_dp',
      'dikerjakan',
      'selesai_mekanik',
      'lunas_selesai',
      'dibatalkan'
    )
  ),
  mechanic_id bigint references public.employees(id) on delete set null,
  mechanic_name text,
  mechanic_started_at timestamptz,
  mechanic_finished_at timestamptz,
  mechanic_confirm_service_text text,
  dp_amount numeric(12,0) not null default 0 check (dp_amount >= 0),
  dp_paid boolean not null default false,
  dp_paid_at timestamptz,
  base_service_fee numeric(12,0) not null default 0 check (base_service_fee >= 0),
  final_service_fee numeric(12,0) not null default 0 check (final_service_fee >= 0),
  parts_total numeric(12,0) not null default 0 check (parts_total >= 0),
  grand_total numeric(12,0) not null default 0 check (grand_total >= 0),
  remaining_due numeric(12,0) not null default 0 check (remaining_due >= 0),
  payment_method text check (payment_method in ('QRIS', 'CASH')),
  cash_received numeric(12,0) check (cash_received >= 0),
  cash_change numeric(12,0) check (cash_change >= 0),
  final_paid boolean not null default false,
  final_paid_at timestamptz,
  is_archived boolean not null default false,
  priority_weight integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.booking_parts (
  id bigint generated always as identity primary key,
  booking_id bigint not null references public.bookings(id) on delete cascade,
  item_id bigint not null references public.inventory_items(id) on delete restrict,
  item_name text not null,
  qty integer not null default 1 check (qty > 0),
  unit_sell_price numeric(12,0) not null check (unit_sell_price >= 0),
  subtotal numeric(12,0) not null check (subtotal >= 0),
  added_by_employee_id bigint references public.employees(id) on delete set null,
  created_at timestamptz not null default now()
);

create table if not exists public.price_override_logs (
  id bigint generated always as identity primary key,
  booking_id bigint not null references public.bookings(id) on delete cascade,
  queue_number text not null,
  original_fee numeric(12,0) not null,
  new_fee numeric(12,0) not null,
  diff_amount numeric(12,0) not null,
  reason text not null check (char_length(trim(reason)) >= 10),
  changed_by text not null default 'Kasir',
  created_at timestamptz not null default now()
);

create table if not exists public.expenses (
  id bigint generated always as identity primary key,
  expense_code text unique not null,
  expense_date date not null default current_date,
  expense_type text not null check (expense_type in ('Tambah Stok', 'Gaji Karyawan', 'Operasional Lain')),
  expense_name text not null,
  quantity integer not null default 1 check (quantity > 0),
  unit_cost numeric(12,0) not null check (unit_cost >= 0),
  total_amount numeric(12,0) not null check (total_amount >= 0),
  related_item_id bigint references public.inventory_items(id) on delete set null,
  related_employee_id bigint references public.employees(id) on delete set null,
  created_at timestamptz not null default now()
);
