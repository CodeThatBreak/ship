import 'server-only';

// ── the flow entry node ──────────────────────────────────────────────────────
import { NodeDefinition } from '../../shared/nodeDefinition';
import { type FlowCtx } from '../../shared/runContext/types/flowContext';
import { type NodeTriggerRun } from '../../shared/types/nodeTriggerRun';
import { type RunOutcome } from '../../shared/types/runOutcome';
import type { RecoveryResult } from '../../shared/types/recovery';
import type { NodeCapabilities } from '../../shared/capabilities';
import { NODE_KEYS } from '../../../constants/nodeKeys';
import { StartPayload } from './schema';
import { StartContractConfigSchema } from '@/modules/startContract/schemas';
import { parseStartContract, validateAgainstContract } from '@/modules/startContract/utils';

/**
 * The Start node — a template's entry point. It carries the branch trigger
 * (node with no incoming edge), finishes immediately, and publishes the
 * values the flow starts with (§5 start contract). Its outgoing edges
 * activate the rest of the template. Auto-started when the flow runs
 * (flow.start() — webhook/schedule trigger or the explicit start action for
 * manual templates).
 *
 * The contract (declared on the instance config) defines the fields a flow
 * starts with — one list serves as input AND output: whatever the trigger
 * provides is validated against it and published, so downstream nodes map
 * from those variables. Who provides the values follows the start mode:
 * auto → the authored field defaults; manual → the user fills the
 * form when triggering; webhook → the delivery payload must match the
 * contract. Without a declared contract the node behaves exactly as before
 * (finishes immediately, publishes nothing).
 */

export class StartNode extends NodeDefinition<StartPayload, StartPayload> {
  readonly key = NODE_KEYS.START;
  readonly label = 'Start';
  readonly promptKeys = [] as const;
  /** ahead of the plan node (10) so graphs display flow entry first */
  readonly order = 5;
  override readonly edges = [] as const;
  override readonly isEntry = true;
  override readonly capabilities: NodeCapabilities = { panelTitle: 'Flow start' };
  /** nothing to recover — it just completes */
  override readonly retryable = false;

  readonly inputSchema = StartPayload;
  readonly outputSchema = StartPayload;

  /** the contract knobs — edited through the configurator's dedicated start
   *  contract editor, not the generic config form (configFields stays empty) */
  override readonly configSchema = StartContractConfigSchema;
  override readonly configFields = [] as const;

  /** the engine's auto-start input = whatever the flow trigger provided
   * (webhook delivery body / schedule fire payload — null for manual flows) */
  override async triggerRuns(ctx: FlowCtx): Promise<NodeTriggerRun[]> {
    return [{ input: (ctx.flow.triggerPayload as StartPayload | null) ?? {} }];
  }

  async run(ctx: FlowCtx, input: StartPayload, config: Record<string, unknown>): Promise<RunOutcome> {
    // a malformed declared contract throws InvalidStartContractError (T28) —
    // propagated like the validation failure below: the engine marks the
    // node failed instead of silently publishing unvalidated values
    const fields = parseStartContract(config);
    let output: Record<string, unknown> = {};
    let event = 'Flow started';
    if (fields.length) {
      const v = validateAgainstContract(fields, input);
      if (!v.ok) {
        // fails loudly — the engine marks the node failed with this message,
        // and (via startFromTemplate) a webhook delivery is rejected outright
        throw new Error(`start contract violated. ${v.error}`);
      }
      output = v.values;
      event = `Flow started. Publishing ${Object.keys(output).join(', ') || 'no values'}`;
    }
    return await this.applyOutcome(ctx, {
      output,
      status: 'done',
      event,
      reply: fields.length ? `Flow started with ${Object.keys(output).length} input value(s).` : 'Flow started.',
    });
  }

  /** Nothing to recover — and no run row exists to publish a terminal from.
   *  Per the recovery ABI (T28) `recovered` requires a terminal outcome, so
   *  this is `manual`: the seam fails the node for retry, and a retry simply
   *  re-runs the synchronous start. */
  async recover(): Promise<RecoveryResult> {
    return {
      kind: 'manual',
      reason: 'the start node has no persisted run to recover. Retry re-runs it (it completes synchronously)',
    };
  }
}
