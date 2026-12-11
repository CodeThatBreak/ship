'use client';
import { useCallback, useEffect, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { Cpu, GitBranch, ListTree, Link2, XCircle } from 'lucide-react';
import { GitTab } from './GitTab';
import { TaskTab } from './TaskTab';
import { HarnessTab } from './HarnessTab';
import { useSettingsPageError } from '../hooks/useSettingsPageError';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { ControlledTabs } from '@/components/shared/ControlledTabs';
import { TabsContent } from '@/components/ui/tabs';
import {
  INTEGRATIONS_TAB_QUERY_KEY,
  integrationsSettingsHref,
  parseIntegrationsTabFromQuery,
} from './constants/hrefs';
import { INTEGRATIONS_TAB, type IntegrationsTab } from './constants/tabs';

const INTEGRATIONS_TABS = [
  { value: INTEGRATIONS_TAB.GIT, label: 'Git', icon: GitBranch },
  { value: INTEGRATIONS_TAB.TASK, label: 'Task', icon: ListTree },
  { value: INTEGRATIONS_TAB.HARNESS, label: 'Harness', icon: Cpu },
] as const;

/** Settings → Integrations client island — each tab owns its instance queries. */
export const IntegrationsSettingsPage = () => {
  const { actionError, reportError, clearError } = useSettingsPageError();
  const searchParams = useSearchParams();
  const router = useRouter();
  const [tab, setTab] = useState<IntegrationsTab>(() =>
    parseIntegrationsTabFromQuery(searchParams.get(INTEGRATIONS_TAB_QUERY_KEY))
  );
  const [connectOpen, setConnectOpen] = useState(false);

  useEffect(() => {
    setTab(parseIntegrationsTabFromQuery(searchParams.get(INTEGRATIONS_TAB_QUERY_KEY)));
  }, [searchParams]);

  const onTabChange = useCallback(
    (next: IntegrationsTab) => {
      setTab(next);
      const href = integrationsSettingsHref(next);
      router.replace(href, { scroll: false });
    },
    [router]
  );

  const onError = (message: string | null) => {
    if (message === null) {
      clearError();
      return;
    }
    reportError(message);
  };

  return (
    <div className="flex min-h-full flex-col">
      <header className="mb-7">
        <h1 className="text-lg font-semibold tracking-tight m-0">Integrations</h1>
        <p className="text-muted-foreground text-[13px] mt-1 mb-0">
          Credentials for your git hosts, task providers and the agent harness.
        </p>
      </header>

      {actionError && (
        <Alert variant="destructive" className="mb-5 flex items-center gap-2">
          <XCircle size={16} />
          <span className="flex-1">{actionError}</span>
        </Alert>
      )}

      <ControlledTabs
        items={INTEGRATIONS_TABS}
        value={tab}
        onValueChange={onTabChange}
        ariaLabel="Integration types"
        className="flex-1"
        listContainerClassName="flex items-center justify-between gap-3 mb-2"
        actions={
          <Button size="sm" variant="outline" onClick={() => setConnectOpen(true)}>
            <Link2 size={13} /> Connect
          </Button>
        }
      >
        <TabsContent value={INTEGRATIONS_TAB.GIT} className="flex flex-1 flex-col">
          <GitTab open={connectOpen} onOpenChange={setConnectOpen} onError={onError} />
        </TabsContent>
        <TabsContent value={INTEGRATIONS_TAB.TASK} className="flex flex-1 flex-col">
          <TaskTab open={connectOpen} onOpenChange={setConnectOpen} onError={onError} />
        </TabsContent>
        <TabsContent value={INTEGRATIONS_TAB.HARNESS} className="flex flex-1 flex-col">
          <HarnessTab open={connectOpen} onOpenChange={setConnectOpen} onError={onError} />
        </TabsContent>
      </ControlledTabs>
    </div>
  );
};
