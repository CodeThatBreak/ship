import { useCallback } from 'react';

import {
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
} from '@/components/ui/dropdown-menu';
import { Switch } from '@/components/ui/switch';
import type { ModelParameterDefinition } from '@/components/chat/modelSelector/modelParams';
import { isBoolParam, prettyParamValue } from '@/components/chat/modelSelector/modelParams';

/**
 * One parameter of the selected model, rendered below the model list:
 * boolean params (e.g. fast mode, thinking) are inline Switch rows — off
 * writes an explicit `false`, never a deletion (see `normalizeModelSpec`);
 * discrete params (e.g. effort) are a submenu row — label left, current
 * value right — opening the parameter's values as radio items. Handlers
 * are created here (§2.5), never inside a `.map()` body.
 */
export const ModelParamRow = ({
  def,
  effectiveValue,
  onSetParam,
}: {
  def: ModelParameterDefinition;
  /** default overlaid with the explicit pick; "" = no value applies */
  effectiveValue: string;
  onSetParam: (def: ModelParameterDefinition, rawValue: string | null) => void;
}) => {
  const label = def.displayName ?? def.id;
  const pick = useCallback((value: string | null) => onSetParam(def, value), [def, onSetParam]);
  const toggle = useCallback(
    (checked: boolean) => onSetParam(def, checked ? 'true' : 'false'),
    [def, onSetParam]
  );

  if (isBoolParam(def)) {
    const on = effectiveValue === 'true';
    return (
      <div className="flex items-center justify-between gap-3 px-2 py-1.5">
        <span className="text-sm font-medium">{label}</span>
        <Switch size="sm" checked={on} onCheckedChange={toggle} aria-label={`${label}: ${on ? 'on' : 'off'}`} />
      </div>
    );
  }

  const currentLabel = effectiveValue ? prettyParamValue(def, effectiveValue) : '';
  return (
    <DropdownMenuSub>
      <DropdownMenuSubTrigger aria-label={`${label}: ${currentLabel}`} className="px-2">
        <span className="flex-1 text-sm font-medium">{label}</span>
        <span className="text-sm text-muted-foreground">{currentLabel}</span>
      </DropdownMenuSubTrigger>
      <DropdownMenuSubContent className="w-48 p-1">
        <DropdownMenuRadioGroup value={effectiveValue} onValueChange={pick}>
          {def.values.map(value => (
            <DropdownMenuRadioItem key={value.value} value={value.value} closeOnClick className="px-2">
              {prettyParamValue(def, value.value)}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuSubContent>
    </DropdownMenuSub>
  );
};
