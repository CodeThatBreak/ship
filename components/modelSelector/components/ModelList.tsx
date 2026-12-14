import { Fragment } from 'react';
import { TriangleAlert } from 'lucide-react';

import { Button } from '@/components/ui/button';
import {
  DropdownMenuGroup,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuSeparator,
} from '@/components/ui/dropdown-menu';
import { providerOf } from '@/components/chat/modelSelector/modelParams';
import type { CatalogModel } from '@/types/modelSpec';
import { ModelListItem } from './ModelListItem';
import { ModelListSkeleton } from './ModelListSkeleton';

/** Catalog order within each provider; providers sorted by name. */
const groupByProvider = (models: CatalogModel[]): [string, CatalogModel[]][] => {
  const groups = new Map<string, CatalogModel[]>();
  for (const model of models) {
    const provider = providerOf(model.id);
    const group = groups.get(provider) ?? [];
    group.push(model);
    groups.set(provider, group);
  }
  return [...groups.entries()].sort(([a], [b]) => a.localeCompare(b));
};

/**
 * The picker's model section inside the dropdown: every catalog model in
 * one scrollable radio group, grouped by provider under a label per group
 * (no "more models" overflow — the section itself scrolls, pinned above
 * the parameters), or the §2.8 loading /
 * error / empty state when there is nothing to list. A refetch error or
 * reload keeps the current list on screen; the error replaces it only
 * when no models are available to show.
 */
export const ModelList = ({
  models,
  catalogEmpty,
  valueId,
  isLoading,
  isError,
  onSelect,
  onRetry,
}: {
  /** models to render (catalog plus a stored pick missing from it, if any) */
  models: CatalogModel[];
  /** the raw catalog carried nothing — keyed separately because `models`
   *  can still hold the synthetic current-model row in that case */
  catalogEmpty: boolean;
  /** the selected model id ("" = nothing resolved yet) */
  valueId: string;
  isLoading: boolean;
  isError: boolean;
  onSelect: (id: string) => void;
  onRetry: () => void;
}) => {
  if (isError && catalogEmpty) {
    return (
      <div className="flex flex-col items-center gap-2 px-2 py-6 text-center">
        <TriangleAlert className="size-4 text-destructive" aria-hidden="true" />
        <p className="text-sm text-muted-foreground">Models failed to load.</p>
        <Button type="button" variant="outline" size="sm" onClick={onRetry}>
          Retry
        </Button>
      </div>
    );
  }

  if (isLoading && catalogEmpty) {
    return (
      <>
        <span className="sr-only">Loading models…</span>
        <ModelListSkeleton />
      </>
    );
  }

  if (catalogEmpty) {
    return <p className="px-2 py-6 text-center text-sm text-muted-foreground">No models available.</p>;
  }

  return (
    // the list scrolls in its own pinned region (parameters below stay put);
    // scrollbar forced visible — overlay scrollbars otherwise stay hidden
    // until scrolling, which reads as "no scrollbar"
    <div
      role="group"
      aria-label="Models"
      className="flex max-h-80 flex-col overflow-x-hidden overflow-y-auto overscroll-contain [scrollbar-width:thin] [scrollbar-color:color-mix(in_oklch,var(--foreground)_25%,transparent)_transparent] [&::-webkit-scrollbar]:w-2 [&::-webkit-scrollbar-track]:bg-transparent [&::-webkit-scrollbar-thumb]:rounded-full [&::-webkit-scrollbar-thumb]:bg-foreground/25 [&::-webkit-scrollbar-thumb:hover]:bg-foreground/40"
    >
      <DropdownMenuRadioGroup value={valueId} onValueChange={(v: string | null) => onSelect(v ?? '')}>
        {groupByProvider(models).map(([provider, group], gi) => (
          <Fragment key={provider}>
            {gi > 0 && <DropdownMenuSeparator className="mx-0" />}
            <DropdownMenuGroup>
              <DropdownMenuLabel>{provider}</DropdownMenuLabel>
              {group.map(model => (
                <ModelListItem key={model.id} model={model} />
              ))}
            </DropdownMenuGroup>
          </Fragment>
        ))}
      </DropdownMenuRadioGroup>
    </div>
  );
};
