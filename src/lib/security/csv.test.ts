import { describe, expect, it } from 'vitest';
import { buildAuditLogCsv, escapeCsvCell } from '@/lib/security/csv';

describe('Audit CSV export & formula injection prevention', () => {
  it('prefixes formula-trigger prefixes (=, +, -, @, tab, CR) with single quote', () => {
    expect(escapeCsvCell('=CMD("calc")')).toBe(`"'=CMD(""calc"")"`);
    expect(escapeCsvCell('+1+1')).toBe("'+1+1");
    expect(escapeCsvCell('-2*3')).toBe("'-2*3");
    expect(escapeCsvCell('@SUM(A1:A2)')).toBe("'@SUM(A1:A2)");
  });

  it('properly quotes commas and quotes inside audit metadata', () => {
    const csv = buildAuditLogCsv([
      {
        id: 'log-1',
        actorDisplayName: '=EvilActor',
        actorRole: 'client',
        action: 'message.sent',
        targetType: 'message',
        targetId: 'msg-1',
        metadata: { note: 'hello, "world"' },
        createdAt: '2026-11-28T10:00:00Z',
      },
    ]);

    const lines = csv.split('\n');
    expect(lines[0]).toBe(
      'Timestamp,Actor,Role,Action,Target Type,Target ID,Metadata'
    );
    expect(lines[1]).toContain("'=EvilActor");
    expect(lines[1]).toContain('"{""note"":""hello, \\""world\\""""}"');
  });
});
