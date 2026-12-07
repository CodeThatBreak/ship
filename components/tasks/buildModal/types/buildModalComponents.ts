import type { ExecutionMode, RepoSummary, TemplateOption } from '@/types/tasks';
import type { BuildModalAction } from './buildModalActions';

export interface BuildModalFooterProps {
  onCancel: () => void;
  onStartBuild: () => void;
  canStartBuild: boolean;
  isPending: boolean;
}

export interface BuildModalSelectionsProps {
  repos: RepoSummary[];
  templates: TemplateOption[];
  repoId: string;
  templateId: string;
  executionMode: ExecutionMode;
  localModeUnavailable: boolean;
  onAction: (action: BuildModalAction) => void;
}
