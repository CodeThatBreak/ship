import { ChevronDown } from 'lucide-react';

import { cn } from '@/lib/utils';
import { VARIABLES_EMPTY_COPY, VARIABLES_TITLE } from '../constants/promptSection';
import type { PromptVarInfo } from '../types/promptSection';
import { VariablesRow } from './VariablesRow';

/** One collapsible reference block — the LockedBlock header idiom, with the
 *  Variables section's row list instead of a read-only pre. */
export function VariablesSection({
  open,
  onToggle,
  vars,
}: {
  open: boolean;
  onToggle: () => void;
  vars: PromptVarInfo[];
}) {
  return (
    <div className="border border-border rounded-lg px-3 py-2 grid gap-1.5">
      <button
        type="button"
        className="flex items-center gap-2 text-left cursor-pointer select-none"
        onClick={onToggle}
        aria-expanded={open}
      >
        <ChevronDown
          size={13}
          className={cn('text-muted-foreground transition-transform shrink-0', open && 'rotate-180')}
        />
        <span className="text-[11.5px] font-medium text-muted-foreground">{VARIABLES_TITLE}</span>
        <span className="ml-auto text-[11px] text-muted-foreground">{vars.length} vars</span>
      </button>
      {open && (
        <div className="grid gap-1">
          {vars.length === 0 ? (
            <span className="text-[11px] text-muted-foreground">{VARIABLES_EMPTY_COPY}</span>
          ) : (
            vars.map(def => <VariablesRow key={def.name} def={def} />)
          )}
        </div>
      )}
    </div>
  );
}
