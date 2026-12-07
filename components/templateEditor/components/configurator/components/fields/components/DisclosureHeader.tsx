'use client';
import { ChevronDown } from 'lucide-react';
import { cn } from '@/lib/utils';

/**
 * The disclosure header row for the configurator's collapsible reference
 * blocks (variables / run data / output contract) — the header idiom
 * LockedBlock and VariablesSection share.
 *
 * Deliberately a `role="button"` element, not a real `<button>`: the
 * configurator wraps the tabs in a `<fieldset disabled>` for locked
 * (read-only) templates, which disables every descendant form control — and
 * viewing the locked blocks must stay possible even when editing does not.
 * Enter and Space activate it, so keyboard behavior matches a native button.
 */
export const DisclosureHeader = ({
  label,
  meta,
  badge,
  action,
  open,
  onToggle,
}: {
  /** the section's title (e.g. "Run data · re-fetched every run") */
  label: string;
  /** the right-aligned summary (e.g. the char count or the var count) */
  meta?: string;
  /** an inline badge after the title (e.g. the locked lock) */
  badge?: React.ReactNode;
  /** a leading control before the title (e.g. the run-data include
   *  checkbox) — clicks and keys on it do not toggle the disclosure */
  action?: React.ReactNode;
  open: boolean;
  onToggle: () => void;
}) => {
  const activate = () => onToggle();
  return (
    <div
      role="button"
      tabIndex={0}
      aria-expanded={open}
      onClick={activate}
      onKeyDown={e => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          activate();
        }
      }}
      className="flex items-center gap-2 text-left cursor-pointer select-none rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40"
    >
      <ChevronDown
        size={13}
        className={cn('text-muted-foreground transition-transform shrink-0', open && 'rotate-180')}
      />
      {action && (
        <span
          className="inline-flex items-center"
          onClick={e => e.stopPropagation()}
          onKeyDown={e => e.stopPropagation()}
        >
          {action}
        </span>
      )}
      <span className="text-[11.5px] font-medium text-muted-foreground">{label}</span>
      {badge && <span className="inline-flex items-center gap-1 text-[10.5px] text-muted-foreground">{badge}</span>}
      {meta && <span className="ml-auto text-[11px] text-muted-foreground">{meta}</span>}
    </div>
  );
};