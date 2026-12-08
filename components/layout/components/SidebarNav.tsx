'use client';

import type { NavSection } from '../constants/nav';
import { SidebarNavLink } from './SidebarNavLink';

interface SidebarNavProps {
  sections: readonly NavSection[];
  activeHref: string | null;
  collapsed: boolean;
}

/**
 * Scrollable navigation body. Section labels are shown when expanded and
 * replaced by a short divider when collapsed to icons.
 */
export const SidebarNav = ({ sections, activeHref, collapsed }: SidebarNavProps) => {
  return (
    <nav aria-label="Main" className="px-2 py-3">
      {sections.map((section, index) => (
        <div key={section.label} className="mb-4 last:mb-0">
          {collapsed ? (
            index > 0 && <div aria-hidden className="mx-auto mb-2 h-px w-6 bg-sidebar-border" />
          ) : (
            <div className="mb-1 px-2.5 text-[10px] font-medium tracking-[0.14em] text-sidebar-foreground/40 uppercase">
              {section.label}
            </div>
          )}
          <div className="grid gap-0.5">
            {section.items.map(nav => (
              <SidebarNavLink key={nav.href} nav={nav} active={activeHref === nav.href} collapsed={collapsed} />
            ))}
          </div>
        </div>
      ))}
    </nav>
  );
};
