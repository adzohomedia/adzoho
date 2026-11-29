-- Allow image/gif and common video formats in group-attachments bucket
-- and increase max file size to 100 MB to support video uploads
UPDATE storage.buckets
SET
  allowed_mime_types = ARRAY[
    'image/png',
    'image/jpeg',
    'image/webp',
    'image/gif',
    'video/mp4',
    'video/webm',
    'video/quicktime',
    'video/x-msvideo',
    'application/pdf',
    'text/plain',
    'text/csv',
    'application/zip',
    'application/json'
  ],
  file_size_limit = 104857600  -- 100 MiB
WHERE id = 'group-attachments';
