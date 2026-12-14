import 'server-only';

/**
 * The finalize/recovery contracts between the resolve def and its finisher
 * (`ResolveFinisher`): the pre-run state capture and everything the §6
 * pipeline needs around the agent result. Behavior lives in the finisher —
 * these are the shared shapes only.
 */
import type { NodeRow, CommentRow } from '../../../../../db/rows';
import type { mcpSourcesOf } from '../../../../templates/nodeConfig';

/** MR head + raw CR state + local branch fingerprint before a run (null when unusable). */
export interface CapturedState {
  mrSha: string | null;
  /** the raw host CR state at capture — the F-R13 merged/closed gate input */
  mrState: string | null;
  localRef: string | null;
}

/** Everything finalize (and restart recovery) needs around the agent result. */
export interface FinishParams {
  node: NodeRow;
  repoUrl: string;
  mrIid: number;
  mrBranch: string | null;
  /** every open row at capture (the effects' row lookup) */
  open: readonly CommentRow[];
  /** the ids ACTUALLY presented in the prompt (block cap may drop lines) —
   *  the contract coverage set (T18): capped-out comments owe no decision
   *  and get no effects (the planner iterates decisions only) */
  presentedIds: readonly string[];
  /** pre-run verified state; null on restart recovery (no baseline exists) */
  before: CapturedState | null;
  worktree: string | null;
  label: string;
  model: string | null;
  settingSources: ReturnType<typeof mcpSourcesOf>;
  /** F-R11: THIS run's pre-run flush push landed — its MR-head movement is the run's own verified delta; false on restart recovery */
  flushedPush: boolean;
  /** restart recovery mode: no baseline verify, ledger picked up from the artifact */
  restart: boolean;
}
