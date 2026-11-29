-- ============================================================================
-- Single-use Admin-issued Password Reset Tokens (Admin-only RLS)
-- ============================================================================

create table if not exists public.password_reset_tokens (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  token_hash text not null unique,
  expires_at timestamptz not null,
  used_at timestamptz,
  created_by uuid not null references public.profiles(id),
  created_at timestamptz not null default now()
);

create index if not exists idx_password_resets_user on public.password_reset_tokens(user_id);
create index if not exists idx_password_resets_created_by on public.password_reset_tokens(created_by);

revoke all on public.password_reset_tokens from anon;

alter table public.password_reset_tokens enable row level security;
alter table public.password_reset_tokens force row level security;

create policy "password_resets_admin_only" on public.password_reset_tokens
  for all to authenticated
  using ((select private.is_admin()))
  with check ((select private.is_admin()));
