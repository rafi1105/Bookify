-- Bookify charter & bus offer extensions (2026-12-19)
--  1. Optional charter availability and daily rate on buses.
--  2. Custom vacation/charter requests between passengers and vendors.
--  3. Threaded discussion messages on each charter request.
-- Safe to run more than once.

alter table public.buses
  add column if not exists charter_enabled boolean not null default false,
  add column if not exists charter_rate_per_day numeric(10,2);

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'buses_charter_rate_check'
  ) then
    alter table public.buses
      add constraint buses_charter_rate_check
      check (charter_rate_per_day is null or charter_rate_per_day between 1000 and 500000);
  end if;
end
$$;

create table if not exists public.charter_requests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users(id) on delete cascade,
  vendor_id uuid not null references public.vendors(id) on delete cascade,
  bus_id uuid references public.buses(id) on delete set null,
  origin text not null check (char_length(trim(origin)) between 2 and 120),
  destination text not null check (char_length(trim(destination)) between 2 and 120),
  start_date date not null,
  end_date date not null check (end_date >= start_date),
  passenger_count int not null check (passenger_count between 1 and 120),
  bus_type text not null check (bus_type in ('NON_AC', 'AC_ECONOMY', 'AC_BUSINESS', 'SLEEPER', 'DOUBLE_DECKER')),
  amenities text[] not null default '{}',
  notes text,
  contact_name text not null check (char_length(trim(contact_name)) between 2 and 100),
  contact_phone text not null check (char_length(trim(contact_phone)) between 6 and 30),
  estimated_price numeric(10,2) not null check (estimated_price between 1000 and 5000000),
  quoted_price numeric(10,2) check (quoted_price is null or quoted_price between 1000 and 5000000),
  status text not null default 'REQUESTED' check (status in ('REQUESTED', 'QUOTED', 'ACCEPTED', 'DECLINED', 'CANCELLED')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists bk_charter_requests_user on public.charter_requests (user_id, created_at desc);
create index if not exists bk_charter_requests_vendor on public.charter_requests (vendor_id, created_at desc);

create table if not exists public.charter_messages (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null references public.charter_requests(id) on delete cascade,
  sender_id uuid not null references public.users(id) on delete cascade,
  sender_role text not null check (sender_role in ('PASSENGER', 'OPERATOR')),
  message text not null check (char_length(trim(message)) between 1 and 1000),
  quoted_price numeric(10,2) check (quoted_price is null or quoted_price between 1000 and 5000000),
  created_at timestamptz not null default now()
);

create index if not exists bk_charter_messages_req on public.charter_messages (request_id, created_at asc);

-- Server-only access via service_role; browser roles cannot read or write directly.
do $$
begin
  alter table public.charter_requests enable row level security;
  alter table public.charter_messages enable row level security;
  revoke all on public.charter_requests, public.charter_messages from anon, authenticated;
  grant select, insert, update, delete on public.charter_requests, public.charter_messages to service_role;
end
$$;
