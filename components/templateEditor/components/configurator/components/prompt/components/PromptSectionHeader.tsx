import { Info, RotateCcw } from 'lucide-react';

import { FieldTitle } from '../../../../../../ui/field';
import { Tooltip, TooltipContent, TooltipTrigger } from '../../../../../../ui/tooltip';
import type { PromptTemplateSection } from '../types/promptSection';
import { promptFieldHelp } from '../utils/promptFieldHelp';

/**
 * The prompt field's heading: label, the help tooltip (surface-accurate
 * fallback copy) and, for an existing override, the Modified badge plus the
 * reset-to-default affordance.
 */
export function PromptSectionHeader({
  field,
  section,
  hasOverride,
  onReset,
}: {
  field: { key: string; label: string; help?: string };
  section?: PromptTemplateSection;
  hasOverride: boolean;
  onReset: () => void;
}) {
  return (
    <div className="flex items-center gap-1.5">
      <FieldTitle>{field.label}</FieldTitle>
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
          {field.help ?? promptFieldHelp(section)}
        </TooltipContent>
      </Tooltip>
      {hasOverride && (
        <div className="ml-auto flex items-center gap-1.5">
          <span className="rounded-full bg-muted px-1.5 py-0.5 text-[10.5px] text-muted-foreground">Modified</span>
          <Tooltip>
            <TooltipTrigger
              render={
                <button
                  type="button"
                  aria-label={`Reset ${field.label} to the default`}
                  onClick={onReset}
                  className="inline-flex shrink-0 cursor-pointer text-muted-foreground hover:text-foreground transition-colors"
                />
              }
            >
              <RotateCcw size={12} />
            </TooltipTrigger>
            <TooltipContent className="max-w-[240px] whitespace-normal text-left leading-relaxed">
              Drop the override — the built-in prompt runs again.
            </TooltipContent>
          </Tooltip>
        </div>
      )}
    </div>
  );
}
