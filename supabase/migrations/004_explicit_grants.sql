-- ============================================================================
-- Explicit least-privilege Data API grants (opt-in table access model)
-- ============================================================================

-- Server-side service role needs full table access for Next.js API routes
grant select, insert, update, delete on table
  public.profiles,
  public.private_user_contacts,
  public.groups,
  public.group_members,
  public.tickets,
  public.messages,
  public.attachments,
  public.invitations,
  public.group_read_state,
  public.audit_log,
  public.password_reset_tokens
to service_role;

-- Authenticated browser sessions only need SELECT on messages & tickets
-- for Supabase Realtime change signals (strictly governed by RLS; content is encrypted).
-- Sensitive tables (private_user_contacts, invitations, password_reset_tokens, audit_log)
-- remain completely ungranted to both anon and authenticated.
grant select on table
  public.messages,
  public.tickets
to authenticated;
