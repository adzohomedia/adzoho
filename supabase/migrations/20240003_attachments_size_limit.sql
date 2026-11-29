-- Allow video attachments up to 100 MiB (matching group-attachments storage bucket)
alter table public.attachments
  drop constraint if exists attachments_size_bytes_check;

alter table public.attachments
  add constraint attachments_size_bytes_check
  check (size_bytes > 0 and size_bytes <= 104857600);
