import { APP_ROUTES } from '@/constants/routes';
import { loadTasksBoot } from '@/loaders/tasks';
import { TasksView } from '@/components/tasks/components/tasksView/TasksView';
import { TasksBootNotices } from '@/components/tasks/components/TasksBootNotices';
import type { TaskProviderInfo } from '@/types/tasks';

export const dynamic = 'force-dynamic';

/**
 * Tasks workspace (server): the boot config — providers, repos, templates and
 * the settings defaults — is read via the loader (the services the thin API
 * routes wrap) and handed to the client island. Boot warnings render as
 * toasts; the build form gets its pickers complete (no boot-fetch flash).
 * The live task feed stays client-side (its filters are page state; see
 * components/tasks).
 */
export default async function TasksPage() {
  const { providers, repos, defaultMode, templates, defaultTemplateId } = await loadTasksBoot();
  const unconfigured = providers.filter((p: TaskProviderInfo) => !p.configured);

  const notices = [
    ...unconfigured.map(p => ({
      id: `provider:${p.kind}`,
      message: `${p.label} is not connected.`,
      href: APP_ROUTES.SETTINGS_INTEGRATIONS,
      linkLabel: 'Add an instance in Settings, then Integrations',
    })),
    ...(repos.length === 0
      ? [
          {
            id: 'repos',
            message: 'No repos registered yet.',
            href: APP_ROUTES.SETTINGS_REPOSITORIES,
            linkLabel: 'Add your repos to start flows',
          },
        ]
      : []),
  ];

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <TasksBootNotices notices={notices} />
      <TasksView
        providers={providers}
        repos={repos}
        defaultMode={defaultMode}
        templates={templates}
        defaultTemplateId={defaultTemplateId}
      />
    </div>
  );
}
