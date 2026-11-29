import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const SRC_DIR = path.join(ROOT, 'src');
const MIGRATIONS_DIR = path.join(ROOT, 'supabase', 'migrations');

function walkFiles(dir, exts) {
  const results = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...walkFiles(full, exts));
    } else if (exts.some((ext) => entry.name.endsWith(ext))) {
      results.push(full);
    }
  }
  return results;
}

const failures = [];

// 1. Check source files for dangerous sinks, secret leaks, and anti-AI UI regressions
const srcFiles = walkFiles(SRC_DIR, ['.ts', '.tsx', '.css']);
const FORBIDDEN_PATTERNS = [
  { regex: /dangerouslySetInnerHTML/, reason: 'Unsafe DOM sink dangerouslySetInnerHTML' },
  { regex: /\.innerHTML\s*=/, reason: 'Unsafe DOM sink innerHTML' },
  { regex: /\beval\s*\(/, reason: 'Unsafe eval() usage' },
  { regex: /NEXT_PUBLIC_.*(SERVICE_ROLE|ENCRYPTION_KEY|SIGNING_SECRET|SETUP_SECRET|CRON_SECRET|RESEND_API)/, reason: 'Server secret prefixed with NEXT_PUBLIC_' },
  { regex: /bg-gradient-|linear-gradient|radial-gradient/, reason: 'Anti-AI constraint violation: gradient background' },
  { regex: /rounded-full/, reason: 'Anti-AI constraint violation: pill/rounded-full class' },
  { regex: /rounded-(?:xl|2xl|3xl)/, reason: 'Anti-AI constraint violation: oversized squircle radius' },
  { regex: /tracking-tight/, reason: 'Anti-AI constraint violation: negative kerning class' },
  { regex: /className=\{?`?[^}\n]*\buppercase\b|text-transform:\s*uppercase/, reason: 'Anti-AI constraint violation: all-caps styling' },
  { regex: /className=\{?`?[^}\n]*\bitalic\b|font-style:\s*italic/, reason: 'Anti-AI constraint violation: italic styling' },
  { regex: /Instrument Serif/, reason: 'Anti-AI constraint violation: Instrument Serif font' },
];

for (const file of srcFiles) {
  const rel = path.relative(ROOT, file);
  const content = fs.readFileSync(file, 'utf8');
  for (const check of FORBIDDEN_PATTERNS) {
    if (check.regex.test(content)) {
      failures.push(`${rel}: ${check.reason}`);
    }
  }

  // Non-admin pages/components must never reference realEmail or private_user_contacts
  const isNonAdminUi =
    rel.startsWith('src/app/app/') ||
    rel.startsWith('src/app/portal/') ||
    rel.startsWith('src/components/messaging/');
  if (isNonAdminUi && /(realEmail|real_email|private_user_contacts|encrypted_email)/.test(content)) {
    failures.push(`${rel}: Non-admin UI references sensitive email field/table`);
  }
}

// 2. Check all Supabase tables enable & force RLS
const sqlFiles = walkFiles(MIGRATIONS_DIR, ['.sql']);
const allSql = sqlFiles.map((f) => fs.readFileSync(f, 'utf8')).join('\n');
const tableMatches = [...allSql.matchAll(/create table if not exists public\.([a-z_]+)/g)];
for (const m of tableMatches) {
  const tableName = m[1];
  if (!allSql.includes(`alter table public.${tableName} enable row level security`)) {
    failures.push(`SQL schema: missing ENABLE ROW LEVEL SECURITY for public.${tableName}`);
  }
  if (!allSql.includes(`alter table public.${tableName} force row level security`)) {
    failures.push(`SQL schema: missing FORCE ROW LEVEL SECURITY for public.${tableName}`);
  }
}

if (failures.length > 0) {
  console.error('Security & design audit failed:');
  for (const err of failures) {
    console.error(`  - ${err}`);
  }
  process.exit(1);
}

console.log(
  `Security & design audit passed (${srcFiles.length} source files, ${tableMatches.length} RLS-enforced tables checked).`
);
