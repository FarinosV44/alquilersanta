-- Reserva en dos fases: la familia solicita (sin cobro), la organización confirma antes de la fecha de decisión
-- y solo entonces se envía el enlace de pago. Una solicitud ocupa el turno igual que una reserva pagada.
alter table bookings drop constraint if exists bookings_status_check;
alter table bookings add constraint bookings_status_check
  check (status in ('requested','pending','paid','needs_review','expired','cancelled','refunded','rejected'));

alter table bookings
  add column accepted_at timestamptz,
  add column rejected_at timestamptz,
  add column checkout_attempts integer not null default 0;

-- 'request': se solicita y se confirma después (sin cobro al reservar). 'direct': se paga al reservar.
alter table campaigns
  add column booking_mode text not null default 'request' check (booking_mode in ('request','direct')),
  add column decision_date date not null default date '2026-12-15',
  add column payment_window_hours integer not null default 48 check (payment_window_hours between 1 and 240);

create index if not exists bookings_created_at_idx on bookings(created_at);

-- Pago: 'manual' (Bizum o transferencia, registrado a mano en el panel) o 'stripe' (enlace de pago con tarjeta).
alter table campaigns
  add column payment_method text not null default 'manual' check (payment_method in ('manual','stripe'));

-- Seguimiento de la pre-reserva: cuándo se confirmó a la familia (WhatsApp o email) y cómo pagó.
alter table bookings
  add column contacted_at timestamptz,
  add column payment_method text check (payment_method in ('stripe','manual','bizum','transfer'));
