import 'server-only';

export function getPublicEnv() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  if (!url || !anonKey) {
    throw new Error(
      'Missing NEXT_PUBLIC_SUPABASE_URL or NEXT_PUBLIC_SUPABASE_ANON_KEY in environment.'
    );
  }

  return {
    supabaseUrl: url,
    supabaseAnonKey: anonKey,
    appUrl: process.env.NEXT_PUBLIC_APP_URL ?? '',
  };
}

export function getServerSecrets() {
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const encryptionKey = process.env.MESSAGE_ENCRYPTION_KEY;
  const inviteSecret = process.env.INVITE_SIGNING_SECRET;

  if (!serviceRoleKey) {
    throw new Error('Missing SUPABASE_SERVICE_ROLE_KEY.');
  }
  if (!encryptionKey) {
    throw new Error('Missing MESSAGE_ENCRYPTION_KEY.');
  }
  if (!inviteSecret) {
    throw new Error('Missing INVITE_SIGNING_SECRET.');
  }

  return {
    serviceRoleKey,
    encryptionKey,
    inviteSecret,
    adminSetupSecret: process.env.ADMIN_SETUP_SECRET ?? '',
    adminEmail: process.env.ADMIN_EMAIL?.trim().toLowerCase() ?? '',
    resendApiKey: process.env.RESEND_API_KEY ?? '',
    emailFrom: process.env.EMAIL_FROM ?? 'Adzoho <onboarding@resend.dev>',
    inboundRelaySecret: process.env.INBOUND_RELAY_SECRET ?? '',
    encryptionKeyPrevious: process.env.MESSAGE_ENCRYPTION_KEY_PREVIOUS ?? '',
  };
}

export function isServerConfigured(): boolean {
  return Boolean(
    process.env.NEXT_PUBLIC_SUPABASE_URL &&
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY &&
      process.env.SUPABASE_SERVICE_ROLE_KEY &&
      process.env.MESSAGE_ENCRYPTION_KEY &&
      process.env.INVITE_SIGNING_SECRET
  );
}
