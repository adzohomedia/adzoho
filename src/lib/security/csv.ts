import type { AuditLogDTO } from '@/lib/data/types';

const FORMULA_TRIGGER = /^[=+\-@\t\r]/;

/**
 * Escapes a CSV cell and neutralizes spreadsheet formula injection (=, +, -, @, tab, CR).
 */
export function escapeCsvCell(value: unknown): string {
  const str = String(value ?? '');
  const safe = FORMULA_TRIGGER.test(str) ? `'${str}` : str;
  if (/[",\n\r]/.test(safe)) {
    return `"${safe.replaceAll('"', '""')}"`;
  }
  return safe;
}

export function buildAuditLogCsv(logs: AuditLogDTO[]): string {
  const headers = [
    'Timestamp',
    'Actor',
    'Role',
    'Action',
    'Target Type',
    'Target ID',
    'Metadata',
  ];

  const rows = logs.map((entry) =>
    [
      entry.createdAt,
      entry.actorDisplayName,
      entry.actorRole ?? 'system',
      entry.action,
      entry.targetType,
      entry.targetId ?? '',
      JSON.stringify(entry.metadata),
    ]
      .map(escapeCsvCell)
      .join(',')
  );

  return [headers.join(','), ...rows].join('\n');
}
