import { VARIABLES_EMPTY_COPY, VARIABLES_TITLE } from '../constants/promptSection';
import type { PromptVarInfo } from '../types/promptSection';
import { DisclosureHeader } from '../../fields/components/DisclosureHeader';
import { VariablesRow } from './VariablesRow';

/** One collapsible reference block — the LockedBlock header idiom, with the
 *  Variables section's row list instead of a read-only pre. The header stays
 *  clickable under the configurator's disabled fieldset, so locked templates
 *  can still list their shipped variables. */
export const VariablesSection = ({
  open,
  onToggle,
  vars,
}: {
  open: boolean;
  onToggle: () => void;
  vars: PromptVarInfo[];
}) => {
  return (
    <div className="border border-border rounded-lg px-3 py-2 grid gap-1.5">
      <DisclosureHeader label={VARIABLES_TITLE} meta={`${vars.length} vars`} open={open} onToggle={onToggle} />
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
};