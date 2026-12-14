'use client';

import { useCallback, useMemo, useState } from 'react';
import { ChevronDown, X } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { cn } from '@/lib/utils';
import type { CatalogModel, ModelChoice } from '@/types/modelSpec';
import { useModelCatalog } from '@/components/chat/hooks/useModelCatalog';
import type { ModelParameterDefinition } from '@/components/chat/modelSelector/modelParams';
import { defaultParamsOf, isBoolParam, paramsOf, prettyParamValue } from '@/components/chat/modelSelector/modelParams';
import { ModelList } from './components/ModelList';
import { ModelParams } from './components/ModelParams';
import { ModelProviderIcon } from './components/ModelProviderIcon';

/** Placeholder model shown when the catalog carries nothing usable. */
const NO_MODEL: CatalogModel = { id: '', displayName: 'Model' };

/**
 * The standalone model selector for use outside chat (settings defaults,
 * run dialogs, …): one pill trigger naming the model and previewing its
 * parameters, opening a shadcn DropdownMenu with the scrollable model list and —
 * below it, in the same panel — every parameter the selected model
 * exposes. The value is structured data ({ id, params }); `null` selects
 * the account's default model, resolved from the catalog so the list
 * preselects it. Picking a model drops the previous model's params (menu
 * semantics: selecting closes the dropdown). An explicit pick carries a
 * × that clears back to the account default.
 */
export const ModelSelector = ({
  value,
  onChange,
  disabled = false,
  className,
}: {
  value?: ModelChoice | null;
  onChange: (choice: ModelChoice | null) => void;
  /** the pick is temporarily unavailable (e.g. a save is in flight) */
  disabled?: boolean;
  className?: string;
}) => {
  const [open, setOpen] = useState(false);
  const { data, isLoading, isError, refetch } = useModelCatalog();
  const models = useMemo(() => data?.catalog ?? [], [data]);
  // nothing picked = the account's default model; resolve it (id + params)
  const valueId = value?.id || data?.defaultChoice?.id || data?.default || '';
  // explicit params of the picked model only — the catalog default's params
  // belong to the default model and must not leak into a different pick
  const valueParams = useMemo(
    () => value?.params ?? (value ? {} : (data?.defaultChoice?.params ?? {})),
    [value, data]
  );
  const options = useMemo<CatalogModel[]>(
    () =>
      models.some(m => m.id === valueId)
        ? models
        : valueId
          ? [...models, { id: valueId, displayName: valueId }]
          : models,
    [models, valueId]
  );

  const current = options.find(m => m.id === valueId);
  const paramDefs = useMemo<ModelParameterDefinition[]>(() => (current ? paramsOf(current) : []), [current]);
  const effectiveParams = useMemo(
    () => ({ ...defaultParamsOf(current), ...valueParams }),
    [current, valueParams]
  );

  const modelLabel = current?.displayName ?? (valueId || NO_MODEL.displayName);
  // the trigger's muted preview: effective parameter values ("Medium", …).
  // Boolean params preview by their on-label when on (omitted when off) —
  // by the parameter's own label when the catalog gives the `true` value
  // no readable displayName, never as the raw "true" (e.g. thinking)
  const previewOf = (def: ModelParameterDefinition, v: string): string => {
    if (!v) return '';
    const label = def.displayName ?? def.id;
    if (isBoolParam(def)) {
      if (v !== 'true') return '';
      const onLabel = def.values.find(x => x.value === 'true')?.displayName;
      return onLabel && onLabel.toLowerCase() !== 'true' ? onLabel : label;
    }
    const pretty = prettyParamValue(def, v);
    return pretty.toLowerCase() === 'true' || pretty.toLowerCase() === 'false' ? label : pretty;
  };
  const paramsPreview = paramDefs
    .map(def => previewOf(def, effectiveParams[def.id] ?? ''))
    .filter(Boolean)
    .join(' · ');

  const setModel = useCallback((id: string) => onChange(id ? { id } : null), [onChange]);
  const setParam = useCallback(
    (def: ModelParameterDefinition, rawValue: string | null) => {
      const next = { ...valueParams };
      if (rawValue) next[def.id] = rawValue;
      else delete next[def.id];
      onChange({ id: valueId, params: next });
    },
    [onChange, valueId, valueParams]
  );
  const retry = useCallback(() => {
    void refetch();
  }, [refetch]);
  const clear = useCallback(() => onChange(null), [onChange]);
  // the catalog hasn't resolved a display name yet (nothing picked, or an
  // explicit pick the in-flight catalog hasn't confirmed): the trigger
  // shimmers instead of flashing the placeholder/raw id label
  const showLoadingShimmer = isLoading && !models.some(m => m.id === valueId);

  return (
    <div className={cn('flex items-center gap-1', className)}>
      <DropdownMenu open={open} onOpenChange={setOpen}>
        <DropdownMenuTrigger
          render={
            <Button
              type="button"
              variant="outline"
              disabled={disabled}
              aria-label={`Model: ${showLoadingShimmer ? 'loading' : modelLabel}`}
              title={
                showLoadingShimmer
                  ? 'Loading models…'
                  : isError
                    ? 'Model catalog failed to load. Open the menu to retry'
                    : 'Choose a model and its parameters'
              }
              className="max-w-full gap-2"
            />
          }
        >
          {valueId && <ModelProviderIcon modelId={valueId} className="size-4 shrink-0 text-muted-foreground" />}
          {showLoadingShimmer ? (
            <Skeleton className="h-4 w-28" aria-hidden="true" />
          ) : (
            <>
              <span className="truncate font-medium">{modelLabel}</span>
              {paramsPreview && <span className="truncate text-muted-foreground">{paramsPreview}</span>}
            </>
          )}
          <ChevronDown
            className={cn('size-4 shrink-0 text-muted-foreground transition-transform', open && 'rotate-180')}
            aria-hidden="true"
          />
        </DropdownMenuTrigger>
        <DropdownMenuContent
          align="start"
          side="bottom"
          sideOffset={8}
          className="min-w-72 overflow-visible"
        >
          <ModelList
            models={options}
            catalogEmpty={models.length === 0}
            valueId={valueId}
            isLoading={isLoading}
            isError={isError}
            onSelect={setModel}
            onRetry={retry}
          />
          {paramDefs.length > 0 && (
            <>
              <DropdownMenuSeparator />
              <ModelParams paramDefs={paramDefs} effectiveParams={effectiveParams} onSetParam={setParam} />
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
      {value?.id && (
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          disabled={disabled}
          onClick={clear}
          aria-label="Clear model selection"
          title="Clear the selection — runs fall back to the account default model"
        >
          <X className="size-4" aria-hidden="true" />
        </Button>
      )}
    </div>
  );
};
