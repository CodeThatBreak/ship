"use client";
/** A compact multi-select group with optional help for each choice. */
import { Info } from "lucide-react";
import { Checkbox } from '../../../../../../ui/checkbox';
import { Field } from '../../../../../../ui/field';
import { Tooltip, TooltipContent, TooltipTrigger } from '../../../../../../ui/tooltip';
import { FieldHeading } from "./FieldHeading";

export function MultiCheckboxField({
  field,
  selected,
  onChange,
}: {
  field: { key: string; label: string; help?: string; options?: { value: string; label: string; description?: string }[] };
  selected: string[];
  onChange: (v: unknown) => void;
}) {
  return (
    <Field>
      <FieldHeading field={field} />
      <div className="grid gap-1">
        {(field.options ?? []).map((option) => {
          const checked = selected.includes(option.value);
          return (
            <div
              key={option.value}
              className="flex items-start gap-2 rounded-md py-1.5 hover:bg-muted/40"
            >
              <label className="flex min-w-0 flex-1 cursor-pointer items-start gap-2 text-[12.5px]">
                <Checkbox
                  checked={checked}
                  onCheckedChange={(value) => {
                    const next =
                      value === true
                        ? [...selected, option.value]
                        : selected.filter((item) => item !== option.value);
                    onChange(next.length ? next : undefined);
                  }}
                />
                <span className="leading-tight">{option.label}</span>
              </label>
              {option.description && (
                <Tooltip>
                  <TooltipTrigger
                    render={
                      <button
                        type="button"
                        aria-label={`About ${option.label}`}
                        className="inline-flex shrink-0 cursor-help text-muted-foreground hover:text-foreground transition-colors"
                      />
                    }
                  >
                    <Info size={12} />
                  </TooltipTrigger>
                  <TooltipContent className="max-w-[300px] whitespace-normal text-left leading-relaxed">
                    {option.description}
                  </TooltipContent>
                </Tooltip>
              )}
            </div>
          );
        })}
      </div>
      {selected.length === 0 && (
        <p className="text-[11px] text-muted-foreground m-0">
          Nothing selected — the node&apos;s runtime default applies.
        </p>
      )}
    </Field>
  );
}
