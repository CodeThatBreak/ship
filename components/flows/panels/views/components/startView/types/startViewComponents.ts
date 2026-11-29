import type { NodeAction } from '@/modules/nodeStatus/types/nodeAction';
import type { StartViewPhase } from '../constants/startViewPhases';

export interface StartViewContentProps {
  /** The one status key the body branches on (see `START_VIEW_PHASE`). */
  phase: StartViewPhase;
  approvalStart: boolean;
  needsInput: boolean;
  missingRequiredCount: number;
  fieldCount: number;
  actions: NodeAction[];
  onAction: (actionId: string) => void;
  output: Record<string, unknown>;
  nodeKey: string;
}
