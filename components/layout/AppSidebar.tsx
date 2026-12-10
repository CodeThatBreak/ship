'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useMemo } from 'react';
import { APP_ROUTES } from '@/constants/routes';
import { cn } from '@/lib/utils';
import { ScrollArea } from '@/components/ui/scroll-area';
import { AppMark } from './AppMark';
import { SidebarNav } from './components/SidebarNav';
import { ALL_NAV_ITEMS, NAV_SECTIONS } from './constants/nav';
import { APP_SHELL } from './constants/shell';
import { SIDEBAR } from './constants/sidebar';
import { useSidebarCollapsed } from './hooks/useSidebarCollapsed';
import { pickActiveNavHref } from './utils/activeNavHref';

/**
 * Workspace sidebar: brand header, grouped navigation and a collapse control
 * pinned to the bottom. Collapses to an icon rail (with tooltips) and persists
 * the preference; the edge strip toggles it too, like an IDE panel.
 */
interface AppSidebarProps {
  /** Collapse state read from the cookie by the server layout, so SSR paints
   *  the sidebar at its stored width instead of shifting after hydration. */
  initialCollapsed?: boolean;
}

export const AppSidebar = ({ initialCollapsed = false }: AppSidebarProps) => {
  const pathname = usePathname();
  const activeHref = useMemo(() => pickActiveNavHref(pathname, ALL_NAV_ITEMS), [pathname]);
  const { collapsed, toggle } = useSidebarCollapsed(initialCollapsed);
  const toggleLabel = collapsed ? 'Expand sidebar' : 'Collapse sidebar';

  return (
    <aside
      className={cn(
        'relative flex h-full min-h-0 shrink-0 flex-col border-r border-sidebar-border bg-sidebar transition-[width] duration-200 ease-out',
        collapsed ? SIDEBAR.WIDTH_COLLAPSED : SIDEBAR.WIDTH
      )}
    >
      <div className={cn('flex h-14 shrink-0 items-center', collapsed ? 'justify-center' : 'px-3.5')}>
        <Link
          href={APP_ROUTES.TASKS}
          className="flex min-w-0 items-center gap-2.5 rounded-md outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring"
        >
          <AppMark size={30} />
          <span className={cn('min-w-0 truncate font-brand text-2xl leading-none', collapsed && 'sr-only')}>
            {APP_SHELL.PRODUCT_NAME}
          </span>
        </Link>
      </div>

      <ScrollArea className="flex-1">
        <SidebarNav sections={NAV_SECTIONS} activeHref={activeHref} collapsed={collapsed} />
      </ScrollArea>

      <button
        type="button"
        onClick={toggle}
        aria-label={toggleLabel}
        className="absolute inset-y-0 -right-1 z-30 hidden w-2 cursor-col-resize rounded-full transition-colors hover:bg-sidebar-border/60 focus-visible:ring-2 focus-visible:ring-sidebar-ring focus-visible:outline-none sm:block"
      />
    </aside>
  );
};
