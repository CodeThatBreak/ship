'use client';
/**
 * The workspace content column around `{children}` of the workspace layout.
 * Standard pages get the padded, max-width column; routes listed in
 * `APP_SHELL.FULL_BLEED_ROUTES` render edge-to-edge — the column becomes a
 * full-height flex stack so the page (e.g. a table screen) owns its internal
 * scrolling while its header band touches the sidebar.
 */
import type { ReactNode } from 'react';
import { usePathname } from 'next/navigation';
import { cn } from '@/lib/utils';
import { APP_SHELL } from './constants/shell';

const PADDED_COLUMN_CLASSES = 'mx-auto w-full max-w-[1440px] flex-1 px-8 py-8';
const FULL_BLEED_COLUMN_CLASSES = 'mx-auto flex w-full min-h-0 max-w-none flex-1 flex-col';

function isFullBleed(pathname: string): boolean {
  return APP_SHELL.FULL_BLEED_ROUTES.some(route => pathname === route || pathname.startsWith(`${route}/`));
}

export function WorkspaceMain({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  return (
    <main className="flex min-h-0 min-w-0 flex-1 flex-col overflow-y-auto">
      <div className={cn(isFullBleed(pathname) ? FULL_BLEED_COLUMN_CLASSES : PADDED_COLUMN_CLASSES)}>
        {children}
      </div>
    </main>
  );
}
