-- ============================================================================
-- Enforce Opt-In Multi-Factor Authentication (aal2) at Database RLS Layer
-- Users with a verified MFA factor must present aal2 JWTs for all reads/writes.
-- ============================================================================

create or replace function private.meets_mfa_requirement()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select
    (select auth.jwt()->>'aal') = 'aal2'
    or not exists (
      select 1
      from auth.mfa_factors
      where user_id = (select auth.uid())
        and status = 'verified'
    );
$$;

revoke all on function private.meets_mfa_requirement() from public, anon;
grant execute on function private.meets_mfa_requirement() to authenticated;

drop policy if exists "profiles_require_mfa_if_enrolled" on public.profiles;
create policy "profiles_require_mfa_if_enrolled" on public.profiles
  as restrictive to authenticated
  using ((select private.meets_mfa_requirement()));

drop policy if exists "private_contacts_require_mfa_if_enrolled" on public.private_user_contacts;
create policy "private_contacts_require_mfa_if_enrolled" on public.private_user_contacts
  as restrictive to authenticated
  using ((select private.meets_mfa_requirement()));

drop policy if exists "groups_require_mfa_if_enrolled" on public.groups;
create policy "groups_require_mfa_if_enrolled" on public.groups
  as restrictive to authenticated
  using ((select private.meets_mfa_requirement()));

drop policy if exists "group_members_require_mfa_if_enrolled" on public.group_members;
create policy "group_members_require_mfa_if_enrolled" on public.group_members
  as restrictive to authenticated
  using ((select private.meets_mfa_requirement()));

drop policy if exists "tickets_require_mfa_if_enrolled" on public.tickets;
create policy "tickets_require_mfa_if_enrolled" on public.tickets
  as restrictive to authenticated
  using ((select private.meets_mfa_requirement()));

drop policy if exists "messages_require_mfa_if_enrolled" on public.messages;
create policy "messages_require_mfa_if_enrolled" on public.messages
  as restrictive to authenticated
  using ((select private.meets_mfa_requirement()));

drop policy if exists "attachments_require_mfa_if_enrolled" on public.attachments;
create policy "attachments_require_mfa_if_enrolled" on public.attachments
  as restrictive to authenticated
  using ((select private.meets_mfa_requirement()));

drop policy if exists "invitations_require_mfa_if_enrolled" on public.invitations;
create policy "invitations_require_mfa_if_enrolled" on public.invitations
  as restrictive to authenticated
  using ((select private.meets_mfa_requirement()));

drop policy if exists "read_state_require_mfa_if_enrolled" on public.group_read_state;
create policy "read_state_require_mfa_if_enrolled" on public.group_read_state
  as restrictive to authenticated
  using ((select private.meets_mfa_requirement()));

drop policy if exists "audit_log_require_mfa_if_enrolled" on public.audit_log;
create policy "audit_log_require_mfa_if_enrolled" on public.audit_log
  as restrictive to authenticated
  using ((select private.meets_mfa_requirement()));

drop policy if exists "password_resets_require_mfa_if_enrolled" on public.password_reset_tokens;
create policy "password_resets_require_mfa_if_enrolled" on public.password_reset_tokens
  as restrictive to authenticated
  using ((select private.meets_mfa_requirement()));
