import type { ReactNode } from 'react';
import { useInfiniteScroll } from '@/hooks/useInfiniteScroll';
import { TABLE_SCREEN_ACTION } from './constants/action';
import { Header } from './components/header/Header';
import type { TableScreenHeaderAction } from './components/header/types/header';
import type { TableScreenChromeAction } from './types/action';

const NOOP = () => {};

export type TableScreenLayoutProps = {
  /** Screen heading, rendered above the description. */
  title: string;
  /** Muted line under the heading, above the header's border. */
  description?: ReactNode;
  /** Controlled search input on the right of the header band — wire it to
   *  the same state that keys the table's query. */
  searchValue?: string;
  searchPlaceholder?: string;
  /** Extra actions rendered at the right of the header band. */
  actions?: readonly TableScreenHeaderAction[];
  /** The separator row between header and table — e.g. the table screen
   *  `Toolbar` (view switcher + actions + applied-filter chips). */
  toolbar?: ReactNode;
  /** The single dispatch for search typing, header-action clicks and the
   *  scroll-pagination sentinel (`REACHED_END`). */
  onAction?: (action: TableScreenChromeAction) => void;
  /** Enables the bottom sentinel that dispatches `REACHED_END` — wire it to
   *  `useInfiniteQuery`'s `fetchNextPage` for scroll pagination. */
  reachEndEnabled?: boolean;
  /** When true the bottom sentinel stops firing (all pages fetched / a fetch
   *  in flight). Defaults to disabled when `reachEndEnabled` is not set. */
  reachEndDisabled?: boolean;
  /** Rendered under the table at the bottom of the scroll area — e.g. a
   *  loading-more spinner or an end-of-rows marker. */
  footer?: ReactNode;
  /** The table. Rendered inside the layout's own scroll area. */
  children: ReactNode;
};

/**
 * Layout for a table screen: a header band (title, description, search, border),
 * the toolbar row, then the table in the layout's own scroll area filling the
 * remaining height. Intended for full-bleed workspace routes where the header
 * band touches the sidebar and the page owns its internal scrolling.
 *
 * Scroll pagination is built in: `reachEndEnabled` + `reachEndDisabled` drive a
 * bottom sentinel (`useInfiniteScroll`) so callers never page by page numbers.
 */
export function TableScreenLayout({
  title,
  description,
  searchValue,
  searchPlaceholder,
  actions,
  toolbar,
  onAction,
  reachEndEnabled = false,
  reachEndDisabled,
  footer,
  children,
}: TableScreenLayoutProps) {
  const sentinelRef = useInfiniteScroll({
    onIntersect:
      onAction && reachEndEnabled
        ? () => onAction({ type: TABLE_SCREEN_ACTION.REACHED_END, payload: {} })
        : NOOP,
    disabled: reachEndDisabled ?? (!reachEndEnabled || onAction === undefined),
  });

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <Header
        title={title}
        description={description}
        searchValue={searchValue}
        searchPlaceholder={searchPlaceholder}
        actions={actions}
        onAction={onAction}
      />
      {toolbar}
      <div className="min-h-0 flex-1 overflow-y-auto">
        {children}
        {footer}
        {reachEndEnabled && onAction && <div ref={sentinelRef} aria-hidden="true" className="h-px" />}
      </div>
    </div>
  );
}
