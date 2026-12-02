-- Avisos push del navegador (Web Push) para el móvil o el ordenador de administración.
create table push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users(id) on delete cascade,
  endpoint text not null unique,
  p256dh text not null,
  auth text not null,
  user_agent text,
  created_at timestamptz not null default now(),
  last_ok_at timestamptz,
  failures integer not null default 0
);
create index on push_subscriptions(user_id);
alter table push_subscriptions enable row level security;
