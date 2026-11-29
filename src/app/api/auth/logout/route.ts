import { NextResponse } from 'next/server';
import {
  createServerSupabaseClient,
  createServiceSupabaseClient,
} from '@/lib/supabase/server';
import { logAuditEvent } from '@/lib/security/audit';
import { isServerConfigured } from '@/lib/security/env';

export async function POST() {
  if (isServerConfigured()) {
    const supabase = await createServerSupabaseClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (user) {
      const service = createServiceSupabaseClient();
      await logAuditEvent(service, {
        actorId: user.id,
        action: 'auth.logout',
        targetType: 'profile',
        targetId: user.id,
      });
    }

    await supabase.auth.signOut();
  }

  const response = NextResponse.json({ ok: true });
  response.headers.set('Clear-Site-Data', '"cookies", "storage", "cache"');
  return response;
}
