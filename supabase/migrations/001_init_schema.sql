-- ============================================================================
-- Agency Messenger — Hardened Privacy-First PostgreSQL Schema (Supabase)
-- Single-Admin Model + Zero-Email-Leak Public Profiles + Strict RLS
-- ============================================================================

create extension if not exists pgcrypto;

-- Non-exposed schema for RLS SECURITY DEFINER helpers (never exposed via PostgREST)
create schema if not exists private;
revoke all on schema private from public, anon;
grant usage on schema private to authenticated;

-- 1. Public-within-workspace identity (NO email column on this table!)
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null check (char_length(trim(display_name)) between 1 and 80),
  role text not null check (role in ('admin', 'employee', 'client')),
  status text not null default 'active' check (status in ('active', 'suspended')),
  name_locked boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Enforce strictly ONE single admin at the database layer
create unique index if not exists one_single_admin_idx
  on public.profiles ((role))
  where role = 'admin';

-- 2. Private contact table (encrypted emails + HMAC index). Admin-only RLS!
create table if not exists public.private_user_contacts (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  encrypted_email text not null,
  email_hmac text not null unique,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 3. Groups / Client Project Workspaces
create table if not exists public.groups (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(trim(name)) between 1 and 100),
  project_code text not null unique check (project_code ~ '^[a-z0-9][a-z0-9-]{1,30}$'),
  description text not null default '',
  relay_address text unique,
  sla_hours integer not null default 24 check (sla_hours between 1 and 720),
  archived boolean not null default false,
  created_by uuid not null references public.profiles(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_groups_created_by on public.groups(created_by);

-- 4. Group Memberships
create table if not exists public.group_members (
  group_id uuid not null references public.groups(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  added_by uuid not null references public.profiles(id),
  added_at timestamptz not null default now(),
  primary key (group_id, user_id)
);

create index if not exists idx_group_members_user on public.group_members(user_id);
create index if not exists idx_group_members_added_by on public.group_members(added_by);

-- 5. Tickets / Issues inside a Group
create table if not exists public.tickets (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references public.groups(id) on delete cascade,
  raised_by uuid not null references public.profiles(id),
  title text not null check (char_length(trim(title)) between 2 and 140),
  status text not null default 'open' check (status in ('open', 'in_progress', 'waiting_client', 'resolved')),
  priority text not null default 'normal' check (priority in ('normal', 'urgent')),
  assigned_to uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  resolved_at timestamptz
);

create index if not exists idx_tickets_group_updated on public.tickets(group_id, updated_at desc);
create index if not exists idx_tickets_raised_by on public.tickets(raised_by);
create index if not exists idx_tickets_assigned_to on public.tickets(assigned_to);

-- 6. Messages (encrypted at rest; internal notes hidden from clients at RLS)
create table if not exists public.messages (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references public.groups(id) on delete cascade,
  ticket_id uuid references public.tickets(id) on delete set null,
  sender_id uuid not null references public.profiles(id),
  encrypted_content text not null,
  is_internal boolean not null default false,
  source text not null default 'web' check (source in ('web', 'email_relay')),
  redacted boolean not null default false,
  read_by_admin boolean not null default false,
  created_at timestamptz not null default now()
);

create index if not exists idx_messages_group_created on public.messages(group_id, created_at asc);
create index if not exists idx_messages_ticket_created on public.messages(ticket_id, created_at asc);
create index if not exists idx_messages_sender_id on public.messages(sender_id);

-- 7. File Attachments metadata (stored in private bucket)
create table if not exists public.attachments (
  id uuid primary key default gen_random_uuid(),
  message_id uuid references public.messages(id) on delete cascade,
  group_id uuid not null references public.groups(id) on delete cascade,
  uploaded_by uuid not null references public.profiles(id),
  storage_path text not null unique,
  filename text not null check (char_length(filename) between 1 and 180),
  mime_type text not null,
  size_bytes integer not null check (size_bytes > 0 and size_bytes <= 10485760),
  is_internal boolean not null default false,
  created_at timestamptz not null default now()
);

create index if not exists idx_attachments_message on public.attachments(message_id);
create index if not exists idx_attachments_group on public.attachments(group_id);
create index if not exists idx_attachments_uploaded_by on public.attachments(uploaded_by);

-- 8. Signed One-Time Invitations (admin-only visibility)
create table if not exists public.invitations (
  id uuid primary key default gen_random_uuid(),
  token_hash text not null unique,
  role text not null check (role in ('employee', 'client')),
  group_id uuid references public.groups(id) on delete set null,
  display_name text not null check (char_length(trim(display_name)) between 1 and 80),
  name_locked boolean not null default true,
  encrypted_email text,
  email_hmac text,
  require_email_match boolean not null default true,
  expires_at timestamptz not null,
  used_at timestamptz,
  used_by uuid references public.profiles(id) on delete set null,
  revoked_at timestamptz,
  created_by uuid not null references public.profiles(id),
  created_at timestamptz not null default now()
);

create index if not exists idx_invitations_expires on public.invitations(expires_at);
create index if not exists idx_invitations_group_id on public.invitations(group_id);
create index if not exists idx_invitations_used_by on public.invitations(used_by);
create index if not exists idx_invitations_created_by on public.invitations(created_by);

-- 9. Read state per user per group
create table if not exists public.group_read_state (
  group_id uuid not null references public.groups(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  last_read_at timestamptz not null default now(),
  primary key (group_id, user_id)
);

create index if not exists idx_group_read_state_user on public.group_read_state(user_id);

-- 10. Immutable Audit Log (append-only from server service role; admin read-only)
create table if not exists public.audit_log (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid references public.profiles(id) on delete set null,
  action text not null,
  target_type text not null,
  target_id text,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists idx_audit_log_created on public.audit_log(created_at desc);
create index if not exists idx_audit_log_actor_id on public.audit_log(actor_id);

-- ============================================================================
-- Triggers for updated_at (pinned search_path)
-- ============================================================================
create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists trg_profiles_updated_at on public.profiles;
create trigger trg_profiles_updated_at
  before update on public.profiles
  for each row execute function public.set_updated_at();

drop trigger if exists trg_private_contacts_updated_at on public.private_user_contacts;
create trigger trg_private_contacts_updated_at
  before update on public.private_user_contacts
  for each row execute function public.set_updated_at();

drop trigger if exists trg_groups_updated_at on public.groups;
create trigger trg_groups_updated_at
  before update on public.groups
  for each row execute function public.set_updated_at();

drop trigger if exists trg_tickets_updated_at on public.tickets;
create trigger trg_tickets_updated_at
  before update on public.tickets
  for each row execute function public.set_updated_at();

-- ============================================================================
-- Non-exposed SECURITY DEFINER RLS Helpers (avoid RLS recursion + pin search_path)
-- ============================================================================
create or replace function private.is_active_user()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.profiles
    where id = (select auth.uid()) and status = 'active'
  );
$$;

create or replace function private.is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.profiles
    where id = (select auth.uid()) and role = 'admin' and status = 'active'
  );
$$;

create or replace function private.is_employee_or_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.profiles
    where id = (select auth.uid()) and role in ('admin', 'employee') and status = 'active'
  );
$$;

create or replace function private.is_group_member(gid uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.group_members gm
    join public.profiles p on p.id = gm.user_id
    join public.groups g on g.id = gm.group_id
    where gm.group_id = gid
      and gm.user_id = (select auth.uid())
      and p.status = 'active'
      and g.archived = false
  );
$$;

create or replace function private.shares_group_with(target_uid uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.group_members my_gm
    join public.group_members target_gm on target_gm.group_id = my_gm.group_id
    join public.profiles me on me.id = my_gm.user_id
    join public.groups g on g.id = my_gm.group_id
    where my_gm.user_id = (select auth.uid())
      and target_gm.user_id = target_uid
      and me.status = 'active'
      and g.archived = false
  );
$$;

revoke all on function private.is_active_user() from public, anon;
revoke all on function private.is_admin() from public, anon;
revoke all on function private.is_employee_or_admin() from public, anon;
revoke all on function private.is_group_member(uuid) from public, anon;
revoke all on function private.shares_group_with(uuid) from public, anon;

grant execute on function private.is_active_user() to authenticated;
grant execute on function private.is_admin() to authenticated;
grant execute on function private.is_employee_or_admin() to authenticated;
grant execute on function private.is_group_member(uuid) to authenticated;
grant execute on function private.shares_group_with(uuid) to authenticated;

-- Revoke anonymous access across all workspace tables
revoke all on public.profiles,
  public.private_user_contacts,
  public.groups,
  public.group_members,
  public.tickets,
  public.messages,
  public.attachments,
  public.invitations,
  public.group_read_state,
  public.audit_log
from anon;

-- ============================================================================
-- Enable & Force Row Level Security on EVERY Table
-- ============================================================================
alter table public.profiles enable row level security;
alter table public.profiles force row level security;

alter table public.private_user_contacts enable row level security;
alter table public.private_user_contacts force row level security;

alter table public.groups enable row level security;
alter table public.groups force row level security;

alter table public.group_members enable row level security;
alter table public.group_members force row level security;

alter table public.tickets enable row level security;
alter table public.tickets force row level security;

alter table public.messages enable row level security;
alter table public.messages force row level security;

alter table public.attachments enable row level security;
alter table public.attachments force row level security;

alter table public.invitations enable row level security;
alter table public.invitations force row level security;

alter table public.group_read_state enable row level security;
alter table public.group_read_state force row level security;

alter table public.audit_log enable row level security;
alter table public.audit_log force row level security;

-- PROFILES: only own profile, co-members in active groups, or admin. Zero emails exist here!
create policy "profiles_select" on public.profiles
  for select to authenticated
  using (
    id = (select auth.uid())
    or (select private.is_admin())
    or (select private.shares_group_with(id))
  );

create policy "profiles_admin_update" on public.profiles
  for update to authenticated
  using ((select private.is_admin()))
  with check ((select private.is_admin()));

-- PRIVATE CONTACTS: strictly admin only (not even co-members or employees)
create policy "private_contacts_admin_only" on public.private_user_contacts
  for select to authenticated
  using ((select private.is_admin()));

-- GROUPS: admin sees all; active members see non-archived groups they belong to
create policy "groups_select" on public.groups
  for select to authenticated
  using (
    (select private.is_admin())
    or (select private.is_group_member(id))
  );

create policy "groups_admin_insert" on public.groups
  for insert to authenticated
  with check ((select private.is_admin()));

create policy "groups_admin_update" on public.groups
  for update to authenticated
  using ((select private.is_admin()))
  with check ((select private.is_admin()));

create policy "groups_admin_delete" on public.groups
  for delete to authenticated
  using ((select private.is_admin()));

-- GROUP MEMBERS: admin sees all; active members see memberships of their groups
create policy "group_members_select" on public.group_members
  for select to authenticated
  using (
    (select private.is_admin())
    or (select private.is_group_member(group_id))
  );

create policy "group_members_admin_insert" on public.group_members
  for insert to authenticated
  with check ((select private.is_admin()));

create policy "group_members_admin_delete" on public.group_members
  for delete to authenticated
  using ((select private.is_admin()));

-- TICKETS: members see tickets in their active groups; employees/admin can update status
create policy "tickets_select" on public.tickets
  for select to authenticated
  using (
    (select private.is_admin())
    or (select private.is_group_member(group_id))
  );

create policy "tickets_insert" on public.tickets
  for insert to authenticated
  with check (
    raised_by = (select auth.uid())
    and ((select private.is_admin()) or (select private.is_group_member(group_id)))
  );

create policy "tickets_update_staff" on public.tickets
  for update to authenticated
  using (
    (select private.is_admin())
    or ((select private.is_employee_or_admin()) and (select private.is_group_member(group_id)))
  )
  with check (
    (select private.is_admin())
    or ((select private.is_employee_or_admin()) and (select private.is_group_member(group_id)))
  );

-- MESSAGES: clients see ONLY non-internal messages in their groups; employees see all in their groups; admin sees all
create policy "messages_select" on public.messages
  for select to authenticated
  using (
    (select private.is_admin())
    or (
      (select private.is_group_member(group_id))
      and (
        is_internal = false
        or (select private.is_employee_or_admin())
      )
    )
  );

create policy "messages_insert" on public.messages
  for insert to authenticated
  with check (
    sender_id = (select auth.uid())
    and (
      (select private.is_admin())
      or (
        (select private.is_group_member(group_id))
        and (
          is_internal = false
          or (select private.is_employee_or_admin())
        )
      )
    )
  );

create policy "messages_admin_update" on public.messages
  for update to authenticated
  using ((select private.is_admin()))
  with check ((select private.is_admin()));

-- ATTACHMENTS: mirrors message visibility
create policy "attachments_select" on public.attachments
  for select to authenticated
  using (
    (select private.is_admin())
    or (
      (select private.is_group_member(group_id))
      and (
        is_internal = false
        or (select private.is_employee_or_admin())
      )
    )
  );

-- INVITATIONS: strictly admin only
create policy "invitations_admin_all" on public.invitations
  for all to authenticated
  using ((select private.is_admin()))
  with check ((select private.is_admin()));

-- READ STATE: own state only, or admin
create policy "read_state_own" on public.group_read_state
  for all to authenticated
  using (user_id = (select auth.uid()) or (select private.is_admin()))
  with check (user_id = (select auth.uid()) or (select private.is_admin()));

-- AUDIT LOG: strictly admin select; writes done only via service role
create policy "audit_log_admin_read" on public.audit_log
  for select to authenticated
  using ((select private.is_admin()));
