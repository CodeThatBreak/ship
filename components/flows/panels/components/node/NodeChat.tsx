'use client';
import ChatPanel from '@/components/chat/feed/ChatPanel';
import ChatPanelSkeleton from '@/components/chat/feed/ChatPanelSkeleton';
import { InlineError } from '@/components/shared/InlineError';
import { FLOW_ACTION } from '@/constants/flow';
import { PIPELINE_NODE_TYPE, PIPELINE_WATCH_MODE_LABEL } from '@/modules/pipelineConfig/constants/pipelineConfig';
import { isPipelineWatchMode } from '@/modules/pipelineConfig/pipelineMode';
import { useNodePanel } from '../../context';
import { useNodeChatBindings } from '../../hooks/useNodeChatBindings';
import { useNodePromptPrefill } from '../../hooks/useNodePromptPrefill';
import PromptWarningBanner from './PromptWarningBanner';
import { InputWaitHint } from '@/components/flows/components/InputWaitHint';

/** The composer's copy while the node awaits its first run (the prompt preview/edit). */
const FIRST_RUN_PLACEHOLDER = 'Review the prompt, then send to run';
const WATCH_MODE_PLACEHOLDER = `Send to re-check CI; notes do not steer fixes in ${PIPELINE_WATCH_MODE_LABEL}`;

/**
 * A node's standard chat rail: the generic ChatPanel wired to the selected
 * node through the panel context. The plan node's rail lives in the plan
 * feature (`PlanNodeChat`); this is the default for the other agent-backed
 * nodes. `capabilities.promptNode` puts the rail into the Composer-as-Prompt
 * mode for a first run — the composer prefills the node's prompt body, the
 * first message IS the run's prompt; turns after a run are refines (the
 * capabilities gate everything — no node-key checks).
 */
export default function NodeChat() {
  const { flow, node, events, modelChoice, setModelChoice, action, actionPending } = useNodePanel();
  const { busy, nodeKeysByNodeId, nodeStatusByNodeId } = useNodeChatBindings();
  const watchMode = node.type === PIPELINE_NODE_TYPE && isPipelineWatchMode(node.config);
  const { firstRun, prefill, warnings, isLoading, error, retry } = useNodePromptPrefill({ enabled: !watchMode });

  // the first-run prompt read seeds the composer at mount (the composer keeps
  // its own draft state) — the rail renders the matched skeleton until it lands
  if (firstRun && isLoading) {
    return <ChatPanelSkeleton />;
  }

  return (
    <ChatPanel
      flowId={flow.id}
      nodeKey={node.nodeKey}
      nodeLabel={node.label ?? node.templateName ?? node.nodeKey}
      capabilities={node.capabilities}
      busy={busy}
      events={events}
      nodeKeysByNodeId={nodeKeysByNodeId}
      nodeStatusByNodeId={nodeStatusByNodeId}
      modelChoice={modelChoice}
      setModelChoice={setModelChoice}
      onStop={() => action(FLOW_ACTION.CANCEL, { nodeKey: node.nodeKey })}
      stopDisabled={actionPending}
      initialDraft={firstRun ? (prefill ?? undefined) : undefined}
      sendLabel={watchMode ? 'Check CI' : firstRun ? (node.capabilities?.startLabel ?? 'Send') : 'Send'}
      placeholder={watchMode ? WATCH_MODE_PLACEHOLDER : firstRun ? FIRST_RUN_PLACEHOLDER : undefined}
      // the §3.5 advisory rides the caption row ChatPanel renders directly
      // above the composer — visible, non-blocking, and gone when empty.
      // After the first run the same slot carries the input hold's hint
      // (§3.8) while the node waits on the agent's question.
      caption={firstRun ? <PromptWarningBanner warnings={warnings} /> : <InputWaitHint node={node} />}
      // key remount seeds the composer's draft once a failed prefill read
      // recovers (the retry refetch flips the rail's settle state)
      key={error ? 'prompt-error' : 'prompt-ready'}
      error={error ? <InlineError message={error} onRetry={retry} /> : undefined}
    />
  );
}
