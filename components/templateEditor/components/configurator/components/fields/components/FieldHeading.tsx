"use client";
/** A field label with optional help, bound to its control when one is present. */
import { Info } from "lucide-react";
import { FieldLabel, FieldTitle } from '../../../../../../ui/field';
import { Tooltip, TooltipContent, TooltipTrigger } from '../../../../../../ui/tooltip';
import { promptEditorKeys } from '../../../../../configFieldLogic';

export function FieldHeading({
  field,
  htmlFor,
}: {
  field: { key: string; label: string; help?: string };
  htmlFor?: string;
}) {
  const isPrompt = promptEditorKeys.has(field.key);
  const help = field.help ??
    (isPrompt ? "Type @ to insert an upstream variable — refs resolve at run time." : undefined);
  const label = isPrompt ? (
    <FieldTitle>{field.label}</FieldTitle>
  ) : (
    <FieldLabel htmlFor={htmlFor}>{field.label}</FieldLabel>
  );
  return (
    <div className="flex min-w-0 items-center gap-1.5">
      {label}
      {help && (
        <Tooltip>
          <TooltipTrigger
            render={
              <button
                type="button"
                aria-label={`About ${field.label}`}
                className="inline-flex shrink-0 cursor-help text-muted-foreground hover:text-foreground transition-colors"
              />
            }
          >
            <Info size={12} />
          </TooltipTrigger>
          <TooltipContent className="max-w-[300px] whitespace-normal text-left leading-relaxed">
            {help}
          </TooltipContent>
        </Tooltip>
      )}
    </div>
  );
}
