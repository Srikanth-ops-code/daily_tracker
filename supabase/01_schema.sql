-- =============================================================================
-- Daily Performance Tracker - Supabase database setup
-- Run this whole file ONCE in Supabase: SQL Editor -> New query -> paste -> Run.
-- Then run 02_create_admin.sql to create your first admin login.
--
-- Security model
--   * Every table has Row Level Security (RLS) switched on.
--   * The browser can only READ what the signed-in user is allowed to see.
--   * All writes go through the functions below, which check the user's role
--     and validate the data exactly like the old Flask routes did.
-- =============================================================================

-- ---------------------------------------------------------------------------
-- Settings you may want to change
-- ---------------------------------------------------------------------------
create schema if not exists app_private;
revoke all on schema app_private from public, anon, authenticated;

-- Usernames are turned into a hidden login email: "<username>@<this domain>".
-- It never receives mail. If you change it, change LOGIN_EMAIL_DOMAIN in js/config.js too.
create or replace function app_private.login_domain() returns text
language sql immutable as $$ select 'tracker.example.com' $$;

-- "Today" for the app (blocks future-dated entries). Change the time zone if needed.
create or replace function app_private.app_today() returns date
language sql stable as $$ select (now() at time zone 'Asia/Kolkata')::date $$;

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------
create table if not exists public.profiles (
  id         uuid primary key references auth.users(id) on delete cascade,
  username   text not null check (username ~ '^[A-Za-z0-9._-]{1,50}$'),
  full_name  text not null check (char_length(full_name) between 1 and 100),
  role       text not null check (role in ('admin', 'tl', 'agent')),
  tl_id      uuid references public.profiles(id),
  active     boolean not null default true,
  created_at timestamptz not null default now()
);
create unique index if not exists profiles_username_ci on public.profiles (lower(username));
create index if not exists profiles_tl on public.profiles (tl_id);

create table if not exists public.targets (
  month        text primary key check (month ~ '^\d{4}-\d{2}$'),
  avg_calls    numeric not null default 170 check (avg_calls >= 0),
  approval_pct numeric not null default 45  check (approval_pct between 0 and 100),
  error_pct    numeric not null default 0.5 check (error_pct between 0 and 100)
);

create table if not exists public.daily_entries (
  id          bigint generated always as identity primary key,
  agent_id    uuid not null references public.profiles(id) on delete cascade,
  entry_date  date not null,
  total_calls integer not null default 0 check (total_calls >= 0),
  approvals   integer not null default 0 check (approvals >= 0),
  errors      integer not null default 0 check (errors >= 0),
  constraint daily_entries_limits check (approvals <= total_calls and errors <= total_calls),
  constraint uq_agent_entry_date unique (agent_id, entry_date)
);

create table if not exists public.entry_history (
  id         bigint generated always as identity primary key,
  entry_id   bigint not null references public.daily_entries(id) on delete cascade,
  changed_by uuid references public.profiles(id) on delete set null,
  changed_at timestamptz not null default now(),
  old_values text,
  new_values text
);
create index if not exists entry_history_entry on public.entry_history (entry_id);

create table if not exists public.roster (
  id            bigint generated always as identity primary key,
  agent_id      uuid not null references public.profiles(id) on delete cascade,
  off_date      date not null,
  roster_type   text not null default 'weekoff' check (roster_type in ('weekoff', 'leave')),
  agent_entered boolean not null default false,
  constraint uq_agent_off_date unique (agent_id, off_date)
);

create table if not exists public.error_spreadsheets (
  id              bigint generated always as identity primary key,
  tl_id           uuid not null references public.profiles(id) on delete cascade,
  month           text not null check (month ~ '^\d{4}-\d{2}$'),
  spreadsheet_url text not null default '',
  source_name     text,
  updated_at      timestamptz not null default now(),
  constraint uq_tl_error_spreadsheet_month unique (tl_id, month)
);

create table if not exists public.agent_errors (
  id         bigint generated always as identity primary key,
  source_id  bigint not null references public.error_spreadsheets(id) on delete cascade,
  tl_id      uuid not null references public.profiles(id) on delete cascade,
  agent_id   uuid not null references public.profiles(id) on delete cascade,
  month      text not null,
  error_id   text not null,
  reason     text not null,
  error_date date,
  agent_name text,
  category   text,
  created_at timestamptz not null default now(),
  constraint uq_source_agent_error unique (source_id, agent_id, error_id)
);
create index if not exists agent_errors_agent on public.agent_errors (agent_id);

-- ---------------------------------------------------------------------------
-- Helper functions used by the security rules
-- ---------------------------------------------------------------------------
create or replace function public.my_role() returns text
language sql stable security definer set search_path = '' as $$
  select role from public.profiles where id = auth.uid() and active
$$;

create or replace function public.can_view_agent(p_agent uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select case public.my_role()
    when 'admin' then true
    when 'agent' then p_agent = auth.uid()
    when 'tl'    then exists (select 1 from public.profiles
                              where id = p_agent and role = 'agent' and tl_id = auth.uid())
    else false
  end
$$;

-- ---------------------------------------------------------------------------
-- Row Level Security (read rules). No write policies: writes use functions.
-- ---------------------------------------------------------------------------
alter table public.profiles           enable row level security;
alter table public.targets            enable row level security;
alter table public.daily_entries      enable row level security;
alter table public.entry_history      enable row level security;
alter table public.roster             enable row level security;
alter table public.error_spreadsheets enable row level security;
alter table public.agent_errors       enable row level security;

drop policy if exists profiles_read on public.profiles;
create policy profiles_read on public.profiles for select to authenticated using (
  id = auth.uid()
  or public.my_role() = 'admin'
  or (public.my_role() = 'tl' and tl_id = auth.uid())
);

drop policy if exists targets_read on public.targets;
create policy targets_read on public.targets for select to authenticated
  using (public.my_role() is not null);

drop policy if exists entries_read on public.daily_entries;
create policy entries_read on public.daily_entries for select to authenticated
  using (public.can_view_agent(agent_id));

drop policy if exists roster_read on public.roster;
create policy roster_read on public.roster for select to authenticated
  using (public.can_view_agent(agent_id));

drop policy if exists sheets_read on public.error_spreadsheets;
create policy sheets_read on public.error_spreadsheets for select to authenticated
  using (public.my_role() = 'tl' and tl_id = auth.uid());

drop policy if exists agent_errors_read on public.agent_errors;
create policy agent_errors_read on public.agent_errors for select to authenticated using (
  (public.my_role() = 'agent' and agent_id = auth.uid())
  or (public.my_role() = 'tl' and tl_id = auth.uid())
);
-- entry_history has no read policy: it is read through get_entry_history().

-- ---------------------------------------------------------------------------
-- Internal: create a login + profile (not callable from the browser)
-- ---------------------------------------------------------------------------
create or replace function app_private.create_app_user(
  p_username text, p_full_name text, p_password text, p_role text, p_tl_id uuid
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_id    uuid := gen_random_uuid();
  v_email text;
begin
  p_username  := btrim(coalesce(p_username, ''));
  p_full_name := btrim(coalesce(p_full_name, ''));
  if p_username !~ '^[A-Za-z0-9._-]{1,50}$' or p_full_name = '' or char_length(p_full_name) > 100
     or char_length(coalesce(p_password, '')) < 8 or p_role not in ('admin', 'tl', 'agent') then
    raise exception 'Enter valid details. Username may use letters, numbers, dot, dash and underscore. Password must be at least 8 characters.';
  end if;
  if exists (select 1 from public.profiles where lower(username) = lower(p_username)) then
    raise exception 'Username already exists.';
  end if;
  if p_role = 'agent' then
    if p_tl_id is null or not exists (select 1 from public.profiles where id = p_tl_id and role = 'tl') then
      raise exception 'Select a valid Team Lead for the agent.';
    end if;
  else
    p_tl_id := null;
  end if;

  v_email := lower(p_username) || '@' || app_private.login_domain();

  insert into auth.users (
    instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
    raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
    confirmation_token, recovery_token, email_change_token_new, email_change,
    email_change_token_current, phone_change, phone_change_token, reauthentication_token
  ) values (
    '00000000-0000-0000-0000-000000000000', v_id, 'authenticated', 'authenticated', v_email,
    extensions.crypt(p_password, extensions.gen_salt('bf')), now(),
    '{"provider":"email","providers":["email"]}'::jsonb, '{}'::jsonb, now(), now(),
    '', '', '', '', '', '', '', ''
  );

  insert into auth.identities (id, user_id, provider_id, provider, identity_data, last_sign_in_at, created_at, updated_at)
  values (gen_random_uuid(), v_id, v_id::text, 'email',
          jsonb_build_object('sub', v_id::text, 'email', v_email, 'email_verified', true),
          now(), now(), now());

  insert into public.profiles (id, username, full_name, role, tl_id)
  values (v_id, p_username, p_full_name, p_role, p_tl_id);

  return v_id;
end $$;
revoke all on function app_private.create_app_user(text, text, text, text, uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Admin functions
-- ---------------------------------------------------------------------------
create or replace function public.admin_create_user(
  p_username text, p_full_name text, p_password text, p_role text, p_tl_id uuid default null
) returns uuid
language plpgsql security definer set search_path = '' as $$
begin
  if public.my_role() is distinct from 'admin' then raise exception 'Access denied'; end if;
  return app_private.create_app_user(p_username, p_full_name, p_password, p_role, p_tl_id);
end $$;

create or replace function public.admin_update_user(
  p_id uuid, p_username text, p_full_name text, p_role text, p_tl_id uuid default null
) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_email text;
begin
  if public.my_role() is distinct from 'admin' then raise exception 'Access denied'; end if;
  if p_id = auth.uid() or not exists (select 1 from public.profiles where id = p_id) then
    raise exception 'You cannot edit this administrator account here.';
  end if;
  p_username  := btrim(coalesce(p_username, ''));
  p_full_name := btrim(coalesce(p_full_name, ''));
  if p_username !~ '^[A-Za-z0-9._-]{1,50}$' or p_full_name = '' or char_length(p_full_name) > 100
     or p_role not in ('admin', 'tl', 'agent') then
    raise exception 'Enter a valid name, username, and role.';
  end if;
  if exists (select 1 from public.profiles where lower(username) = lower(p_username) and id <> p_id) then
    raise exception 'That username is already in use.';
  end if;
  if p_role <> 'tl' and exists (select 1 from public.profiles where tl_id = p_id) then
    raise exception 'This Team Lead still has assigned agents. Reassign those agents before changing the role.';
  end if;
  if p_role = 'agent' then
    if p_tl_id is null or not exists (select 1 from public.profiles where id = p_tl_id and role = 'tl' and active) then
      raise exception 'Choose an active Team Lead for this agent.';
    end if;
  else
    p_tl_id := null;
  end if;

  update public.profiles
     set username = p_username, full_name = p_full_name, role = p_role, tl_id = p_tl_id
   where id = p_id;

  v_email := lower(p_username) || '@' || app_private.login_domain();
  update auth.users set email = v_email, updated_at = now() where id = p_id;
  update auth.identities
     set identity_data = jsonb_set(identity_data, '{email}', to_jsonb(v_email)), updated_at = now()
   where user_id = p_id and provider = 'email';
end $$;

create or replace function public.admin_reset_password(p_id uuid, p_password text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if public.my_role() is distinct from 'admin' then raise exception 'Access denied'; end if;
  if p_id = auth.uid() or not exists (select 1 from public.profiles where id = p_id) then
    raise exception 'You cannot reset this administrator password here.';
  end if;
  if char_length(coalesce(p_password, '')) < 8 then
    raise exception 'The new password must be at least 8 characters.';
  end if;
  update auth.users
     set encrypted_password = extensions.crypt(p_password, extensions.gen_salt('bf')), updated_at = now()
   where id = p_id;
end $$;

create or replace function public.admin_toggle_user(p_id uuid) returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  v_active boolean;
begin
  if public.my_role() is distinct from 'admin' then raise exception 'Access denied'; end if;
  if p_id = auth.uid() then raise exception 'That account cannot be changed.'; end if;
  update public.profiles set active = not active where id = p_id returning active into v_active;
  if v_active is null then raise exception 'That account cannot be changed.'; end if;
  -- Inactive users are also blocked from signing in.
  update auth.users
     set banned_until = case when v_active then null else 'infinity'::timestamptz end
   where id = p_id;
  return v_active;
end $$;

create or replace function public.admin_save_target(
  p_month text, p_avg_calls numeric, p_approval_pct numeric, p_error_pct numeric
) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if public.my_role() is distinct from 'admin' then raise exception 'Access denied'; end if;
  if p_month !~ '^\d{4}-(0[1-9]|1[0-2])$' or p_avg_calls < 0
     or p_approval_pct not between 0 and 100 or p_error_pct not between 0 and 100 then
    raise exception 'Please enter valid target values.';
  end if;
  insert into public.targets (month, avg_calls, approval_pct, error_pct)
  values (p_month, p_avg_calls, p_approval_pct, p_error_pct)
  on conflict (month) do update
    set avg_calls = excluded.avg_calls, approval_pct = excluded.approval_pct, error_pct = excluded.error_pct;
end $$;

create or replace function public.admin_add_roster(p_agent uuid, p_date date) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if public.my_role() is distinct from 'admin' then raise exception 'Access denied'; end if;
  if p_date is null or not exists (select 1 from public.profiles where id = p_agent and role = 'agent') then
    raise exception 'Please select a valid agent and date.';
  end if;
  insert into public.roster (agent_id, off_date) values (p_agent, p_date)
  on conflict (agent_id, off_date) do nothing;
end $$;

create or replace function public.admin_delete_roster(p_id bigint) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if public.my_role() is distinct from 'admin' then raise exception 'Access denied'; end if;
  delete from public.roster where id = p_id;
end $$;

-- ---------------------------------------------------------------------------
-- Daily entries (agent for themself, TL for their agents) + audit history
-- ---------------------------------------------------------------------------
create or replace function public.save_entry(
  p_agent uuid, p_date date, p_calls integer, p_approvals integer, p_errors integer
) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_role  text := public.my_role();
  v_entry public.daily_entries%rowtype;
  v_old   text;
begin
  if v_role = 'agent' then
    if p_agent <> auth.uid() then raise exception 'Access denied'; end if;
  elsif v_role = 'tl' then
    if not exists (select 1 from public.profiles where id = p_agent and role = 'agent' and tl_id = auth.uid()) then
      raise exception 'Access denied';
    end if;
  else
    raise exception 'Access denied';
  end if;

  if p_date is null or p_calls is null or p_approvals is null or p_errors is null
     or least(p_calls, p_approvals, p_errors) < 0 or p_approvals > p_calls or p_errors > p_calls then
    raise exception 'Please enter valid whole-number values. Approvals and errors cannot exceed calls.';
  end if;
  if p_date > app_private.app_today() then
    raise exception 'You cannot enter performance for a future date.';
  end if;

  select * into v_entry from public.daily_entries
   where agent_id = p_agent and entry_date = p_date for update;

  if found then
    v_old := v_entry.total_calls || '/' || v_entry.approvals || '/' || v_entry.errors;
    update public.daily_entries
       set total_calls = p_calls, approvals = p_approvals, errors = p_errors
     where id = v_entry.id;
  else
    v_old := 'new entry';
    insert into public.daily_entries (agent_id, entry_date, total_calls, approvals, errors)
    values (p_agent, p_date, p_calls, p_approvals, p_errors)
    returning * into v_entry;
  end if;

  insert into public.entry_history (entry_id, changed_by, old_values, new_values)
  values (v_entry.id, auth.uid(), v_old, p_calls || '/' || p_approvals || '/' || p_errors);
end $$;

create or replace function public.get_entry_history(p_agent uuid)
returns table (changed_at timestamptz, changed_by_name text, old_values text, new_values text)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not (public.my_role() = 'admin'
          or (public.my_role() = 'tl' and exists (select 1 from public.profiles
                                                   where id = p_agent and tl_id = auth.uid()))) then
    raise exception 'Access denied';
  end if;
  return query
    select h.changed_at, coalesce(p.full_name, 'Unknown'), h.old_values, h.new_values
      from public.entry_history h
      join public.daily_entries e on e.id = h.entry_id
      left join public.profiles p on p.id = h.changed_by
     where e.agent_id = p_agent
     order by h.changed_at desc
     limit 200;
end $$;

-- ---------------------------------------------------------------------------
-- Agent week-off / leave
-- ---------------------------------------------------------------------------
create or replace function public.agent_save_roster(p_date date, p_type text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if public.my_role() is distinct from 'agent' then raise exception 'Access denied'; end if;
  if p_date is null or p_type not in ('weekoff', 'leave') then
    raise exception 'Choose a valid date and select Week-off or Leave.';
  end if;
  insert into public.roster (agent_id, off_date, roster_type, agent_entered)
  values (auth.uid(), p_date, p_type, true)
  on conflict (agent_id, off_date) do update
    set roster_type = excluded.roster_type, agent_entered = true;
end $$;

create or replace function public.agent_delete_roster(p_id bigint) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if public.my_role() is distinct from 'agent' then raise exception 'Access denied'; end if;
  delete from public.roster where id = p_id and agent_id = auth.uid();
  if not found then raise exception 'That week-off date does not belong to your account.'; end if;
end $$;

-- ---------------------------------------------------------------------------
-- Team Lead error-spreadsheet imports
-- p_rows: JSON array of {error_date:'YYYY-MM-DD', username, agent_name, error_id, category}
-- ---------------------------------------------------------------------------
create or replace function public.tl_import_errors(
  p_month text, p_source_url text, p_source_name text, p_rows jsonb, p_existing_id bigint default null
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_sheet_id bigint;
  v_row      jsonb;
  v_agent    uuid;
  v_date     date;
  v_seen     text[] := '{}';
  v_key      text;
  v_skipped  text[] := '{}';
  v_imported integer := 0;
begin
  if public.my_role() is distinct from 'tl' then raise exception 'Access denied'; end if;
  if p_month !~ '^\d{4}-(0[1-9]|1[0-2])$' then raise exception 'Please provide a valid month.'; end if;
  if jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) = 0 then
    raise exception 'No complete error records were found.';
  end if;
  if jsonb_array_length(p_rows) > 20000 then raise exception 'Too many rows (limit 20,000).'; end if;

  if p_existing_id is not null then
    if not exists (select 1 from public.error_spreadsheets where id = p_existing_id and tl_id = auth.uid()) then
      raise exception 'That spreadsheet was not found in your team.';
    end if;
    if exists (select 1 from public.error_spreadsheets
                where tl_id = auth.uid() and month = p_month and id <> p_existing_id) then
      raise exception 'A spreadsheet already exists for that month.';
    end if;
    v_sheet_id := p_existing_id;
    update public.error_spreadsheets
       set month = p_month, spreadsheet_url = coalesce(p_source_url, ''),
           source_name = left(p_source_name, 255), updated_at = now()
     where id = v_sheet_id;
  else
    insert into public.error_spreadsheets (tl_id, month, spreadsheet_url, source_name)
    values (auth.uid(), p_month, coalesce(p_source_url, ''), left(p_source_name, 255))
    on conflict (tl_id, month) do update
      set spreadsheet_url = excluded.spreadsheet_url, source_name = excluded.source_name, updated_at = now()
    returning id into v_sheet_id;
  end if;

  -- Replace this source's previous import.
  delete from public.agent_errors where source_id = v_sheet_id;

  for v_row in select * from jsonb_array_elements(p_rows) loop
    v_date := (v_row->>'error_date')::date;
    if v_date is null or to_char(v_date, 'YYYY-MM') <> p_month then
      raise exception 'A row has date %, which is outside the selected month %.', v_row->>'error_date', p_month;
    end if;
    select id into v_agent from public.profiles
     where role = 'agent' and tl_id = auth.uid() and lower(username) = lower(btrim(v_row->>'username'));
    if v_agent is null then
      if not (btrim(v_row->>'username') = any (v_skipped)) then
        v_skipped := v_skipped || btrim(v_row->>'username');
      end if;
      continue;
    end if;
    v_key := v_agent::text || '|' || lower(btrim(v_row->>'error_id'));
    if v_key = any (v_seen) then continue; end if;
    v_seen := v_seen || v_key;

    insert into public.agent_errors (source_id, tl_id, agent_id, month, error_id, reason, error_date, agent_name, category)
    values (v_sheet_id, auth.uid(), v_agent, p_month,
            left(btrim(v_row->>'error_id'), 100), btrim(v_row->>'category'), v_date,
            left(btrim(v_row->>'agent_name'), 150), btrim(v_row->>'category'));
    v_imported := v_imported + 1;
  end loop;

  if v_imported = 0 then
    raise exception 'No rows matched active or assigned agents. Check the Emp ID values against agent usernames.';
  end if;

  return jsonb_build_object('id', v_sheet_id, 'imported', v_imported,
                            'skipped', to_jsonb((select array_agg(s order by s) from unnest(v_skipped) s)));
end $$;

create or replace function public.tl_delete_spreadsheet(p_id bigint) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if public.my_role() is distinct from 'tl' then raise exception 'Access denied'; end if;
  delete from public.error_spreadsheets where id = p_id and tl_id = auth.uid();
  if not found then raise exception 'That spreadsheet was not found in your team.'; end if;
end $$;

-- ---------------------------------------------------------------------------
-- Function permissions: signed-in users only, never anonymous visitors.
-- ---------------------------------------------------------------------------
do $$
declare f record;
begin
  for f in
    select p.oid::regprocedure as sig
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public'
       and p.proname in ('my_role', 'can_view_agent', 'admin_create_user', 'admin_update_user',
                         'admin_reset_password', 'admin_toggle_user', 'admin_save_target',
                         'admin_add_roster', 'admin_delete_roster', 'save_entry', 'get_entry_history',
                         'agent_save_roster', 'agent_delete_roster', 'tl_import_errors', 'tl_delete_spreadsheet')
  loop
    execute format('revoke all on function %s from public, anon', f.sig);
    execute format('grant execute on function %s to authenticated', f.sig);
  end loop;
end $$;

-- Tables: signed-in users may only SELECT (and RLS limits which rows).
revoke all on public.profiles, public.targets, public.daily_entries, public.entry_history,
              public.roster, public.error_spreadsheets, public.agent_errors from anon;
revoke insert, update, delete, truncate on public.profiles, public.targets, public.daily_entries,
              public.entry_history, public.roster, public.error_spreadsheets, public.agent_errors from authenticated;
grant select on public.profiles, public.targets, public.daily_entries, public.roster,
               public.error_spreadsheets, public.agent_errors to authenticated;
