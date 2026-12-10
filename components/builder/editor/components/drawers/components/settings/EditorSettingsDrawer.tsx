'use client';
/**
 * The flow-settings drawer: template meta + how flows start from it, through
 * the shared FlowSettingsBody (Schedule, the delivery filter, the task
 * context). The webhook hook details live in the gallery's
 * WebhookPayloadDialog.
 */
import { Settings2 } from 'lucide-react';
import { Sheet, SheetBody, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { FlowSettingsBody, type RepoOption } from '@/components/templateEditor/components/flowSettings/FlowSettings';
import type { TaskProviderInfo } from '@/components/templateEditor/types';
import type { EditorTaskChoice } from '@/types/templateEditor';
import type { Draft } from '@/components/templateEditor/draft';

export interface EditorSettingsDrawerProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  draft: Draft;
  readonly: boolean;
  providers: TaskProviderInfo[];
  repos: RepoOption[];
  providersPending?: boolean;
  providersError?: string | null;
  onRetryProviders?: () => void;
  reposPending?: boolean;
  reposError?: string | null;
  onRetryRepos?: () => void;
  tasks: EditorTaskChoice[];
  tasksPending?: boolean;
  tasksError?: string | null;
  onRetryTasks?: () => void;
  templateId: string;
  /** the start contract's fields — the delivery filter's payload vocabulary */
  triggerFields?: { key: string; label?: string; type?: string }[];
  onTemplateChange: (patch: Partial<Draft['template']>) => void;
}

export function EditorSettingsDrawer({
  open,
  onOpenChange,
  draft,
  readonly,
  providers,
  repos,
  providersPending,
  providersError,
  onRetryProviders,
  reposPending,
  reposError,
  onRetryRepos,
  tasks,
  tasksPending,
  tasksError,
  onRetryTasks,
  templateId,
  triggerFields,
  onTemplateChange,
}: EditorSettingsDrawerProps) {
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent>
        <SheetHeader>
          <SheetTitle className="flex items-center gap-2">
            <Settings2 size={14} className="text-muted-foreground" /> Flow settings
          </SheetTitle>
          <SheetDescription>Template meta + how flows start from it.</SheetDescription>
        </SheetHeader>
        <SheetBody>
          <FlowSettingsBody
            draft={draft}
            readonly={readonly}
            providers={providers}
            repos={repos}
            providersPending={providersPending}
            providersError={providersError}
            onRetryProviders={onRetryProviders}
            reposPending={reposPending}
            reposError={reposError}
            onRetryRepos={onRetryRepos}
            tasks={tasks}
            tasksPending={tasksPending}
            tasksError={tasksError}
            onRetryTasks={onRetryTasks}
            templateId={templateId}
            triggerFields={triggerFields}
            onChange={onTemplateChange}
          />
        </SheetBody>
      </SheetContent>
    </Sheet>
  );
}
