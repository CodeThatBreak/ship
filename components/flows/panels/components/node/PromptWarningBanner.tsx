"use client";
import { AlertTriangleIcon } from "lucide-react";

/**
 * The strict-render advisory (prompt-mechanism §3.5): the composer's prefilled
 * prompt body keeps unknown `{{token}}`s verbatim — they reach the model
 * as-is, so this is a spelling check, not a send gate. Rendered in the
 * composer's caption slot (the row ChatPanel already uses for advisory copy,
 * directly above the input); nothing here disables or blocks the send.
 */
export default function PromptWarningBanner({ warnings }: { warnings: string[] }) {
  // nothing reserved while there is nothing to say (no empty-row flicker)
  if (warnings.length === 0) {
    return null;
  }

  return (
    <div
      role="note"
      aria-label="Prompt check"
      className="min-w-0 flex-1 text-[11px] leading-snug"
    >
      <p className="flex items-center gap-1.5 font-medium text-amber-700 dark:text-amber-300">
        <AlertTriangleIcon className="size-3 shrink-0" aria-hidden />
        Prompt check
      </p>
      <ul className="mt-0.5 space-y-0.5 pl-[18px]">
        {warnings.map(warning => (
          <li key={warning} className="text-muted-foreground">
            {warning}
          </li>
        ))}
      </ul>
    </div>
  );
}
