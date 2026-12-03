import { beforeEach, describe, expect, it, vi } from 'vitest';
import crypto from 'node:crypto';
import {
  hashInviteToken,
  hashPasswordResetToken,
  hmacEmail,
} from '@/lib/security/crypto';

// Mock server-only so Vitest can import Next.js server modules directly
vi.mock('server-only', () => ({}));

const mockRequireApiUser = vi.fn();
const mockVerifyGroupAccess = vi.fn();
const mockGetGroupWorkspaceData = vi.fn();
const mockBuildAdminDigestData = vi.fn();
const mockServiceFrom = vi.fn();
const mockStorageDownload = vi.fn();
const mockStorageRemove = vi.fn();
const mockUpdateUserById = vi.fn();
const mockSignInWithPassword = vi.fn();

vi.mock('@/lib/data/auth', () => ({
  requireApiUser: (...args: unknown[]) => mockRequireApiUser(...args),
  verifyGroupAccess: (...args: unknown[]) => mockVerifyGroupAccess(...args),
  getHomePathForRole: (role: string) =>
    role === 'admin' ? '/admin' : role === 'employee' ? '/app' : '/portal',
}));

vi.mock('@/lib/data/queries', () => ({
  getGroupWorkspaceData: (...args: unknown[]) => mockGetGroupWorkspaceData(...args),
  buildAdminDigestData: (...args: unknown[]) => mockBuildAdminDigestData(...args),
}));

vi.mock('@/lib/supabase/server', () => ({
  createServiceSupabaseClient: () => ({
    from: (...args: unknown[]) => mockServiceFrom(...args),
    auth: {
      admin: {
        createUser: vi.fn(),
        deleteUser: vi.fn(),
        updateUserById: (...args: unknown[]) => mockUpdateUserById(...args),
      },
    },
    storage: {
      from: () => ({
        download: (...args: unknown[]) => mockStorageDownload(...args),
        remove: (...args: unknown[]) => mockStorageRemove(...args),
      }),
    },
  }),
  createServerSupabaseClient: async () => ({
    auth: {
      signInWithPassword: (...args: unknown[]) => mockSignInWithPassword(...args),
    },
  }),
}));

vi.mock('@/lib/security/audit', () => ({
  logAuditEvent: vi.fn(async () => {}),
}));

const GROUP_UUID = '550e8400-e29b-41d4-a716-446655440000';
const ATT_UUID = '660e8400-e29b-41d4-a716-446655440000';

describe('API route RBAC, privacy & single-admin security guards', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://demo.supabase.co';
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = 'anon-key';
    process.env.SUPABASE_SERVICE_ROLE_KEY = 'service-role-key';
    process.env.MESSAGE_ENCRYPTION_KEY = crypto.randomBytes(32).toString('base64');
    process.env.INVITE_SIGNING_SECRET = crypto.randomBytes(32).toString('base64');
    process.env.ADMIN_SETUP_SECRET = 'super-strong-setup-passphrase';
    process.env.ADMIN_EMAIL = 'founder@agency.com';
    process.env.CRON_SECRET = 'cron-secret-value-123456';
  });

  it('rejects /api/setup with invalid setupSecret or non-matching ADMIN_EMAIL', async () => {
    const { POST } = await import('@/app/api/setup/route');

    const badSecretReq = new Request('http://localhost/api/setup', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'founder@agency.com',
        displayName: 'Admin',
        password: 'StrongPassword123',
        setupSecret: 'wrong-secret',
      }),
    });
    const res1 = await POST(badSecretReq);
    expect(res1.status).toBe(403);

    const badEmailReq = new Request('http://localhost/api/setup', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'attacker@evil.com',
        displayName: 'Admin',
        password: 'StrongPassword123',
        setupSecret: process.env.ADMIN_SETUP_SECRET,
      }),
    });
    const res2 = await POST(badEmailReq);
    expect(res2.status).toBe(403);
  });

  it('locks /api/setup permanently once a single admin already exists', async () => {
    const { POST } = await import('@/app/api/setup/route');

    mockServiceFrom.mockReturnValue({
      select: () => ({
        eq: async () => ({ count: 1 }),
      }),
    });

    const req = new Request('http://localhost/api/setup', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'founder@agency.com',
        displayName: 'Admin',
        password: 'StrongPassword123',
        setupSecret: process.env.ADMIN_SETUP_SECRET,
      }),
    });
    const res = await POST(req);
    expect(res.status).toBe(409);
  });

  it('blocks clients from posting internal notes in /api/groups/[id]/messages', async () => {
    const { POST } = await import('@/app/api/groups/[id]/messages/route');

    mockRequireApiUser.mockResolvedValue({
      ok: true,
      ctx: {
        userId: 'client-1',
        profile: { id: 'client-1', display_name: 'Client A', role: 'client', status: 'active' },
      },
    });
    mockVerifyGroupAccess.mockResolvedValue({ allowed: true, groupArchived: false });

    const req = new Request(`http://localhost/api/groups/${GROUP_UUID}/messages`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        content: 'Trying to inject internal note',
        isInternal: true,
      }),
    });

    const res = await POST(req, { params: Promise.resolve({ id: GROUP_UUID }) });
    expect(res.status).toBe(403);
  });

  it('blocks non-members from reading group messages and rejects malformed UUIDs', async () => {
    const { GET } = await import('@/app/api/groups/[id]/messages/route');

    mockRequireApiUser.mockResolvedValue({
      ok: true,
      ctx: {
        userId: 'client-2',
        profile: { id: 'client-2', display_name: 'Client B', role: 'client', status: 'active' },
      },
    });

    const badUuidRes = await GET(new Request('http://localhost/api/groups/bad/messages'), {
      params: Promise.resolve({ id: 'bad-id' }),
    });
    expect(badUuidRes.status).toBe(400);

    mockVerifyGroupAccess.mockResolvedValue({ allowed: false });
    const deniedRes = await GET(
      new Request(`http://localhost/api/groups/${GROUP_UUID}/messages`),
      { params: Promise.resolve({ id: GROUP_UUID }) }
    );
    expect(deniedRes.status).toBe(403);
  });

  it('blocks clients from downloading internal attachments and enforces nosniff + attachment disposition', async () => {
    const { GET } = await import('@/app/api/attachments/[id]/route');

    mockServiceFrom.mockReturnValue({
      select: () => ({
        eq: () => ({
          maybeSingle: async () => ({
            data: {
              id: ATT_UUID,
              group_id: GROUP_UUID,
              storage_path: `groups/${GROUP_UUID}/file.txt`,
              filename: 'internal-notes.txt',
              mime_type: 'text/plain',
              is_internal: true,
            },
          }),
        }),
      }),
    });

    mockRequireApiUser.mockResolvedValue({
      ok: true,
      ctx: {
        userId: 'client-1',
        profile: { id: 'client-1', display_name: 'Client A', role: 'client', status: 'active' },
      },
    });

    const clientRes = await GET(new Request(`http://localhost/api/attachments/${ATT_UUID}`), {
      params: Promise.resolve({ id: ATT_UUID }),
    });
    expect(clientRes.status).toBe(403);

    // Employee in group succeeds with hardened download headers
    mockRequireApiUser.mockResolvedValue({
      ok: true,
      ctx: {
        userId: 'emp-1',
        profile: { id: 'emp-1', display_name: 'Engineer', role: 'employee', status: 'active' },
      },
    });
    mockVerifyGroupAccess.mockResolvedValue({ allowed: true });
    mockStorageDownload.mockResolvedValue({
      data: new Blob(['internal trace'], { type: 'text/plain' }),
      error: null,
    });

    const empRes = await GET(new Request(`http://localhost/api/attachments/${ATT_UUID}`), {
      params: Promise.resolve({ id: ATT_UUID }),
    });
    expect(empRes.status).toBe(200);
    expect(empRes.headers.get('Content-Disposition')).toBe(
      'attachment; filename="internal-notes.txt"'
    );
    expect(empRes.headers.get('X-Content-Type-Options')).toBe('nosniff');
  });

  it('rejects invite claim when email does not match email-locked invitation', async () => {
    const { POST } = await import('@/app/api/invites/accept/route');
    const rawToken = 'valid-token-string-with-sufficient-entropy-12345';
    const tokenHash = hashInviteToken(rawToken);
    const expectedHmac = hmacEmail('alice@client.com');

    mockServiceFrom.mockImplementation((table: string) => {
      if (table === 'invitations') {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({
                data: {
                  id: 'inv-1',
                  token_hash: tokenHash,
                  role: 'client',
                  group_id: GROUP_UUID,
                  display_name: 'Client Alice',
                  name_locked: true,
                  email_hmac: expectedHmac,
                  require_email_match: true,
                  expires_at: new Date(Date.now() + 60_000).toISOString(),
                  used_at: null,
                  revoked_at: null,
                  created_by: 'admin-1',
                },
              }),
            }),
          }),
        };
      }
      return {};
    });

    const req = new Request('http://localhost/api/invites/accept', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        token: rawToken,
        email: 'wrong-person@attacker.com',
        password: 'StrongPassword123',
      }),
    });

    const res = await POST(req);
    expect(res.status).toBe(403);
  });

  it('rejects /api/cron/digest without matching Bearer CRON_SECRET', async () => {
    const { GET } = await import('@/app/api/cron/digest/route');

    const badRes = await GET(
      new Request('http://localhost/api/cron/digest', {
        headers: { Authorization: 'Bearer wrong' },
      })
    );
    expect(badRes.status).toBe(401);

    mockBuildAdminDigestData.mockResolvedValue({
      adminUserId: 'admin-1',
      adminEmail: 'founder@agency.com',
      digest: {
        generatedAt: new Date().toISOString(),
        activeGroupCount: 1,
        openTicketCount: 0,
        slaBreachedGroups: [],
        unreadByAdminCount: 0,
      },
    });
    const okRes = await GET(
      new Request('http://localhost/api/cron/digest', {
        headers: { Authorization: `Bearer ${process.env.CRON_SECRET}` },
      })
    );
    expect(okRes.status).toBe(200);
  });

  it('rejects password reset token claims with mismatched account email or non-admin reset link requests', async () => {
    const { POST: createReset } = await import(
      '@/app/api/admin/members/[id]/reset-link/route'
    );
    mockRequireApiUser.mockResolvedValue({
      ok: false,
      status: 403,
      error: 'Forbidden for your role.',
    });

    const nonAdminRes = await createReset(
      new Request(`http://localhost/api/admin/members/${ATT_UUID}/reset-link`, {
        method: 'POST',
      }),
      { params: Promise.resolve({ id: ATT_UUID }) }
    );
    expect(nonAdminRes.status).toBe(403);

    const { POST: consumeReset } = await import('@/app/api/auth/reset-password/route');
    const rawReset = 'reset-token-with-sufficient-entropy-123456';
    const resetHash = hashPasswordResetToken(rawReset);
    const expectedHmac = hmacEmail('client@acme.com');

    mockServiceFrom.mockImplementation((table: string) => {
      if (table === 'password_reset_tokens') {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({
                data: {
                  id: 'rst-1',
                  user_id: 'client-1',
                  token_hash: resetHash,
                  expires_at: new Date(Date.now() + 60_000).toISOString(),
                  used_at: null,
                },
              }),
            }),
          }),
        };
      }
      if (table === 'private_user_contacts') {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({
                data: { email_hmac: expectedHmac },
              }),
            }),
          }),
        };
      }
      return {};
    });

    const badEmailRes = await consumeReset(
      new Request('http://localhost/api/auth/reset-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          token: rawReset,
          email: 'other@attacker.com',
          newPassword: 'StrongNewPassword123',
        }),
      })
    );
    expect(badEmailRes.status).toBe(403);
  });

  it('enforces per-account HMAC rate limiting even across rotating IPs', async () => {
    const { POST } = await import('@/app/api/auth/login/route');
    mockSignInWithPassword.mockResolvedValue({
      data: { user: null },
      error: { message: 'Invalid login credentials' },
    });

    const targetEmail = `target-${crypto.randomBytes(6).toString('hex')}@client.com`;
    let lastStatus = 0;

    for (let i = 1; i <= 11; i++) {
      const res = await POST(
        new Request('http://localhost/api/auth/login', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-forwarded-for': `203.0.113.${i}`,
          },
          body: JSON.stringify({
            email: targetEmail,
            password: 'WrongPassword123',
          }),
        })
      );
      lastStatus = res.status;
    }

    expect(lastStatus).toBe(429);
  });

  it('synchronizes Supabase Auth ban_duration when admin suspends or restores a member', async () => {
    const { PATCH } = await import('@/app/api/admin/members/[id]/route');

    mockRequireApiUser.mockResolvedValue({
      ok: true,
      ctx: {
        userId: 'admin-1',
        profile: { id: 'admin-1', display_name: 'Admin', role: 'admin', status: 'active' },
      },
    });

    mockUpdateUserById.mockResolvedValue({ error: null });
    mockServiceFrom.mockImplementation(() => ({
      select: () => ({
        eq: () => ({
          maybeSingle: async () => ({
            data: { id: GROUP_UUID, role: 'client' },
          }),
        }),
      }),
      update: () => ({
        eq: () => ({
          select: () => ({
            single: async () => ({
              data: {
                id: GROUP_UUID,
                display_name: 'Client A',
                role: 'client',
                status: 'suspended',
                name_locked: true,
              },
              error: null,
            }),
          }),
        }),
      }),
    }));

    const suspendRes = await PATCH(
      new Request(`http://localhost/api/admin/members/${GROUP_UUID}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: 'suspended' }),
      }),
      { params: Promise.resolve({ id: GROUP_UUID }) }
    );

    expect(suspendRes.status).toBe(200);
    expect(mockUpdateUserById).toHaveBeenCalledWith(GROUP_UUID, {
      ban_duration: '876000h',
    });

    const restoreRes = await PATCH(
      new Request(`http://localhost/api/admin/members/${GROUP_UUID}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: 'active' }),
      }),
      { params: Promise.resolve({ id: GROUP_UUID }) }
    );

    expect(restoreRes.status).toBe(200);
    expect(mockUpdateUserById).toHaveBeenCalledWith(GROUP_UUID, {
      ban_duration: 'none',
    });
  });

  it('restricts /api/admin/security-check to admin and validates live crypto posture', async () => {
    const { GET } = await import('@/app/api/admin/security-check/route');

    mockRequireApiUser.mockResolvedValue({
      ok: false,
      status: 403,
      error: 'Forbidden for your role.',
    });
    const denied = await GET();
    expect(denied.status).toBe(403);

    mockRequireApiUser.mockResolvedValue({
      ok: true,
      ctx: {
        userId: 'admin-1',
        profile: { id: 'admin-1', display_name: 'Admin', role: 'admin', status: 'active' },
      },
    });
    mockServiceFrom.mockReturnValue({
      select: () => ({
        eq: async () => ({ count: 1, error: null }),
      }),
    });

    const okRes = await GET();
    expect(okRes.status).toBe(200);
    const body = await okRes.json();
    expect(body.overallOk).toBe(true);
  });

  it('supports HTTP 206 range streaming for inline video while refusing inline disposition for text/non-media', async () => {
    const { GET } = await import('@/app/api/attachments/[id]/route');

    mockRequireApiUser.mockResolvedValue({
      ok: true,
      ctx: {
        userId: 'client-1',
        profile: { id: 'client-1', display_name: 'Client A', role: 'client', status: 'active' },
      },
    });
    mockVerifyGroupAccess.mockResolvedValue({ allowed: true });

    // 1. Public MP4 video with ?inline=1 + Range request -> 206 Partial Content & inline
    mockServiceFrom.mockReturnValue({
      select: () => ({
        eq: () => ({
          maybeSingle: async () => ({
            data: {
              id: ATT_UUID,
              group_id: GROUP_UUID,
              storage_path: `groups/${GROUP_UUID}/clip.mp4`,
              filename: 'clip.mp4',
              mime_type: 'video/mp4',
              is_internal: false,
            },
          }),
        }),
      }),
    });
    mockStorageDownload.mockResolvedValue({
      data: new Blob([new Uint8Array([0, 1, 2, 3, 4, 5, 6, 7])], { type: 'video/mp4' }),
      error: null,
    });

    const videoRes = await GET(
      new Request(`http://localhost/api/attachments/${ATT_UUID}?inline=1`, {
        headers: { Range: 'bytes=0-3' },
      }),
      { params: Promise.resolve({ id: ATT_UUID }) }
    );
    expect(videoRes.status).toBe(206);
    expect(videoRes.headers.get('Content-Disposition')).toBe('inline; filename="clip.mp4"');
    expect(videoRes.headers.get('Content-Range')).toBe('bytes 0-3/8');
    expect(videoRes.headers.get('Accept-Ranges')).toBe('bytes');

    // 2. Text file even with ?inline=1 -> forced attachment disposition
    mockServiceFrom.mockReturnValue({
      select: () => ({
        eq: () => ({
          maybeSingle: async () => ({
            data: {
              id: ATT_UUID,
              group_id: GROUP_UUID,
              storage_path: `groups/${GROUP_UUID}/notes.txt`,
              filename: 'notes.txt',
              mime_type: 'text/plain',
              is_internal: false,
            },
          }),
        }),
      }),
    });
    mockStorageDownload.mockResolvedValue({
      data: new Blob(['hello'], { type: 'text/plain' }),
      error: null,
    });

    const txtRes = await GET(
      new Request(`http://localhost/api/attachments/${ATT_UUID}?inline=1`),
      { params: Promise.resolve({ id: ATT_UUID }) }
    );
    expect(txtRes.status).toBe(200);
    expect(txtRes.headers.get('Content-Disposition')).toBe('attachment; filename="notes.txt"');
  });

  it('allows only admin to delete a group and cleans up its private storage attachments', async () => {
    const { DELETE } = await import('@/app/api/admin/groups/[id]/route');

    mockRequireApiUser.mockResolvedValue({
      ok: false,
      status: 403,
      error: 'Forbidden for your role.',
    });
    const forbiddenRes = await DELETE(
      new Request(`http://localhost/api/admin/groups/${GROUP_UUID}`, { method: 'DELETE' }),
      { params: Promise.resolve({ id: GROUP_UUID }) }
    );
    expect(forbiddenRes.status).toBe(403);

    mockRequireApiUser.mockResolvedValue({
      ok: true,
      ctx: {
        userId: 'admin-1',
        profile: { id: 'admin-1', display_name: 'Admin', role: 'admin', status: 'active' },
      },
    });
    mockStorageRemove.mockResolvedValue({ data: [], error: null });
    mockServiceFrom.mockImplementation((table: string) => {
      if (table === 'groups') {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({
                data: { id: GROUP_UUID, name: 'Test Project', project_code: 'test-proj' },
              }),
            }),
          }),
          delete: () => ({
            eq: async () => ({ error: null }),
          }),
        };
      }
      if (table === 'attachments') {
        return {
          select: () => ({
            eq: async () => ({
              data: [
                { storage_path: `groups/${GROUP_UUID}/photo.png` },
                { storage_path: `groups/${GROUP_UUID}/clip.mp4` },
              ],
            }),
          }),
        };
      }
      return {};
    });

    const delRes = await DELETE(
      new Request(`http://localhost/api/admin/groups/${GROUP_UUID}`, { method: 'DELETE' }),
      { params: Promise.resolve({ id: GROUP_UUID }) }
    );
    expect(delRes.status).toBe(200);
    expect(mockStorageRemove).toHaveBeenCalledWith([
      `groups/${GROUP_UUID}/photo.png`,
      `groups/${GROUP_UUID}/clip.mp4`,
    ]);
  });

  it('rejects malformed UUIDs and cross-group or non-team assignees on ticket PATCH', async () => {
    const { PATCH } = await import('@/app/api/groups/[id]/tickets/[ticketId]/route');

    const TICKET_UUID = '770e8400-e29b-41d4-a716-446655440000';
    const CLIENT_UUID = '880e8400-e29b-41d4-a716-446655440000';
    const OUTSIDE_EMP_UUID = '990e8400-e29b-41d4-a716-446655440000';
    const MEMBER_EMP_UUID = 'aa0e8400-e29b-41d4-a716-446655440000';

    mockRequireApiUser.mockResolvedValue({
      ok: true,
      ctx: {
        userId: 'admin-1',
        profile: { id: 'admin-1', display_name: 'Admin', role: 'admin', status: 'active' },
      },
    });
    mockVerifyGroupAccess.mockResolvedValue({ allowed: true });

    // 1. Invalid UUIDs -> 400 before touching database
    const badUuidRes = await PATCH(
      new Request(`http://localhost/api/groups/not-a-uuid/tickets/${TICKET_UUID}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: 'in_progress' }),
      }),
      { params: Promise.resolve({ id: 'not-a-uuid', ticketId: TICKET_UUID }) }
    );
    expect(badUuidRes.status).toBe(400);

    // 2. Assigning a client account -> 400
    mockServiceFrom.mockImplementation((table: string) => {
      if (table === 'profiles') {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({
                data: { id: CLIENT_UUID, role: 'client', status: 'active' },
              }),
            }),
          }),
        };
      }
      return {};
    });

    const clientAssignRes = await PATCH(
      new Request(`http://localhost/api/groups/${GROUP_UUID}/tickets/${TICKET_UUID}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ assignedTo: CLIENT_UUID }),
      }),
      { params: Promise.resolve({ id: GROUP_UUID, ticketId: TICKET_UUID }) }
    );
    expect(clientAssignRes.status).toBe(400);

    // 3. Cross-group employee (not a member of GROUP_UUID) -> 400 IDOR block
    mockServiceFrom.mockImplementation((table: string) => {
      if (table === 'profiles') {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({
                data: { id: OUTSIDE_EMP_UUID, role: 'employee', status: 'active' },
              }),
            }),
          }),
        };
      }
      if (table === 'group_members') {
        return {
          select: () => ({
            eq: () => ({
              eq: () => ({
                maybeSingle: async () => ({ data: null }),
              }),
            }),
          }),
        };
      }
      return {};
    });

    const crossGroupRes = await PATCH(
      new Request(`http://localhost/api/groups/${GROUP_UUID}/tickets/${TICKET_UUID}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ assignedTo: OUTSIDE_EMP_UUID }),
      }),
      { params: Promise.resolve({ id: GROUP_UUID, ticketId: TICKET_UUID }) }
    );
    expect(crossGroupRes.status).toBe(400);

    // 4. Valid active employee member of GROUP_UUID -> 200
    mockServiceFrom.mockImplementation((table: string) => {
      if (table === 'profiles') {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({
                data: { id: MEMBER_EMP_UUID, role: 'employee', status: 'active' },
              }),
            }),
          }),
        };
      }
      if (table === 'group_members') {
        return {
          select: () => ({
            eq: () => ({
              eq: () => ({
                maybeSingle: async () => ({ data: { user_id: MEMBER_EMP_UUID } }),
              }),
            }),
          }),
        };
      }
      if (table === 'tickets') {
        return {
          update: () => ({
            eq: () => ({
              eq: () => ({
                select: () => ({
                  maybeSingle: async () => ({
                    data: {
                      id: TICKET_UUID,
                      status: 'open',
                      priority: 'normal',
                      assigned_to: MEMBER_EMP_UUID,
                      resolved_at: null,
                    },
                    error: null,
                  }),
                }),
              }),
            }),
          }),
        };
      }
      return {};
    });

    const okRes = await PATCH(
      new Request(`http://localhost/api/groups/${GROUP_UUID}/tickets/${TICKET_UUID}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ assignedTo: MEMBER_EMP_UUID }),
      }),
      { params: Promise.resolve({ id: GROUP_UUID, ticketId: TICKET_UUID }) }
    );
    expect(okRes.status).toBe(200);
  });

  it('enforces auth, suspension checks, and role/internal privacy on /api/mobile/notifications', async () => {
    const { signMobileFeedToken, encryptText } = await import('@/lib/security/crypto');
    const { GET } = await import('@/app/api/mobile/notifications/route');

    // 1. Missing or invalid token -> 401
    const noAuthRes = await GET(new Request('http://localhost/api/mobile/notifications'));
    expect(noAuthRes.status).toBe(401);

    const badAuthRes = await GET(
      new Request('http://localhost/api/mobile/notifications', {
        headers: { Authorization: 'Bearer v1.bad.0000' },
      })
    );
    expect(badAuthRes.status).toBe(401);

    // 2. Suspended user token -> 403
    const suspendedToken = signMobileFeedToken({ userId: 'client-1', role: 'client' });
    mockServiceFrom.mockImplementation((table: string) => {
      if (table === 'profiles') {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({
                data: { id: 'client-1', role: 'client', status: 'suspended' },
              }),
            }),
          }),
        };
      }
      return {};
    });
    const suspRes = await GET(
      new Request('http://localhost/api/mobile/notifications', {
        headers: { Authorization: `Bearer ${suspendedToken}` },
      })
    );
    expect(suspRes.status).toBe(403);

    // 3. Active admin receives both message alerts and login alerts without exposing real emails
    const adminToken = signMobileFeedToken({ userId: 'admin-1', role: 'admin' });
    const nowIso = new Date().toISOString();
    const cipherMsg = encryptText('Client deliverable uploaded', process.env.MESSAGE_ENCRYPTION_KEY);

    mockServiceFrom.mockImplementation((table: string) => {
      if (table === 'profiles') {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({
                data: { id: 'admin-1', role: 'admin', status: 'active' },
              }),
            }),
            in: async () => ({
              data: [{ id: 'client-1', display_name: 'Client Alpha', role: 'client' }],
            }),
          }),
        };
      }
      if (table === 'messages') {
        return {
          select: () => ({
            gt: () => ({
              neq: () => ({
                eq: () => ({
                  order: () => ({
                    limit: async () => ({
                      data: [
                        {
                          id: 'msg-1',
                          group_id: GROUP_UUID,
                          sender_id: 'client-1',
                          encrypted_content: cipherMsg,
                          is_internal: false,
                          redacted: false,
                          created_at: nowIso,
                        },
                      ],
                    }),
                  }),
                }),
              }),
            }),
          }),
        };
      }
      if (table === 'audit_log') {
        return {
          select: () => ({
            in: () => ({
              gt: () => ({
                order: () => ({
                  limit: async () => ({
                    data: [
                      {
                        id: 'audit-1',
                        actor_id: 'client-1',
                        action: 'auth.login',
                        metadata: { role: 'client' },
                        created_at: nowIso,
                      },
                    ],
                  }),
                }),
              }),
            }),
          }),
        };
      }
      if (table === 'groups') {
        return {
          select: () => ({
            in: async () => ({
              data: [{ id: GROUP_UUID, name: 'Alpha Room', archived: false }],
            }),
          }),
        };
      }
      return {};
    });

    process.env.ADMIN_EMAIL = '';
    const adminRes = await GET(
      new Request('http://localhost/api/mobile/notifications', {
        headers: { Authorization: `Bearer ${adminToken}` },
      })
    );
    expect(adminRes.status).toBe(200);
    const body = await adminRes.json();
    expect(body.events).toHaveLength(2);
    expect(body.events.map((e: { kind: string }) => e.kind).sort()).toEqual(['login', 'message']);
    expect(JSON.stringify(body)).not.toContain('realEmail');
  });
});
