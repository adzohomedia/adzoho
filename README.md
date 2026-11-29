# Adzoho — Agency Privacy Messenger

Private client-and-employee project messaging built with Next.js App Router, Supabase (Postgres + Auth + Realtime + Storage), and Vercel.

## Architecture Highlights

- **Single Admin Model**: Enforced at PostgreSQL with a partial unique index (`one_single_admin_idx`) plus optional `ADMIN_EMAIL` pinning and a one-time `/setup` lock.
- **Zero-Email-Leak Data Model**: Public `profiles` contains only `display_name` and `role`. Real emails live in `private_user_contacts` (AES-256-GCM encrypted, strict admin-only RLS).
- **Web UI for All Roles**:
  - `/admin` — Single admin dashboard, groups, masked member directory (with real emails), invite generator, audit log, and client-view preview toggle.
  - `/app` — Employee workspace with assigned groups, issue status controls, and client-invisible internal notes.
  - `/portal` — Client workspace with masked team names, issue tracker, and file sharing.
- **Signed Single-Use Invites**: Tokens are HMAC-SHA256 hashed (`token_hash`), optionally locked to the invited email via timing-safe HMAC verification, and support admin-locked or invitee-editable display names.
- **Encryption at Rest**: Message bodies and private emails are encrypted with AES-256-GCM before hitting PostgreSQL.

## Setup Instructions

1. **Create a Supabase project** and run the SQL files in order in the Supabase SQL Editor:
   - `supabase/migrations/001_init_schema.sql`
   - `supabase/migrations/002_storage_and_realtime.sql`
   - `supabase/migrations/003_password_resets.sql`
   - `supabase/migrations/004_explicit_grants.sql`
2. **Generate server secrets**:
   ```bash
   npm run gen:secrets
   ```
3. **Configure environment variables** (copy `.env.example` to `.env.local` for local dev, and add the same values in Vercel Project Settings):
   - `NEXT_PUBLIC_SUPABASE_URL`
   - `NEXT_PUBLIC_SUPABASE_ANON_KEY`
   - `NEXT_PUBLIC_APP_URL` (your `https://<project>.vercel.app` URL)
   - `SUPABASE_SERVICE_ROLE_KEY` (server-only)
   - `MESSAGE_ENCRYPTION_KEY` (server-only)
   - `INVITE_SIGNING_SECRET` (server-only)
   - `ADMIN_SETUP_SECRET` (server-only)
   - `CRON_SECRET` (optional, protects `/api/cron/digest` scheduled in `vercel.json`)
   - `ADMIN_EMAIL` (optional, locks admin login to one email)
4. **Run locally**:
   ```bash
   npm install
   npm run dev
   ```
   Open `/setup` to initialize the single admin account.

## Email Relay Note on `*.vercel.app`

Because `*.vercel.app` domains do not permit custom MX DNS records, inbound email-to-group replies (`/api/relay/inbound`) stay inactive until you connect a custom domain to Resend or Postmark. Invite links (`https://your-app.vercel.app/invite/<token>`) and full web messaging work immediately on Vercel.
