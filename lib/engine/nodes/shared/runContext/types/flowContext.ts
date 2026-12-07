import 'server-only';

import type { Repo } from '../../../../../db/app';
import type { FlowRow, Task } from '../../../../../db/rows';
import type { RunMode } from '../../../../../../constants/execution';

export type ExecMode = RunMode;

export interface FlowCtx {
  flow: FlowRow;
  task: Task;
  repo?: Repo | null; // registered repo (when flow.repo_id set / matched)
  /** Set by `AgentRunNode.turn()` for the duration of one chat turn: the claim
   *  was a CHAT turn, not an auto run. `execute()`'s reply catch reads it — a
   *  REFINE turn's reply never holds (§3.4/R7: the claim reverts and the
   *  message is the reply), while a prompt-as-body FIRST turn (isFirstTurn —
   *  case R10) and the auto run DO hold. Per-turn object: sendChat builds a
   *  fresh ctx per turn, so the marker can never leak across turns. */
  turnClaim?: { previousStatus: string | null };
}
