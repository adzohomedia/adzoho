import type { TicketPriority, TicketStatus } from '@/lib/data/types';

/** Monochrome architectural SVG status glyph modeled after minimalist issue trackers. */
export function IssueStatusGlyph({ status }: { status: TicketStatus }) {
  switch (status) {
    case 'open':
      return (
        <svg
          width="14"
          height="14"
          viewBox="0 0 14 14"
          fill="none"
          aria-hidden="true"
          className="shrink-0 text-[#8a6216]"
        >
          <circle cx="7" cy="7" r="5.25" stroke="currentColor" strokeWidth="1.5" />
        </svg>
      );
    case 'in_progress':
      return (
        <svg
          width="14"
          height="14"
          viewBox="0 0 14 14"
          fill="none"
          aria-hidden="true"
          className="shrink-0 text-[#141923]"
        >
          <circle cx="7" cy="7" r="5.25" stroke="currentColor" strokeWidth="1.5" />
          <path d="M7 1.75A5.25 5.25 0 0 1 7 12.25Z" fill="currentColor" />
        </svg>
      );
    case 'waiting_client':
      return (
        <svg
          width="14"
          height="14"
          viewBox="0 0 14 14"
          fill="none"
          aria-hidden="true"
          className="shrink-0 text-[#646870]"
        >
          <circle
            cx="7"
            cy="7"
            r="5.25"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeDasharray="2.5 2"
          />
        </svg>
      );
    case 'resolved':
      return (
        <svg
          width="14"
          height="14"
          viewBox="0 0 14 14"
          fill="none"
          aria-hidden="true"
          className="shrink-0 text-[#141923]"
        >
          <circle cx="7" cy="7" r="5.5" fill="currentColor" />
          <path
            d="M4.5 7.2L6.2 8.9L9.6 5.3"
            stroke="#ffffff"
            strokeWidth="1.4"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );
  }
}

/** Restrained monochrome 3-bar priority glyph. */
export function IssuePriorityGlyph({ priority }: { priority: TicketPriority }) {
  if (priority === 'urgent') {
    return (
      <svg
        width="14"
        height="14"
        viewBox="0 0 14 14"
        fill="none"
        aria-hidden="true"
        className="shrink-0 text-[#b91c1c]"
      >
        <rect x="2" y="2" width="10" height="10" rx="2" stroke="currentColor" strokeWidth="1.4" />
        <path d="M7 4.4V7.6" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
        <circle cx="7" cy="9.7" r="0.8" fill="currentColor" />
      </svg>
    );
  }

  return (
    <svg
      width="14"
      height="14"
      viewBox="0 0 14 14"
      fill="none"
      aria-hidden="true"
      className="shrink-0 text-[#646870]"
    >
      <rect x="2.5" y="7.5" width="2" height="4" rx="0.5" fill="currentColor" />
      <rect x="6" y="5" width="2" height="6.5" rx="0.5" fill="currentColor" />
      <rect x="9.5" y="2.5" width="2" height="9" rx="0.5" fill="#d2d1cd" />
    </svg>
  );
}
