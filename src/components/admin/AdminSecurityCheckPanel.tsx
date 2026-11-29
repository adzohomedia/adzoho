'use client';

import { useState, useId } from 'react';
import { ShieldCheck, CheckCircle2, AlertTriangle, XCircle } from 'lucide-react';

interface SecurityCheckItem {
  id: string;
  label: string;
  status: 'pass' | 'warn' | 'fail';
  detail: string;
}

interface SecurityCheckReport {
  checkedAt: string;
  overallOk: boolean;
  checks: SecurityCheckItem[];
}

const STATUS_STYLE: Record<SecurityCheckItem['status'], string> = {
  pass: 'text-[#15803d]',
  warn: 'text-[#92400e]',
  fail: 'text-[#b91c1c]',
};

const STATUS_LABEL: Record<SecurityCheckItem['status'], string> = {
  pass: 'Passed',
  warn: 'Advisory',
  fail: 'Failed',
};

function renderStatusIcon(status: SecurityCheckItem['status']) {
  if (status === 'pass') return <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />;
  if (status === 'warn') return <AlertTriangle className="w-3.5 h-3.5" aria-hidden="true" />;
  return <XCircle className="w-3.5 h-3.5" aria-hidden="true" />;
}

export function AdminSecurityCheckPanel() {
  const [running, setRunning] = useState(false);
  const [error, setError] = useState('');
  const [report, setReport] = useState<SecurityCheckReport | null>(null);
  const statusId = useId();

  async function handleRunCheck() {
    setRunning(true);
    setError('');
    try {
      const res = await fetch('/api/admin/security-check', {
        cache: 'no-store',
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? 'Failed to run security diagnostics.');
        return;
      }
      setReport(data as SecurityCheckReport);
    } catch {
      setError('Network error while checking security diagnostics.');
    } finally {
      setRunning(false);
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          onClick={() => void handleRunCheck()}
          disabled={running}
          className="inline-flex items-center gap-2 min-h-10 px-4 rounded-md border border-[#d2d1cd] bg-[#ffffff] text-sm font-medium text-[#141923] hover:bg-[#f7f7f5] disabled:opacity-60 transition-colors"
        >
          <ShieldCheck className="w-4 h-4 text-[#8a6216]" aria-hidden="true" />
          <span>{running ? 'Running checks...' : 'Run live security check'}</span>
        </button>
        {report && (
          <span
            id={statusId}
            className={`inline-flex items-center gap-1.5 text-xs font-medium ${
              report.overallOk ? 'text-[#15803d]' : 'text-[#b91c1c]'
            }`}
          >
            {renderStatusIcon(report.overallOk ? 'pass' : 'fail')}
            <span>
              {report.overallOk
                ? 'All required checks passed'
                : 'Action needed on one or more checks'}
            </span>
          </span>
        )}
      </div>

      {error && (
        <p className="text-sm text-[#b91c1c]" role="alert">
          {error}
        </p>
      )}

      {report && (
        <ul className="divide-y divide-[#e5e5e3] rounded-md border border-[#e5e5e3] bg-[#f9f9f8]">
          {report.checks.map((item) => (
            <li
              key={item.id}
              className="p-3.5 flex items-start justify-between gap-4 text-sm"
            >
              <div className="min-w-0 flex-1">
                <div className="font-medium text-[#141923]">{item.label}</div>
                <div className="text-xs text-[#4b5059] mt-0.5 leading-5">
                  {item.detail}
                </div>
              </div>
              <span
                className={`inline-flex items-center gap-1 text-xs font-medium shrink-0 ${STATUS_STYLE[item.status]}`}
              >
                {renderStatusIcon(item.status)}
                <span>{STATUS_LABEL[item.status]}</span>
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
