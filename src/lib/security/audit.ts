import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';

export type AuditAction =
  | 'admin.bootstrapped'
  | 'auth.login'
  | 'auth.logout'
  | 'auth.mfa_challenged'
  | 'auth.mfa_enrolled'
  | 'auth.mfa_verified'
  | 'auth.mfa_removed'
  | 'invite.created'
  | 'invite.accepted'
  | 'invite.revoked'
  | 'group.created'
  | 'group.updated'
  | 'group.deleted'
  | 'group.member_added'
  | 'group.member_removed'
  | 'member.updated'
  | 'message.sent'
  | 'message.redacted'
  | 'ticket.created'
  | 'ticket.updated'
  | 'attachment.uploaded'
  | 'relay.inbound'
  | 'digest.sent'
  | 'password.changed'
  | 'password.reset_created'
  | 'password.reset_completed';

export async function logAuditEvent(
  serviceClient: SupabaseClient,
  params: {
    actorId: string | null;
    action: AuditAction;
    targetType: string;
    targetId?: string | null;
    metadata?: Record<string, unknown>;
  }
): Promise<void> {
  try {
    await serviceClient.from('audit_log').insert({
      actor_id: params.actorId,
      action: params.action,
      target_type: params.targetType,
      target_id: params.targetId ?? null,
      metadata: params.metadata ?? {},
    });
  } catch {
    // Audit write failure should not crash user flow, though in prod log alerts
  }
}
