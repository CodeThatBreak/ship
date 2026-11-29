import type { NodeAction } from '@/modules/nodeStatus/types/nodeAction';
import type { StartViewCtaAction } from '../constants/startViewCta';
import type { StartViewPhase } from '../constants/startViewPhases';

export type StartViewNodeAction = Omit<NodeAction, 'id'> & {
  id: StartViewCtaAction;
};

export interface StartViewContentProps {
  /** The one status key the body branches on (see `START_VIEW_PHASE`). */
  phase: StartViewPhase;
  approvalStart: boolean;
  needsInput: boolean;
  missingRequiredCount: number;
  fieldCount: number;
  actions: StartViewNodeAction[];
  onAction: (actionId: StartViewCtaAction) => void;
  output: Record<string, unknown>;
  nodeKey: string;
}
