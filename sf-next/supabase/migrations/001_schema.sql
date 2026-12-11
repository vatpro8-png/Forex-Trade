-- =============================================================================
-- SF CAPITAL FX — Supabase schema (PostgreSQL)
-- Run in the Supabase SQL editor (or `supabase db push`).
--
-- Security model
--   * All writes to `signals` happen server-side with the service_role key.
--   * Premium rows are invisible to FREE/anon users at the database layer (RLS),
--     and sensitive columns (idempotency_key, telegram_message_id) are never granted.
--   * The web API additionally masks premium fields before returning JSON so the
--     UI can still show "locked" teaser cards.
--   * Realtime streams ONLY the price-free `signal_events` table, so premium price
--     levels can never leak over the websocket.
-- =============================================================================

create extension if not exists pgcrypto;

-- ---------- Enums ----------
do $$ begin create type user_role as enum ('USER', 'ADMIN'); exception when duplicate_object then null; end $$;
do $$ begin create type membership_tier as enum ('FREE', 'PREMIUM'); exception when duplicate_object then null; end $$;
do $$ begin create type signal_side as enum ('BUY', 'SELL'); exception when duplicate_object then null; end $$;
do $$ begin
  create type signal_status as enum ('ACTIVE', 'TP1_HIT', 'TP2_HIT', 'TP3_HIT', 'SL_HIT', 'CLOSED');
exception when duplicate_object then null; end $$;

-- ---------- profiles ----------
create table if not exists public.profiles (
  id                      uuid primary key references auth.users (id) on delete cascade,
  email                   text,
  full_name               text,
  role                    user_role not null default 'USER',
  membership_tier         membership_tier not null default 'FREE',
  subscription_expires_at timestamptz,
  created_at              timestamptz not null default now()
);

-- ---------- signals ----------
create table if not exists public.signals (
  id                  uuid primary key default gen_random_uuid(),
  idempotency_key     text not null unique,
  pair                text not null check (pair ~ '^[A-Z0-9]{3,12}$'),
  signal_type         signal_side not null,
  timeframe           text not null,
  entry_price         numeric not null check (entry_price > 0),
  stop_loss           numeric not null check (stop_loss > 0),
  tp1                 numeric not null check (tp1 > 0),
  tp2                 numeric check (tp2 is null or tp2 > 0),
  tp3                 numeric check (tp3 is null or tp3 > 0),
  status              signal_status not null default 'ACTIVE',
  pips_result         numeric not null default 0,
  is_premium          boolean not null default true,
  telegram_message_id bigint,
  created_at          timestamptz not null default now(),
  closed_at           timestamptz,
  constraint signals_levels_ordered check (
    (signal_type = 'BUY'
      and stop_loss < entry_price and entry_price < tp1
      and (tp2 is null or tp2 > tp1)
      and (tp3 is null or tp3 > coalesce(tp2, tp1)))
    or
    (signal_type = 'SELL'
      and stop_loss > entry_price and entry_price > tp1
      and (tp2 is null or tp2 < tp1)
      and (tp3 is null or tp3 < coalesce(tp2, tp1)))
  )
);

create index if not exists signals_created_idx on public.signals (created_at desc);
create index if not exists signals_open_idx on public.signals (status) where closed_at is null;

-- ---------- site_settings (single row) ----------
create table if not exists public.site_settings (
  id                      int primary key check (id = 1),
  telegram_channel_url    text not null default 'https://t.me/sfcapitalfrx',
  vip_plan_price_text     text not null default 'Premium $100 / 30 days · Premium Plus $800 / 365 days',
  announcement_banner     text not null default '',
  auto_broadcast_telegram boolean not null default true
);
insert into public.site_settings (id) values (1) on conflict (id) do nothing;

-- ---------- signal_events (price-free, safe for Realtime) ----------
create table if not exists public.signal_events (
  id         bigint generated always as identity primary key,
  signal_id  uuid not null references public.signals (id) on delete cascade,
  event_type text not null,
  pair       text not null,
  status     signal_status not null,
  created_at timestamptz not null default now()
);

-- ---------- helper functions ----------
create or replace function public.is_admin()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'ADMIN');
$$;

create or replace function public.has_premium_access()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.profiles p
    where p.id = auth.uid()
      and (
        p.role = 'ADMIN'
        or (p.membership_tier = 'PREMIUM'
            and (p.subscription_expires_at is null or p.subscription_expires_at > now()))
      )
  );
$$;

-- ---------- triggers ----------
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, email, full_name)
  values (new.id, new.email, coalesce(new.raw_user_meta_data ->> 'full_name', split_part(new.email, '@', 1)))
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users for each row execute function public.handle_new_user();

create or replace function public.log_signal_event()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    insert into public.signal_events (signal_id, event_type, pair, status)
    values (new.id, 'NEW_SIGNAL', new.pair, new.status);
  elsif tg_op = 'UPDATE' and new.status is distinct from old.status then
    insert into public.signal_events (signal_id, event_type, pair, status)
    values (new.id, new.status::text, new.pair, new.status);
  end if;
  return new;
end;
$$;

drop trigger if exists signals_log_event on public.signals;
create trigger signals_log_event
  after insert or update on public.signals for each row execute function public.log_signal_event();

-- ---------- Row-Level Security ----------
alter table public.profiles       enable row level security;
alter table public.signals        enable row level security;
alter table public.site_settings  enable row level security;
alter table public.signal_events  enable row level security;

-- profiles: read own (admins read all); users may only edit full_name (column grant below)
drop policy if exists profiles_select on public.profiles;
create policy profiles_select on public.profiles for select to authenticated
  using (id = auth.uid() or public.is_admin());
drop policy if exists profiles_update_own on public.profiles;
create policy profiles_update_own on public.profiles for update to authenticated
  using (id = auth.uid()) with check (id = auth.uid());

-- signals: FREE/anon can only read non-premium rows; PREMIUM/ADMIN read everything
drop policy if exists signals_select on public.signals;
create policy signals_select on public.signals for select to anon, authenticated
  using (is_premium = false or public.has_premium_access());

-- site_settings: public read, admin update
drop policy if exists settings_select on public.site_settings;
create policy settings_select on public.site_settings for select to anon, authenticated using (true);
drop policy if exists settings_update on public.site_settings;
create policy settings_update on public.site_settings for update to authenticated
  using (public.is_admin()) with check (public.is_admin());

-- signal_events: contains no prices, readable by everyone (needed for Realtime)
drop policy if exists events_select on public.signal_events;
create policy events_select on public.signal_events for select to anon, authenticated using (true);

-- ---------- Column / table privileges (defence in depth) ----------
revoke all on public.profiles, public.signals, public.site_settings, public.signal_events from anon, authenticated;

grant select on public.profiles to authenticated;
grant update (full_name) on public.profiles to authenticated;   -- blocks self-promotion to ADMIN/PREMIUM

grant select (id, pair, signal_type, timeframe, entry_price, stop_loss, tp1, tp2, tp3,
              status, pips_result, is_premium, created_at, closed_at)
  on public.signals to anon, authenticated;                       -- idempotency_key & telegram_message_id never exposed

grant select on public.site_settings to anon, authenticated;
grant update (telegram_channel_url, vip_plan_price_text, announcement_banner, auto_broadcast_telegram)
  on public.site_settings to authenticated;
grant select on public.signal_events to anon, authenticated;

-- ---------- Realtime: stream only the price-free events table ----------
do $$ begin
  alter publication supabase_realtime add table public.signal_events;
exception when duplicate_object then null; when undefined_object then null; end $$;
