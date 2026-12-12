'use client';
import { useState } from 'react';
import { ChevronDown, ChevronRight, ShieldAlert, Sparkles, Terminal } from 'lucide-react';
import { CodeBlock, CodeBlockContent, CodeBlockCopyButton } from '@/components/ui/code-block';
import { EmptyHint } from '@/components/shared/EmptyHint';
import type { VerifyAttemptRow } from '../types/verifyRun';
import type { VerifyMode } from '../constants/verify';

const timeOf = (iso: string): string => {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? '' : date.toLocaleTimeString();
};

const ExitBadge = ({ row }: { row: VerifyAttemptRow }) => {
  if (row.kind === 'agent') {
    return (
      <span className="inline-flex items-center gap-1 text-[11px] text-muted-foreground">
        <Sparkles size={11} /> agent
      </span>
    );
  }
  if (row.kind === 'contract') {
    return (
      <span className="inline-flex items-center gap-1 text-[11px] text-destructive">
        <ShieldAlert size={11} /> contract
      </span>
    );
  }
  const passed = row.passed === true;
  return (
    <span
      className={`text-[11px] px-1.5 py-px rounded font-mono ${
        passed ? 'bg-success/10 text-success' : 'bg-destructive/10 text-destructive'
      }`}
    >
      exit {row.exitCode ?? '?'}
    </span>
  );
};

const TailBlock = ({ title, content }: { title: string; content: string }) => (
  <CodeBlock size="sm" variant={title === 'stderr' ? 'destructive' : 'default'}>
    <CodeBlockContent wrap>{content}</CodeBlockContent>
    <CodeBlockCopyButton value={content} className="absolute end-2 top-2" />
  </CodeBlock>
);

const AttemptRow = ({ row }: { row: VerifyAttemptRow }) => {
  const [open, setOpen] = useState(false);
  const tails =
    [
      { title: 'stdout', content: row.stdoutTail },
      { title: 'stderr', content: row.stderrTail },
    ].filter(t => t.content != null) as { title: string; content: string }[];
  const expandable = tails.length > 0 || row.contractViolation != null;

  return (
    <li className="border-b border-border/60 last:border-b-0">
      <button
        type="button"
        className="w-full flex items-center gap-2 py-1.5 text-left text-[12.5px] hover:bg-muted/40 px-1 rounded"
        onClick={() => expandable && setOpen(o => !o)}
        disabled={!expandable}
        aria-expanded={expandable ? open : undefined}
      >
        {expandable ? (
          open ? (
            <ChevronDown size={12} className="shrink-0 text-muted-foreground" />
          ) : (
            <ChevronRight size={12} className="shrink-0 text-muted-foreground" />
          )
        ) : (
          <span className="size-3 shrink-0" aria-hidden />
        )}
        <span className="text-muted-foreground font-mono text-[11px]">#{row.index}</span>
        <ExitBadge row={row} />
        {row.durationSec != null && <span className="text-muted-foreground text-[11px]">{row.durationSec.toFixed(1)}s</span>}
        {row.timedOut && <span className="text-warning text-[11px]">killed after timeout</span>}
        <span className="flex-1 min-w-0 truncate text-muted-foreground">{row.message}</span>
        <span className="text-muted-foreground/70 text-[11px] font-mono shrink-0">{timeOf(row.createdAt)}</span>
      </button>
      {open && (
        <div className="flex flex-col gap-2 pb-2 ps-6">
          {row.contractViolation && (
            <p className="text-[12px] text-destructive m-0">{row.contractViolation}</p>
          )}
          {tails.map(tail => (
            <TailBlock key={tail.title} title={tail.title} content={tail.content} />
          ))}
        </div>
      )}
    </li>
  );
};

/** The verify run's attempt timeline: one row per completed verify signal —
 *  command exits (with expandable stdout/stderr tails), agent runs, and the
 *  typed output-contract violations. */
export function VerifyAttempts({ attempts, mode }: { attempts: VerifyAttemptRow[]; mode: VerifyMode }) {
  if (attempts.length === 0) {
    return (
      <EmptyHint icon={Terminal}>
        {mode === 'agent'
          ? 'The verification agent has not completed a run yet.'
          : 'No verify command has completed yet.'}
      </EmptyHint>
    );
  }
  return (
    <ul className="m-0 p-0 list-none">
      {attempts.map(row => (
        <AttemptRow key={row.id} row={row} />
      ))}
    </ul>
  );
}
