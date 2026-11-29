'use client';

export function formatRelativeTime(isoDate: string, short = false): string {
  const target = new Date(isoDate).getTime();
  if (Number.isNaN(target)) return '';
  const diffSeconds = Math.round((target - Date.now()) / 1000);
  const abs = Math.abs(diffSeconds);

  if (short) {
    if (abs < 60) return 'now';
    if (abs < 3600) return `${Math.round(abs / 60)}m`;
    if (abs < 86400) return `${Math.round(abs / 3600)}h`;
    if (abs < 2592000) return `${Math.round(abs / 86400)}d`;
    return new Intl.DateTimeFormat('en', { month: 'short', day: 'numeric' }).format(
      new Date(isoDate)
    );
  }

  const rtf = new Intl.RelativeTimeFormat('en', { numeric: 'auto' });

  if (abs < 60) return 'just now';
  if (abs < 3600) return rtf.format(Math.round(diffSeconds / 60), 'minute');
  if (abs < 86400) return rtf.format(Math.round(diffSeconds / 3600), 'hour');
  if (abs < 2592000) return rtf.format(Math.round(diffSeconds / 86400), 'day');

  return new Intl.DateTimeFormat('en', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  }).format(new Date(isoDate));
}

export function formatAbsoluteTime(isoDate: string): string {
  const date = new Date(isoDate);
  if (Number.isNaN(date.getTime())) return '';
  return new Intl.DateTimeFormat('en', {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  }).format(date);
}

export function TimeAgo({ date, short }: { date: string; short?: boolean }) {
  return (
    <time
      dateTime={date}
      title={formatAbsoluteTime(date)}
      suppressHydrationWarning
      className="text-xs text-[#646870]"
    >
      {formatRelativeTime(date, short)}
    </time>
  );
}
