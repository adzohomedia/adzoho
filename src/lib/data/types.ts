export type UserRole = 'admin' | 'employee' | 'client';
export type UserStatus = 'active' | 'suspended';
export type TicketStatus = 'open' | 'in_progress' | 'waiting_client' | 'resolved';
export type TicketPriority = 'normal' | 'urgent';

export interface ProfileRecord {
  id: string;
  display_name: string;
  role: UserRole;
  status: UserStatus;
  name_locked: boolean;
  created_at: string;
  updated_at: string;
}

export interface PublicMemberDTO {
  id: string;
  displayName: string;
  role: UserRole;
  status: UserStatus;
}

export interface AdminMemberDTO extends PublicMemberDTO {
  realEmail: string;
  nameLocked: boolean;
  groupCount: number;
  groups: Array<{ id: string; name: string }>;
  createdAt: string;
}

export interface ReadReceiptDTO {
  userId: string;
  displayName: string;
  role: UserRole;
  lastReadAt: string;
}

export interface AdminDigestSummary {
  generatedAt: string;
  activeGroupCount: number;
  openTicketCount: number;
  slaBreachedGroups: Array<{
    id: string;
    name: string;
    slaHours: number;
    awaitingReplySince: string;
  }>;
  unreadByAdminCount: number;
}

export interface AttachmentDTO {
  id: string;
  filename: string;
  mimeType: string;
  sizeBytes: number;
  isInternal: boolean;
}

export interface ThreadMessageDTO {
  id: string;
  groupId: string;
  ticketId: string | null;
  senderId: string;
  senderDisplayName: string;
  senderRole: UserRole;
  content: string;
  isInternal: boolean;
  source: 'web' | 'email_relay';
  redacted: boolean;
  readByAdmin: boolean;
  createdAt: string;
  attachments: AttachmentDTO[];
}

export interface TicketDTO {
  id: string;
  groupId: string;
  title: string;
  status: TicketStatus;
  priority: TicketPriority;
  raisedById: string;
  raisedByName: string;
  assignedToId: string | null;
  assignedToName: string | null;
  createdAt: string;
  updatedAt: string;
  resolvedAt: string | null;
}

export interface GroupSummaryDTO {
  id: string;
  name: string;
  projectCode: string;
  description: string;
  slaHours: number;
  archived: boolean;
  memberCount: number;
  openTicketsCount: number;
  unreadCount: number;
  lastActivityAt: string;
  lastMessagePreview?: string | null;
  lastMessageSenderName?: string | null;
  awaitingReplySince: string | null;
  slaBreached: boolean;
  relayAddress?: string | null;
}

export interface AdminInviteDTO {
  id: string;
  role: 'employee' | 'client';
  displayName: string;
  nameLocked: boolean;
  requireEmailMatch: boolean;
  realEmail: string | null;
  groupId: string | null;
  groupName: string | null;
  expiresAt: string;
  isExpired: boolean;
  usedAt: string | null;
  revokedAt: string | null;
  createdAt: string;
}

export interface AuditLogDTO {
  id: string;
  actorDisplayName: string;
  actorRole: UserRole | null;
  action: string;
  targetType: string;
  targetId: string | null;
  metadata: Record<string, unknown>;
  createdAt: string;
}

export interface CrossGroupTicketDTO extends TicketDTO {
  groupName: string;
  projectCode: string;
}
