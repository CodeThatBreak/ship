'use client';
import type { ComponentType } from 'react';
import { CheckCircle2, Cpu, XCircle } from 'lucide-react';
import { CursorIcon } from '../../icons/CursorIcon';
import { GitLabIcon } from '../../icons/GitLabIcon';
import { JiraIcon } from '../../icons/JiraIcon';
import { PROVIDER_KIND } from '../../integrations/constants/providers';
import type { Settings } from '@/types/settings';
import { Badge } from '@/components/ui/badge';

/** One entry of the status strip: icon + label + how to read its readiness
 *  from the settings payload. Static — hoisted so the identity is stable. */
const STATUS_ITEMS: ReadonlyArray<{
  label: string;
  icon: ComponentType<{ className?: string }>;
  isOk: (s: Settings) => boolean;
}> = [
  { label: 'Cursor (Harness)', icon: CursorIcon, isOk: s => Boolean(s.status.cursorApiKeySet) },
  { label: 'Local runtime', icon: Cpu, isOk: s => s.status.localAgentConfigured },
  {
    label: 'GitLab',
    icon: GitLabIcon,
    isOk: s => s.status.gitHosts?.[PROVIDER_KIND.GITLAB] ?? false,
  },
  {
    label: 'Jira',
    icon: JiraIcon,
    isOk: s => s.status.taskProviders?.[PROVIDER_KIND.JIRA] ?? false,
  },
];

/** The status badges: harness, local runtime and the configured integrations
 *  (badges go green when the counterpart is ready, amber otherwise). Rendered
 *  as the body of the page's Status overlay section. */
export const StatusBar = ({ settings }: { settings: Settings }) => (
  <div className="flex flex-wrap gap-2.5 items-center">
    {STATUS_ITEMS.map(({ label, icon: Icon, isOk }) => {
      const ok = isOk(settings);
      return (
        <Badge key={label} className={ok ? 'bg-success/10 text-success' : 'bg-warning/10 text-warning'}>
          <Icon />
          {label}
          {ok ? <CheckCircle2 /> : <XCircle />}
        </Badge>
      );
    })}
  </div>
);
