-- Papá Noel en Casa — esquema inicial
-- Instantes en UTC (timestamptz). Fecha operativa de campaña en `service_days.service_date`.
-- Importes en céntimos de euro (integer). Compatible con PostgreSQL 15+ / Supabase.

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------- ajustes
create table settings (
  key text primary key,
  value jsonb not null,
  updated_at timestamptz not null default now()
);

-- ---------------------------------------------------------------- personal y sesiones
create table users (
  id uuid primary key default gen_random_uuid(),
  email text not null unique,
  name text not null,
  phone text,
  role text not null check (role in ('admin','coordinator','interpreter')),
  password_hash text not null,
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create table user_sessions (
  token_hash text primary key,
  user_id uuid not null references users(id) on delete cascade,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null
);
create index on user_sessions(user_id);

create table audit_log (
  id bigserial primary key,
  at timestamptz not null default now(),
  user_id uuid references users(id),
  action text not null,
  entity text not null,
  entity_id text,
  details jsonb not null default '{}'
);
create index on audit_log(at desc);

-- ---------------------------------------------------------------- campaña, localidades, jornadas, turnos
create table campaigns (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (slug ~ '^[a-z0-9-]+$'),
  name text not null,
  timezone text not null default 'Europe/Madrid',
  status text not null default 'draft' check (status in ('draft','active','archived')),
  sales_enabled boolean not null default false,
  online_cutoff_minutes integer not null default 120 check (online_cutoff_minutes >= 0),
  hold_minutes integer not null default 30 check (hold_minutes >= 30),
  travel_buffer_minutes integer not null default 15 check (travel_buffer_minutes >= 0),
  vat_rate_bp integer not null default 2100 check (vat_rate_bp between 0 and 10000),
  slot_minutes integer not null default 15,
  -- tramos de tarifa para generar turnos: [{"from":"20:00","to":"21:45","price_cents":6495}, ...] (hora local de inicio, inclusive)
  price_tiers jsonb not null default '[]',
  created_at timestamptz not null default now()
);

create table localities (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (slug ~ '^[a-z0-9-]+$'),
  name text not null,
  name_ca text,
  active boolean not null default true,
  postal_codes text[] not null default '{}',
  -- términos de dirección fuera de cobertura (urbanizaciones, diseminados...) — comparación sin acentos
  excluded_terms text[] not null default '{}',
  coverage_notes text,
  sort_order integer not null default 0,
  created_at timestamptz not null default now()
);

create table service_days (
  id uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references campaigns(id),
  locality_id uuid not null references localities(id),
  service_date date not null,          -- fecha comercial (24/12 aunque el turno empiece el 25 de madrugada)
  open boolean not null default true,
  created_at timestamptz not null default now(),
  unique (campaign_id, locality_id, service_date)
);

create table slots (
  id uuid primary key default gen_random_uuid(),
  service_day_id uuid not null references service_days(id),
  starts_at timestamptz not null,
  ends_at timestamptz not null check (ends_at > starts_at),
  price_cents integer not null check (price_cents > 0),
  capacity integer not null default 0 check (capacity >= 0),
  status text not null default 'open' check (status in ('open','closed','blocked')),
  block_reason text,
  created_at timestamptz not null default now(),
  unique (service_day_id, starts_at)
);
create index on slots(service_day_id, starts_at);

-- Intérprete que cubre un turno. La capacidad vendible de un turno no puede superar el nº de intérpretes que lo cubren.
create table slot_coverage (
  slot_id uuid not null references slots(id),
  user_id uuid not null references users(id),
  created_at timestamptz not null default now(),
  primary key (slot_id, user_id)
);
create index on slot_coverage(user_id);

-- ---------------------------------------------------------------- reservas
create table bookings (
  id uuid primary key default gen_random_uuid(),
  slot_id uuid not null references slots(id),
  attempt_key text not null unique,           -- clave estable por intento (doble clic / reintentos)
  lang text not null default 'es' check (lang in ('es','ca')),
  modality text not null check (modality in ('carta','secreta')),
  status text not null check (status in ('pending','paid','needs_review','expired','cancelled','refunded')),
  -- importes congelados en el momento de la retención
  price_cents integer not null,
  vat_rate_bp integer not null,
  base_cents integer not null,
  vat_cents integer not null,
  currency text not null default 'eur',
  hold_expires_at timestamptz not null,
  stripe_session_id text unique,
  stripe_payment_intent text,
  checkout_url text,
  -- datos del adulto
  adult_name text not null,
  email text not null,
  phone text not null,
  candies boolean not null default true,
  gifts_ack boolean not null,
  presence_ack boolean not null,
  terms_ack boolean not null,
  -- operación
  assigned_user_id uuid references users(id),
  gifts_status text not null default 'pending' check (gifts_status in ('pending','arranged','received')),
  visit_status text not null default 'scheduled' check (visit_status in ('scheduled','en_route','done','incident')),
  staff_notes text,
  review_reason text,
  paid_at timestamptz,
  cancelled_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index on bookings(slot_id, status);
create index on bookings(status, hold_expires_at);
-- Un intérprete no puede tener dos visitas activas en el mismo turno
create unique index bookings_one_visit_per_interpreter_slot on bookings(slot_id, assigned_user_id)
  where assigned_user_id is not null and status in ('paid','needs_review');

-- Domicilio y personalización: separados de los datos de la compra y nunca enviados a Stripe ni a analítica
create table booking_private (
  booking_id uuid primary key references bookings(id) on delete cascade,
  street text not null,
  street_number text not null,
  floor_door text,
  postal_code text not null,
  municipality text not null,
  access_notes text,
  children_first_names text,
  positive_notes text,
  message text,
  purge_after timestamptz
);

-- Datos fiscales, solo si la familia pide factura completa
create table booking_fiscal (
  booking_id uuid primary key references bookings(id) on delete cascade,
  tax_id text not null,
  legal_name text not null,
  address text not null,
  requested_at timestamptz not null default now(),
  processed_at timestamptz
);

-- Cartas: subida previa al pago (upload_key) y vinculación al crear la reserva
create table letter_files (
  id uuid primary key default gen_random_uuid(),
  booking_id uuid references bookings(id) on delete cascade,
  upload_key_hash text not null,
  storage_key text not null unique,
  mime text not null,
  bytes integer not null,
  width integer,
  height integer,
  created_at timestamptz not null default now()
);
create index on letter_files(booking_id);

-- ---------------------------------------------------------------- pagos
create table stripe_events (
  id text primary key,
  type text not null,
  received_at timestamptz not null default now(),
  processed_at timestamptz,
  result text
);

-- Pasarela simulada (solo PAYMENTS_MODE=simulated): reproduce el contrato de Checkout para desarrollo y pruebas
create table sim_checkout_sessions (
  id text primary key,
  idempotency_key text not null unique,
  booking_id uuid not null,
  amount_total integer not null,
  currency text not null,
  status text not null check (status in ('open','complete','expired')),
  payment_status text not null check (payment_status in ('unpaid','paid')),
  payment_intent text,
  expires_at timestamptz not null,
  refunded boolean not null default false,
  created_at timestamptz not null default now()
);

create table alerts (
  id bigserial primary key,
  at timestamptz not null default now(),
  level text not null check (level in ('info','warning','critical')),
  code text not null,
  booking_id uuid,
  message text not null,
  resolved_at timestamptz
);

-- ---------------------------------------------------------------- facturación propia
create table invoice_series (
  series text primary key,
  next_number integer not null default 1
);

create table invoices (
  id uuid primary key default gen_random_uuid(),
  booking_id uuid not null references bookings(id),
  kind text not null check (kind in ('simplified','full','corrective')),
  series text not null,
  number integer not null,
  code text not null unique,
  issued_at timestamptz not null default now(),
  rectifies_invoice_id uuid references invoices(id),
  data jsonb not null,          -- instantánea inmutable de emisor, destinatario, conceptos e importes
  unique (series, number)
);
-- Una sola factura ordinaria (simplificada o canje completo vigente) por reserva
create unique index invoices_one_simplified_per_booking on invoices(booking_id) where kind = 'simplified';
create unique index invoices_one_corrective_per_booking on invoices(booking_id) where kind = 'corrective';

-- ---------------------------------------------------------------- emails
create table email_outbox (
  id uuid primary key default gen_random_uuid(),
  booking_id uuid references bookings(id),
  kind text not null,
  to_email text not null,
  subject text not null,
  html text not null,
  text_body text not null,
  status text not null default 'queued' check (status in ('queued','sent','failed')),
  error text,
  created_at timestamptz not null default now(),
  sent_at timestamptz,
  unique (booking_id, kind)
);
