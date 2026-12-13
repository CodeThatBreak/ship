'use client';
import { useState } from 'react';
import {
  Box,
  ChevronRight,
  CircleAlert,
  Container,
  FolderGit2,
  Globe,
  Hammer,
  HeartPulse,
  Info,
  Loader2,
  Package,
  ShieldAlert,
  Sparkles,
  SquareTerminal,
  Terminal,
  Wrench,
  type LucideIcon,
} from 'lucide-react';
import { cn } from 'cn';
import { CodeBlock, CodeBlockContent, CodeBlockCopyButton } from '@/components/ui/code-block';
import type { LiveLogsState, TimelineActivity, TimelineActivityKind } from './types/activityRow';

const KIND_ICON: Record<TimelineActivityKind, LucideIcon> = {
  worktree: FolderGit2,
  image: Container,
  container: Box,
  command: SquareTerminal,
  terminal: Terminal,
  health: HeartPulse,
  url: Globe,
  agent: Sparkles,
  tool: Wrench,
  contract: ShieldAlert,
  fix: Hammer,
  deps: Package,
  error: CircleAlert,
  info: Info,
};

const META_TONE: Record<NonNullable<TimelineActivity['metaTone']>, string> = {
  success: 'text-success',
  destructive: 'text-destructive',
  warning: 'text-warning',
};

const Chevron = ({ open }: { open: boolean }) => (
  <ChevronRight
    className="w-4 h-4 text-muted-foreground shrink-0 transition-transform duration-150"
    style={{ transform: open ? 'rotate(90deg)' : 'none' }}
    aria-hidden
  />
);

/** The streaming row's body: the live docker-logs poll with its three states
 *  (§2.8 — nothing printed yet, unreadable, or the tail itself). */
const StreamBody = ({ liveLogs }: { liveLogs: LiveLogsState | null }) => {
  if (liveLogs == null) {
    return <p className="text-[11.5px] text-muted-foreground m-0">The container output is not being polled.</p>;
  }
  if (liveLogs.failed) {
    return (
      <p className="text-[11.5px] text-destructive m-0">
        The container output could not be read — try the container logs drawer.
      </p>
    );
  }
  if (liveLogs.content == null || liveLogs.content.trim().length === 0) {
    return <p className="text-[11.5px] text-muted-foreground m-0">The container has not printed anything yet.</p>;
  }
  return (
    <CodeBlock size="sm" className="max-h-56">
      <CodeBlockContent wrap>{liveLogs.content}</CodeBlockContent>
      <CodeBlockCopyButton value={liveLogs.content} className="absolute end-2 top-2" />
    </CodeBlock>
  );
};

/** One activity row (the design's ActivityRow): kind icon, label, mono detail,
 *  right-aligned meta, optional expandable body sections. Shared by every
 *  panel that renders a run timeline (verify's stage list, the worktree card). */
export function ActivityRow({ a, liveLogs }: { a: TimelineActivity; liveLogs: LiveLogsState | null }) {
  // the streaming container-output row defaults open — it is the "what is it
  // doing right now" answer while the sandbox comes up
  const [open, setOpen] = useState(a.stream === true);
  const Icon = KIND_ICON[a.kind];
  const expandable = (a.body?.length ?? 0) > 0 || a.stream === true;

  return (
    <div>
      {expandable ? (
        <button
          type="button"
          onClick={() => setOpen(o => !o)}
          className="flex w-full items-center gap-2 py-1.5 text-left text-[12.5px] text-foreground/90 rounded hover:bg-muted/40 px-1"
          aria-expanded={open}
        >
          <RowContent a={a} Icon={Icon} open={open} />
        </button>
      ) : (
        <div className="flex w-full items-center gap-2 py-1.5 text-left text-[12.5px] text-foreground/90 px-1">
          <RowContent a={a} Icon={Icon} open={false} />
        </div>
      )}
      {expandable && open && (
        <div className="flex flex-col gap-2 pb-2 ps-7">
          {a.stream ? (
            <StreamBody liveLogs={liveLogs} />
          ) : (
            (a.body ?? []).map((section, i) => (
              <CodeBlock
                key={`${section.title ?? 'body'}-${i}`}
                size="sm"
                variant={section.tone === 'destructive' ? 'destructive' : 'default'}
              >
                <CodeBlockContent wrap>{section.content}</CodeBlockContent>
                <CodeBlockCopyButton value={section.content} className="absolute end-2 top-2" />
              </CodeBlock>
            ))
          )}
        </div>
      )}
    </div>
  );
}

const RowContent = ({
  a,
  Icon,
  open,
}: {
  a: TimelineActivity;
  Icon: LucideIcon;
  open: boolean;
}) => (
  <>
    {a.spinning ? (
      <Loader2 className="w-3.5 h-3.5 shrink-0 animate-spin text-muted-foreground" aria-hidden />
    ) : (
      <Icon className={cn('w-3.5 h-3.5 shrink-0', a.kind === 'error' ? 'text-destructive' : 'text-muted-foreground')} aria-hidden />
    )}
    <span className="shrink-0">{a.label}</span>
    {a.detail && <span className="min-w-0 truncate font-mono text-[11px] text-muted-foreground">{a.detail}</span>}
    <span className="flex-1" />
    <span className="flex shrink-0 items-center gap-2 font-mono text-[11px]">
      {a.meta && <span className={a.metaTone ? META_TONE[a.metaTone] : 'text-muted-foreground'}>{a.meta}</span>}
      {expandableRow(a) && <Chevron open={open} />}
    </span>
  </>
);

const expandableRow = (a: TimelineActivity): boolean => (a.body?.length ?? 0) > 0 || a.stream === true;
