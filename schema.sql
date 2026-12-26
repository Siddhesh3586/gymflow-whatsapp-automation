-- GymFlow Phase 2 — Supabase schema
-- Run in Supabase SQL Editor. The worker uses the service-role key
-- (server-side only); RLS stays on with no public policies, so the
-- anon/publishable key can read nothing.

create table if not exists public.gymflow_members (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  phone text,                              -- WhatsApp number, digits with country code
  plan text not null default 'monthly'
    check (plan in ('monthly', 'quarterly', 'yearly')),
  fees integer not null default 1000,      -- INR, snapshot of plan price
  joined date not null default current_date,
  expiry date not null,
  created_at timestamptz not null default now()
);

create table if not exists public.gymflow_payments (
  id uuid primary key default gen_random_uuid(),
  member_id uuid not null references public.gymflow_members(id) on delete cascade,
  amount integer not null,                 -- INR
  method text not null default 'cash'
    check (method in ('cash', 'online')),
  plan text not null default 'monthly',
  date date not null default current_date,
  created_at timestamptz not null default now()
);

create table if not exists public.gymflow_reminders (
  id uuid primary key default gen_random_uuid(),
  member_id uuid not null references public.gymflow_members(id) on delete cascade,
  days_before integer not null check (days_before in (7, 3, 1)),
  sent_on date not null default current_date,
  created_at timestamptz not null default now(),
  unique (member_id, days_before, sent_on)
);

create index if not exists gymflow_members_expiry_idx on public.gymflow_members (expiry);
create index if not exists gymflow_payments_date_idx on public.gymflow_payments (date);
create index if not exists gymflow_payments_member_idx on public.gymflow_payments (member_id);

alter table public.gymflow_members enable row level security;
alter table public.gymflow_payments enable row level security;
alter table public.gymflow_reminders enable row level security;

-- No anon/authenticated policies: only the worker's service-role key
-- (which bypasses RLS) touches these tables. Add owner-scoped policies
-- later if you build a logged-in dashboard against Supabase Auth.
grant all on all tables in schema public to service_role;
grant all on all sequences in schema public to service_role;
