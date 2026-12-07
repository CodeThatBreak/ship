import type { ExecutionMode } from '@/constants/execution';
import type { LiveTask, RepoSummary, TemplateOption } from '@/types/tasks';
import type { StartContractValidationFailure } from '@/modules/startContract/types';

export interface BuildModalDefaults {
  defaultMode: ExecutionMode;
  defaultTemplateId: string;
}

export interface BuildModalProps extends BuildModalDefaults {
  task: LiveTask;
  repos: RepoSummary[];
  templates: TemplateOption[];
  onClose: () => void;
}

export interface BuildModalState {
  repoId: string;
  executionMode: ExecutionMode;
  templateId: string;
  startValuesByTemplate: Record<string, Record<string, unknown>>;
  startError: StartContractValidationFailure | null;
}
