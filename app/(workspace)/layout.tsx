import { AppSidebar } from '@/components/layout/AppSidebar';
import { StatusBar } from '@/components/flows/components/StatusBar';
import { WorkspaceMain } from '@/components/layout/WorkspaceMain';

/**
 * Persistent shell for workspace pages (tasks, flows, templates, settings).
 * Fullscreen work surfaces — the flow cockpit (`/flows/[id]`) and the template
 * editor (`/templates/[id]`) — live outside this route group and opt out.
 */
export default function WorkspaceLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex h-dvh flex-col overflow-hidden bg-background">
      <div className="flex min-h-0 flex-1">
        <AppSidebar />
        <WorkspaceMain>{children}</WorkspaceMain>
      </div>
      {/* IDE-style status bar: running agents, open MRs (polls /api/status).
          Spans the full viewport width, below the sidebar like an IDE. */}
      <StatusBar />
    </div>
  );
}
