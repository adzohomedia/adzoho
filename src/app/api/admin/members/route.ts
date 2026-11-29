import { NextResponse } from 'next/server';
import { requireApiUser } from '@/lib/data/auth';
import { listAdminMembers } from '@/lib/data/queries';

export async function GET() {
  const auth = await requireApiUser(['admin']);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  const members = await listAdminMembers();
  return NextResponse.json({ members });
}
