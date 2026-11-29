'use client';

import React from 'react';

const URL_REGEX = /(https?:\/\/[^\s<>"']+)/g;

function parseSafeHttpUrl(candidate: string): { href: string; trailing: string } | null {
  let clean = candidate;
  let trailing = '';

  while (clean.length > 0 && /[.,;!?:]$/.test(clean)) {
    trailing = clean.slice(-1) + trailing;
    clean = clean.slice(0, -1);
  }
  while (
    clean.endsWith(')') &&
    (clean.match(/\(/g)?.length ?? 0) < (clean.match(/\)/g)?.length ?? 0)
  ) {
    trailing = `)${trailing}`;
    clean = clean.slice(0, -1);
  }

  try {
    const parsed = new URL(clean);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return null;
    }
    return { href: parsed.href, trailing };
  } catch {
    return null;
  }
}

/** Renders inline safe URLs, **bold**, and `inline code` purely via React elements (zero HTML injection). */
function renderInlineTokens(text: string, keyPrefix: string): React.ReactNode[] {
  const urlParts = text.split(URL_REGEX);
  const nodes: React.ReactNode[] = [];

  urlParts.forEach((part, uIdx) => {
    if (/^https?:\/\//.test(part)) {
      const safe = parseSafeHttpUrl(part);
      if (safe) {
        nodes.push(
          <React.Fragment key={`${keyPrefix}-u-${uIdx}`}>
            <a
              href={safe.href}
              target="_blank"
              rel="noopener noreferrer nofollow"
              className="underline text-[#8a6216] hover:text-[#141923] break-all"
            >
              {safe.href}
            </a>
            {safe.trailing}
          </React.Fragment>
        );
        return;
      }
    }

    // Parse `inline code` and **bold** spans cleanly
    const richRegex = /(`[^`\n]+`|\*\*[^*\n]+\*\*)/g;
    const chunks = part.split(richRegex);
    chunks.forEach((chunk, cIdx) => {
      if (chunk.startsWith('`') && chunk.endsWith('`') && chunk.length >= 3) {
        nodes.push(
          <code
            key={`${keyPrefix}-${uIdx}-${cIdx}`}
            className="mono text-[0.8125rem] px-1 py-0.5 rounded-sm bg-[#f1f0ec] border border-[#e5e5e3] text-[#141923]"
          >
            {chunk.slice(1, -1)}
          </code>
        );
      } else if (chunk.startsWith('**') && chunk.endsWith('**') && chunk.length >= 5) {
        nodes.push(
          <strong key={`${keyPrefix}-${uIdx}-${cIdx}`} className="font-semibold text-[#141923]">
            {chunk.slice(2, -2)}
          </strong>
        );
      } else if (chunk) {
        nodes.push(
          <React.Fragment key={`${keyPrefix}-${uIdx}-${cIdx}`}>{chunk}</React.Fragment>
        );
      }
    });
  });

  return nodes;
}

type ParsedBlock =
  | { type: 'code'; content: string }
  | { type: 'quote'; lines: string[] }
  | { type: 'paragraph'; line: string }
  | { type: 'spacer' };

function parseMessageBlocks(text: string): ParsedBlock[] {
  const lines = text.split('\n');
  const blocks: ParsedBlock[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i] ?? '';

    if (line.trimStart().startsWith('```')) {
      const codeLines: string[] = [];
      i += 1;
      while (i < lines.length && !(lines[i] ?? '').trimStart().startsWith('```')) {
        codeLines.push(lines[i] ?? '');
        i += 1;
      }
      if (i < lines.length) i += 1; // skip closing fence
      blocks.push({ type: 'code', content: codeLines.join('\n') });
      continue;
    }

    if (line.startsWith('> ')) {
      const quoteLines: string[] = [];
      while (i < lines.length && (lines[i] ?? '').startsWith('> ')) {
        quoteLines.push((lines[i] ?? '').slice(2));
        i += 1;
      }
      blocks.push({ type: 'quote', lines: quoteLines });
      continue;
    }

    if (!line) {
      blocks.push({ type: 'spacer' });
    } else {
      blocks.push({ type: 'paragraph', line });
    }
    i += 1;
  }

  return blocks;
}

export function SafeMessageBody({ text }: { text: string }) {
  const blocks = parseMessageBlocks(text);

  return (
    <div className="space-y-1.5 text-[0.9375rem] leading-6 text-[#141923] max-w-[65ch] break-words">
      {blocks.map((block, idx) => {
        if (block.type === 'spacer') {
          return <div key={idx} className="h-1.5" aria-hidden="true" />;
        }

        if (block.type === 'code') {
          return (
            <pre
              key={idx}
              className="mono text-xs leading-5 p-2.5 rounded bg-[#f7f7f5] border border-[#e5e5e3] text-[#141923] overflow-x-auto"
            >
              <code>{block.content}</code>
            </pre>
          );
        }

        if (block.type === 'quote') {
          return (
            <blockquote
              key={idx}
              className="border-l-2 border-[#8a6216] pl-2.5 py-0.5 text-xs leading-5 text-[#4b5059]"
            >
              {block.lines.map((qLine, qIdx) => (
                <div key={qIdx}>{renderInlineTokens(qLine, `q-${idx}-${qIdx}`)}</div>
              ))}
            </blockquote>
          );
        }

        return <p key={idx}>{renderInlineTokens(block.line, `p-${idx}`)}</p>;
      })}
    </div>
  );
}
