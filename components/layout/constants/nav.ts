import {
  Blocks,
  FolderGit2,
  LayoutTemplate,
  ListTree,
  Plug,
  Settings2,
  Workflow,
  type LucideIcon,
} from 'lucide-react';
import { APP_ROUTES } from '@/constants/routes';

export type NavItem = {
  label: string;
  href: string;
  icon: LucideIcon;
};

export type NavSection = {
  label: string;
  items: NavItem[];
};

const item = (label: string, href: string, icon: LucideIcon): NavItem => ({ label, href, icon });

/** Sidebar navigation grouped into sections (AGENTS.md §2.7). */
export const NAV_SECTIONS: NavSection[] = [
  {
    label: 'Workspace',
    items: [
      item('Tasks', APP_ROUTES.TASKS, ListTree),
      item('Flows', APP_ROUTES.FLOWS, Workflow),
      item('Templates', APP_ROUTES.TEMPLATES, LayoutTemplate),
      item('Template Nodes', APP_ROUTES.TEMPLATE_NODES, Blocks),
    ],
  },
  {
    label: 'Settings',
    items: [
      item('General', APP_ROUTES.SETTINGS, Settings2),
      item('Repositories', APP_ROUTES.SETTINGS_REPOSITORIES, FolderGit2),
      item('Integrations', APP_ROUTES.SETTINGS_INTEGRATIONS, Plug),
    ],
  },
];

/** Flat list used to resolve the active nav item from the current pathname. */
export const ALL_NAV_ITEMS = NAV_SECTIONS.flatMap(section => section.items);
