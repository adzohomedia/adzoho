import { describe, expect, it } from 'vitest';
import { toPublicMemberDTO, toThreadMessagesDTO } from '@/lib/data/dto';
import type { PublicMemberDTO } from '@/lib/data/types';

describe('Zero-email-leak & internal-note DTO boundaries', () => {
  it('strips extra fields such as real_email when projecting public members', () => {
    const dto = toPublicMemberDTO({
      id: 'u-1',
      display_name: 'Backend Lead',
      role: 'employee',
      status: 'active',
      real_email: 'secret@agency.internal',
      encrypted_email: 'enc:v1:abc',
    });

    expect(dto).toEqual({
      id: 'u-1',
      displayName: 'Backend Lead',
      role: 'employee',
      status: 'active',
    });
    expect(Object.keys(dto)).not.toContain('real_email');
    expect(Object.keys(dto)).not.toContain('encrypted_email');
  });

  it('hides internal notes and internal attachments from client viewers', () => {
    const profiles = new Map<string, PublicMemberDTO>([
      [
        'emp-1',
        { id: 'emp-1', displayName: 'Team Engineer', role: 'employee', status: 'active' },
      ],
      [
        'cli-1',
        { id: 'cli-1', displayName: 'Client Lead', role: 'client', status: 'active' },
      ],
    ]);

    const attachmentsByMessageId = new Map([
      [
        'msg-public',
        [
          {
            id: 'att-1',
            message_id: 'msg-public',
            filename: 'fix-preview.png',
            mime_type: 'image/png',
            size_bytes: 2048,
            is_internal: false,
          },
          {
            id: 'att-2',
            message_id: 'msg-public',
            filename: 'internal-stacktrace.txt',
            mime_type: 'text/plain',
            size_bytes: 512,
            is_internal: true,
          },
        ],
      ],
      [
        'msg-internal',
        [
          {
            id: 'att-3',
            message_id: 'msg-internal',
            filename: 'secret-notes.pdf',
            mime_type: 'application/pdf',
            size_bytes: 4096,
            is_internal: true,
          },
        ],
      ],
    ]);

    const rawMessages = [
      {
        id: 'msg-public',
        group_id: 'grp-1',
        ticket_id: null,
        sender_id: 'emp-1',
        content_plaintext: 'We deployed the staging fix.',
        is_internal: false,
        source: 'web' as const,
        redacted: false,
        read_by_admin: true,
        created_at: '2026-11-28T10:00:00Z',
      },
      {
        id: 'msg-internal',
        group_id: 'grp-1',
        ticket_id: null,
        sender_id: 'emp-1',
        content_plaintext: 'Internal: check billing limit before Friday.',
        is_internal: true,
        source: 'web' as const,
        redacted: false,
        read_by_admin: false,
        created_at: '2026-11-28T10:05:00Z',
      },
    ];

    const clientView = toThreadMessagesDTO({
      viewerRole: 'client',
      messages: rawMessages,
      profilesById: profiles,
      attachmentsByMessageId,
    });

    expect(clientView).toHaveLength(1);
    expect(clientView[0]?.id).toBe('msg-public');
    expect(clientView[0]?.attachments.map((a) => a.id)).toEqual(['att-1']);

    const employeeView = toThreadMessagesDTO({
      viewerRole: 'employee',
      messages: rawMessages,
      profilesById: profiles,
      attachmentsByMessageId,
    });

    expect(employeeView).toHaveLength(2);
    expect(employeeView[1]?.isInternal).toBe(true);
    expect(employeeView[1]?.attachments.map((a) => a.id)).toEqual(['att-3']);
  });
});
