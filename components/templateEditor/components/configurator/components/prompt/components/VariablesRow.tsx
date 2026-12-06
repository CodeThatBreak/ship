import type { PromptVarInfo } from '../types/promptSection';

/** One variable row — mono ref + label + where the value comes from. */
export function VariablesRow({ def }: { def: PromptVarInfo }) {
  return (
    <div className="grid gap-0.5 rounded-lg px-2.5 py-1.5 bg-muted/40">
      <div className="flex items-baseline gap-2">
        <code className="text-[11.5px] font-mono text-foreground/80">{`{{${def.name}}}`}</code>
        <span className="text-[11.5px] text-foreground/80">{def.label}</span>
      </div>
      <span className="text-[11px] text-muted-foreground">{def.description}</span>
    </div>
  );
}
