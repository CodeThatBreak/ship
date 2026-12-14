import { DropdownMenuRadioItem } from '@/components/ui/dropdown-menu';
import type { CatalogModel } from '@/types/modelSpec';
import { ModelProviderIcon } from './ModelProviderIcon';

/**
 * One model row in the dropdown: a radio item (built-in check indicator)
 * with the provider glyph, display name and its description (or id when
 * the catalog carries none). Selection is handled by the surrounding
 * RadioGroup, so no per-row callback is created in the list's `.map()`.
 */
export const ModelListItem = ({ model }: { model: CatalogModel }) => {
  const subtitle = model.description ?? (model.id !== model.displayName ? model.id : null);

  return (
    <DropdownMenuRadioItem value={model.id} closeOnClick className="items-start gap-2 px-2">
      <ModelProviderIcon modelId={model.id} className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="truncate text-sm font-medium">{model.displayName}</span>
        {subtitle && <span className="truncate text-xs font-normal text-muted-foreground">{subtitle}</span>}
      </span>
    </DropdownMenuRadioItem>
  );
};
