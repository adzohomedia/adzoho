import { NextResponse } from 'next/server';
import { isServerConfigured } from '@/lib/security/env';
import { createServiceSupabaseClient } from '@/lib/supabase/server';

export async function GET() {
  const configured = isServerConfigured();
  let databaseReady = false;
  let adminInitialized = false;

  if (configured) {
    try {
      const service = createServiceSupabaseClient();
      const { count, error } = await service
        .from('profiles')
        .select('id', { count: 'exact', head: true })
        .eq('role', 'admin');

      if (!error) {
        databaseReady = true;
        adminInitialized = (count ?? 0) > 0;
      }
    } catch {
      databaseReady = false;
    }
  }

  return NextResponse.json({
    ok: true,
    configured,
    databaseReady,
    adminInitialized,
    emailProviderConfigured: Boolean(process.env.RESEND_API_KEY),
    inboundRelayConfigured: Boolean(
      process.env.INBOUND_RELAY_SECRET || process.env.RESEND_WEBHOOK_SECRET
    ),
  });
}
