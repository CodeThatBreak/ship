import { HeaderActions } from './components/HeaderActions';
import { SearchField } from './components/SearchField';
import type { TableScreenHeaderProps } from './types/header';

/**
 * The table screen's top band: heading and description on the left, a
 * controlled search input and optional actions on the right, with a border
 * under both — the first of the screen's full-width separator lines.
 */
export function Header({
  title,
  description,
  searchValue,
  searchPlaceholder = 'Search…',
  actions,
  onAction,
}: TableScreenHeaderProps) {
  const hasActions = actions !== undefined && actions.length > 0;
  const showSearch = searchValue !== undefined && onAction !== undefined;

  return (
    <header className="flex flex-col items-stretch gap-3 border-b border-border px-4 py-2 sm:flex-row sm:items-center sm:justify-between">
      <div className="min-w-0">
        <h2 className="font-semibold">{title}</h2>
        {description && <p className="mt-0 text-xs text-muted-foreground">{description}</p>}
      </div>
      {(showSearch || hasActions) && (
        <div className="flex w-full shrink-0 items-center justify-end gap-2 sm:w-auto">
          {showSearch && <SearchField value={searchValue} placeholder={searchPlaceholder} onAction={onAction} />}
          {actions && hasActions && onAction && <HeaderActions actions={actions} onAction={onAction} />}
        </div>
      )}
    </header>
  );
}
