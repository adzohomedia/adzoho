import { NextResponse } from 'next/server';
import { isServerConfigured } from '@/lib/security/env';
import { createServiceSupabaseClient } from '@/lib/supabase/server';

export async function GET() {
  const configured = isServerConfigured();
  let databaseReady = false;

  if (configured) {
    try {
      const service = createServiceSupabaseClient();
      const { error } = await service
        .from('profiles')
        .select('id', { count: 'exact', head: true })
        .eq('role', 'admin');

      if (!error) {
        databaseReady = true;
      }
    } catch {
      databaseReady = false;
    }
  }

  return NextResponse.json({
    ok: true,
    status: configured && databaseReady ? 'ready' : 'unavailable',
  });
}
