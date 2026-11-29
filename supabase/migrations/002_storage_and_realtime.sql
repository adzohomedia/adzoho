-- ============================================================================
-- Storage bucket (private) + Supabase Realtime publication
-- ============================================================================

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'group-attachments',
  'group-attachments',
  false,
  10485760,
  array[
    'image/png',
    'image/jpeg',
    'image/webp',
    'application/pdf',
    'text/plain',
    'text/csv',
    'application/zip',
    'application/json'
  ]
)
on conflict (id) do update set
  public = false,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

-- Deny all direct browser Storage access; files are mediated strictly via
-- authenticated Next.js API routes (/api/groups/[id]/attachments & /api/attachments/[id])
-- using the server-side service role after verifying membership and is_internal rules.
drop policy if exists "deny_direct_storage_select" on storage.objects;
create policy "deny_direct_storage_select" on storage.objects
  for select to authenticated
  using (false);

-- Enable Postgres Realtime signals for messages and tickets
-- (Note: messages.encrypted_content only carries AES-256-GCM ciphertext;
--  clients refetch decrypted messages over HTTPS on signal receipt.)
alter publication supabase_realtime add table public.messages;
alter publication supabase_realtime add table public.tickets;
