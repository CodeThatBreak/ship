import { cookies } from 'next/headers';
import { AppSidebar } from '@/components/layout/AppSidebar';
import { StatusBar } from '@/components/flows/components/StatusBar';
import { WorkspaceMain } from '@/components/layout/WorkspaceMain';
import { SIDEBAR } from '@/components/layout/constants/sidebar';
import { parseSidebarCollapsed } from '@/components/layout/utils/sidebarCollapsed';

/**
 * Persistent shell for workspace pages (tasks, flows, templates, settings).
 * Fullscreen work surfaces — the flow cockpit (`/flows/[id]`) and the template
 * editor (`/templates/[id]`) — live outside this route group and opt out.
 *
 * The sidebar's collapse preference is read from its cookie here so the
 * server renders the sidebar at its stored width; reading it only on the
 * client shifted the whole layout after hydration.
 */
export default async function WorkspaceLayout({ children }: { children: React.ReactNode }) {
  const cookieStore = await cookies();
  const initialCollapsed = parseSidebarCollapsed(cookieStore.get(SIDEBAR.COOKIE_KEY)?.value);

  return (
    <div className="flex h-dvh flex-col overflow-hidden bg-background">
      <div className="flex min-h-0 flex-1">
        <AppSidebar initialCollapsed={initialCollapsed} />
        <WorkspaceMain>{children}</WorkspaceMain>
      </div>
      {/* IDE-style status bar: running agents, open MRs (polls /api/status).
          Spans the full viewport width, below the sidebar like an IDE. */}
      <StatusBar />
    </div>
  );
}
