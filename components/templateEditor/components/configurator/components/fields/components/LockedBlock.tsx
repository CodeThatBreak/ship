'use client';
import { cn } from '@/lib/utils';
import { DisclosureHeader } from './DisclosureHeader';

/**
 * One collapsible reference block (built-in body / locked rules / contract /
 * assembled preview): header row with the char count, read-only pre when open.
 * The header stays clickable under the configurator's disabled fieldset, so
 * locked templates can still be inspected.
 */
export const LockedBlock = ({
  title,
  badge,
  action,
  open,
  onToggle,
  text,
  note,
  muted,
}: {
  title: string;
  badge?: React.ReactNode;
  /** a leading control before the title (e.g. the run-data include
   *  checkbox) — the disclosure header routes it without toggling */
  action?: React.ReactNode;
  open: boolean;
  onToggle: () => void;
  text: string;
  note?: string;
  /** the built-in body — informational, not engine-locked */
  muted?: boolean;
}) => {
  return (
    <div className="border border-border rounded-lg px-3 py-2 grid gap-1.5">
      <DisclosureHeader
        label={title}
        badge={badge}
        action={action}
        meta={`${text.length.toLocaleString()} chars`}
        open={open}
        onToggle={onToggle}
      />
      {open && (
        <div className="grid gap-1">
          {note && <span className="text-[11px] text-muted-foreground">{note}</span>}
          <pre
            className={cn(
              'text-[11.5px] font-mono leading-relaxed whitespace-pre-wrap m-0 max-h-56 overflow-y-auto rounded-lg px-2.5 py-2 bg-muted/40',
              muted ? 'text-foreground/80' : 'text-muted-foreground'
            )}
          >
            {text}
          </pre>
        </div>
      )}
    </div>
  );
};