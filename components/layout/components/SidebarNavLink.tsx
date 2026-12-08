'use client';

import Link from 'next/link';
import { cn } from '@/lib/utils';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import type { NavItem } from '../constants/nav';

interface SidebarNavLinkProps {
  nav: NavItem;
  active: boolean;
  collapsed: boolean;
}

const LINK_CLASSES =
  'group/nav relative flex h-9 items-center gap-2.5 rounded-md text-[13px] outline-none transition-colors focus-visible:ring-2 focus-visible:ring-sidebar-ring';

/**
 * One sidebar destination. Expanded it is a labelled row; collapsed it becomes
 * a square icon target whose label moves into a right-side tooltip.
 */
export const SidebarNavLink = ({ nav, active, collapsed }: SidebarNavLinkProps) => {
  const Icon = nav.icon;
  const className = cn(
    LINK_CLASSES,
    collapsed ? 'mx-auto w-9 justify-center' : 'px-2.5',
    active
      ? 'bg-sidebar-accent font-medium text-sidebar-accent-foreground'
      : 'text-sidebar-foreground/60 hover:bg-sidebar-accent/50 hover:text-sidebar-accent-foreground'
  );

  const content = (
    <>
      <Icon size={16} className={cn('shrink-0', active ? 'opacity-100' : 'opacity-70')} />
      <span className={cn('min-w-0 truncate', collapsed && 'sr-only')}>{nav.label}</span>
      {active && !collapsed && <span aria-hidden className="ml-auto size-1.5 rounded-full bg-sidebar-primary" />}
    </>
  );

  if (!collapsed) {
    return (
      <Link href={nav.href} aria-current={active ? 'page' : undefined} className={className}>
        {content}
      </Link>
    );
  }

  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Link
            href={nav.href}
            aria-label={nav.label}
            aria-current={active ? 'page' : undefined}
            className={className}
          />
        }
      >
        {content}
      </TooltipTrigger>
      <TooltipContent side="right" sideOffset={10}>
        {nav.label}
      </TooltipContent>
    </Tooltip>
  );
};
