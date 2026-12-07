'use client';

import { useState } from 'react';
import { AlertTriangleIcon, ChevronRightIcon } from 'lucide-react';

import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';

/**
 * The strict-render advisory (prompt-mechanism §3.5): the composer's prefilled
 * prompt body keeps unknown `{{token}}`s verbatim — they reach the model
 * as-is, so this is a spelling check, not a send gate. Rendered in the
 * composer's caption slot (the row ChatPanel already uses for advisory copy,
 * directly above the input); nothing here disables or blocks the send.
 *
 * Collapsed to a single tinted chip by default: the warnings are reference
 * material, so they stay one click away instead of pushing the composer
 * down. The chip carries the count so the collapsed state still says how
 * much is inside.
 */
export default function PromptWarningBanner({ warnings }: { warnings: string[] }) {
  const [open, setOpen] = useState(false);

  // nothing reserved while there is nothing to say (no empty-row flicker)
  if (warnings.length === 0) {
    return null;
  }

  const count = warnings.length;

  return (
    <Collapsible
      open={open}
      onOpenChange={setOpen}
      role="note"
      aria-label="Prompt check"
      className="min-w-0 flex-1 text-[11px] leading-snug"
    >
      <CollapsibleTrigger className="group flex w-fit max-w-full cursor-pointer items-center gap-1.5 rounded-full border border-amber-500/30 bg-amber-500/10 py-0.5 pr-1.5 pl-2 font-medium text-amber-800 transition-colors outline-none hover:bg-amber-500/15 focus-visible:ring-2 focus-visible:ring-amber-500/40 dark:border-amber-400/25 dark:bg-amber-400/10 dark:text-amber-200 dark:hover:bg-amber-400/15">
        <AlertTriangleIcon className="size-3 shrink-0" aria-hidden />
        <span className="truncate">Prompt check</span>
        <span
          aria-hidden
          className="min-w-4 rounded-full bg-amber-500/15 px-1 text-center font-semibold tabular-nums text-amber-900 dark:bg-amber-400/15 dark:text-amber-100"
        >
          {count}
        </span>
        <span className="sr-only">{count === 1 ? '1 warning' : `${count} warnings`}</span>
        <ChevronRightIcon
          className="size-3 shrink-0 transition-transform duration-200 group-aria-expanded:rotate-90 motion-reduce:transition-none"
          aria-hidden
        />
      </CollapsibleTrigger>
      <CollapsibleContent className="h-(--collapsible-panel-height) overflow-hidden transition-[height] duration-200 data-ending-style:h-0 data-starting-style:h-0 motion-reduce:transition-none">
        <ul className="mt-1.5 space-y-1 pl-[18px] text-muted-foreground">
          {warnings.map(warning => (
            <li key={warning} className="list-disc marker:text-amber-500/60">
              {warning}
            </li>
          ))}
        </ul>
      </CollapsibleContent>
    </Collapsible>
  );
}
