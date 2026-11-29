import type {
  AttachmentDTO,
  PublicMemberDTO,
  ThreadMessageDTO,
  UserRole,
  UserStatus,
} from '@/lib/data/types';

export interface RawProfileRow {
  id: string;
  display_name: string;
  role: UserRole;
  status: UserStatus;
  [key: string]: unknown;
}

export interface RawMessageRow {
  id: string;
  group_id: string;
  ticket_id: string | null;
  sender_id: string;
  content_plaintext: string;
  is_internal: boolean;
  source: 'web' | 'email_relay';
  redacted: boolean;
  read_by_admin: boolean;
  created_at: string;
  [key: string]: unknown;
}

export interface RawAttachmentRow {
  id: string;
  message_id: string | null;
  filename: string;
  mime_type: string;
  size_bytes: number;
  is_internal: boolean;
  [key: string]: unknown;
}

/**
 * Strips any accidental extra fields (e.g., emails or internal metadata) before
 * sending member profiles to client or employee UI components.
 */
export function toPublicMemberDTO(row: RawProfileRow): PublicMemberDTO {
  return {
    id: row.id,
    displayName: row.display_name,
    role: row.role,
    status: row.status,
  };
}

/**
 * Projects message rows into safe ThreadMessageDTO objects, enforcing
 * role-based internal-note and attachment redaction in application memory
 * as defense-in-depth on top of database RLS.
 */
export function toThreadMessagesDTO(params: {
  viewerRole: UserRole;
  messages: RawMessageRow[];
  profilesById: Map<string, PublicMemberDTO>;
  attachmentsByMessageId: Map<string, RawAttachmentRow[]>;
}): ThreadMessageDTO[] {
  const allowInternal =
    params.viewerRole === 'admin' || params.viewerRole === 'employee';

  const result: ThreadMessageDTO[] = [];

  for (const msg of params.messages) {
    if (msg.is_internal && !allowInternal) {
      continue;
    }

    const sender = params.profilesById.get(msg.sender_id);
    const rawAttachments = params.attachmentsByMessageId.get(msg.id) ?? [];

    const visibleAttachments: AttachmentDTO[] = rawAttachments
      .filter((att) => allowInternal || !att.is_internal)
      .map((att) => ({
        id: att.id,
        filename: att.filename,
        mimeType: att.mime_type,
        sizeBytes: att.size_bytes,
        isInternal: att.is_internal,
      }));

    result.push({
      id: msg.id,
      groupId: msg.group_id,
      ticketId: msg.ticket_id,
      senderId: msg.sender_id,
      senderDisplayName: sender?.displayName ?? 'Workspace Member',
      senderRole: sender?.role ?? 'client',
      content: msg.redacted ? '[Message redacted by admin]' : msg.content_plaintext,
      isInternal: msg.is_internal,
      source: msg.source,
      redacted: msg.redacted,
      readByAdmin: msg.read_by_admin,
      createdAt: msg.created_at,
      attachments: visibleAttachments,
    });
  }

  return result;
}
