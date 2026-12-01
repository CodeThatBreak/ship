'use client';

import { useMemo, useCallback, type ReactNode, type RefObject } from 'react';
import { AlertTriangleIcon, CircleAlertIcon, ClockIcon, MessageCircleDashedIcon } from 'lucide-react';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';

import type { ModelChoice } from '@/types/modelSpec';
import type { NodeUiCapabilities } from '@/types/nodeCapabilities';
import { useFlowChatMessages } from '@/hooks/useFlowChat';
import { CHAT_TURN, type ChatTurnKind } from '@/constants/chat';
import type { FeedEvent } from '../timeline';
import type { ChatTab, ChatInputHandle } from '../types';
import { errorMessageOf, errorCodeOf } from '@/hooks/fetchJson';
import { useSettingsQuery } from '@/components/settings/hooks/useSettingsQuery';
import { API_ERROR_CODE, SKIPPED_DUPLICATE_TRIGGER_COPY } from '@/constants/api';
import { useChatComposer, type SendMutationFn } from '../hooks/useChatComposer';
import { useChatFeed } from '../hooks/useChatFeed';
import { usePendingAsk } from '../hooks/usePendingAsk';
import { ControlledTabs } from '@/components/shared/ControlledTabs';
import { TabsContent } from '@/components/ui/tabs';
import ChatFeed from './ChatFeed';
import ChatComposerForm from '../components/chatComposerForm/ChatComposerForm';
import { ChatAction } from '../types/action';
import { ACTION_TYPES } from '../constants/action';

/**
 * The flow's chat rail: heading, transcript feed and the composer.
 * Generic by contract (AGENTS §2.4): a feature drives the composer through
 * the `composer` config seam (docs/plan-conversation-refine.md §4d) —
 * without it the standard draft/send mechanics apply, unchanged. The
 * `tabs` seam (its sibling) splits the feed into the feature's conversation
 * threads — each tab carrying its own empty-state copy — rendered as the
 * generic shared ControlledTabs surface.
 */
export default function ChatPanel({
  flowId,
  nodeKey,
  nodeLabel,
  capabilities,
  busy,
  events,
  nodeKeysByNodeId,
  nodeStatusByNodeId,
  modelChoice,

  threads,
  activeThreadId,

  onAction,
  setModelChoice,

  chatInputRef,

  initialDraft,
  loading = false,
  caption,
  placeholder,
  sendLabel = 'Send',
  canReset = false,
  canSend,

  aside,
  error,

  /** node cancel handler — while `busy`, the composer's send button becomes
   *  a stop button wired here (agentic nodes own their running state) */
  onStop,
  stopDisabled,

  sendMutationFn,

  turn,
  onTurnChange,
}: {
  flowId: string;
  nodeKey: string;
  /** the node's display name (label / template name) — for the agent-facing copy */
  nodeLabel: string;
  /** the node contract's UI capabilities (chat/panel title, §3.2) */
  capabilities?: NodeUiCapabilities | null;
  busy: boolean;
  events: FeedEvent[];
  nodeKeysByNodeId?: Map<string, string>;
  /** node id → status; used as the authority on whether a run is really running,
   *  since a run's "finished" event can fall outside the fetched event window */
  nodeStatusByNodeId?: Map<string, string>;
  modelChoice: ModelChoice | null;

  threads?: ChatTab[];
  activeThreadId?: string;

  /**
   * The feature-owned action seam (e.g. the plan's thread switch): the
   * THREAD_CHANGED actions flow up; the rail owns the model pick below.
   */
  onAction?: (action: ChatAction) => void;
  /** the rail-owned model pick (SET_MODEL resolves here) */
  setModelChoice?: (choice: ModelChoice | null) => void;

  /** the composer input's imperative handle (the plan's thread draft swaps) */
  chatInputRef?: RefObject<ChatInputHandle | null>;

  initialDraft?: string;
  loading?: boolean;
  caption?: ReactNode;
  placeholder?: string;
  sendLabel?: string;
  canReset?: boolean;
  canSend?: boolean;

  aside?: ReactNode;
  error?: ReactNode;

  onStop?: () => void;
  stopDisabled?: boolean;

  sendMutationFn?: SendMutationFn;

  /** The refine/ask switch. Undefined hides it (the plan's rail: its turns
   *  are always refines, and its response contract is the conversation). */
  turn?: ChatTurnKind;
  onTurnChange?: (turn: ChatTurnKind) => void;
}) {
  const activeThread = useMemo(() => {
    if (!threads || threads.length === 0) return null;

    return threads.find(t => t.id === activeThreadId) ?? threads.find(t => t.main) ?? threads[0] ?? null;
  }, [threads, activeThreadId]);

  // the feed's thread filter (`messages.thread`): the marked-main tab is the
  // unthreaded main conversation — that's ChatTab's contract ("absent (null)
  // = single-transcript behavior", the run/event trail included); every other
  // tab's id IS the thread key that isolates its refinement conversation. A
  // stale active id falls back to the main tab, then the first supplied tab,
  // so the controlled strip always has a valid selection.
  const feedThread = activeThread ? (activeThread.main ? null : activeThread.id) : null;

  const {
    sendMessageMutation,
    isPending: isSendingMessage,
    error: sendMutationError,
    resetSendError,
  } = useChatComposer({
    flowId,
    nodeKey,
    modelChoice,
    thread: feedThread,
    sendMutationFn,
    turn,
  });
  // the pending-ask state tracks the answer to a read-only question. The
  // transcript read rides the same TanStack key as the feed hook's, so this is
  // a cache hit, not a second poll.
  const { markAsk, awaitingAsk } = usePendingAsk(useFlowChatMessages(flowId).data);

  const {
    rows,
    awaitingReply,
    messagesQuery: { isLoading: messagesLoading, error: messagesError, refetch: refetchMessage },
  } = useChatFeed({
    flowId,
    nodeKey,
    thread: feedThread,
    events,
    nodeKeysByNodeId,
    nodeStatusByNodeId,
    sending: isSendingMessage,
    busy,
    // an ask claims nothing, so the node stays idle and `busy` never flips —
    // the feed's typing row needs its own signal for the answer in flight
    awaitingAsk,
  });

  // the rail-owned action routing (AGENTS §2.4: no feature forks inside the
  // composer): SET_MODEL is the generic rail's model pick; feature-owned
  // actions (the plan's THREAD_CHANGED) flow to the panel's `onAction` seam
  const handleAction = useCallback(
    (action: ChatAction) => {
      if (action.type === ACTION_TYPES.SET_MODEL) {
        setModelChoice?.(action.payload.model);
        return;
      }
      if (action.type === ACTION_TYPES.DRAFT_CHANGED) {
        resetSendError();
      }
      onAction?.(action);
    },
    [onAction, setModelChoice, resetSendError]
  );

  const onThreadChange = useCallback(
    (threadId: string) => {
      handleAction({ type: ACTION_TYPES.THREAD_CHANGED, payload: { threadId } });
    },
    [handleAction]
  );

  // the composer's send target: the feature's `sendMutationFn` when given
  // (it receives the draft text with the current model pick and thread),
  // else the rail's standard chat send
  const onSend = useCallback(
    (draft: string) => {
      markAsk(turn ?? CHAT_TURN.REFINE);
      return sendMessageMutation(draft);
    },
    [markAsk, turn, sendMessageMutation]
  );

  // A connected agent harness is what runs a send; without one a model pick
  // and a run button are both meaningless (Settings → Integrations → Harness).
  // The cached settings query is the same source the harness tab reads. While
  // it is still unknown we stay permissive — a transient fetch failure must
  // not lock the composer; the backend remains the authority on a real run.
  const { settings } = useSettingsQuery();
  const harnessAdded = settings ? settings.status.cursorApiKeySet : true;
  // an explicit `canSend` from a feature still gates on top of harness presence
  const effectiveCanSend = (canSend ?? true) && harnessAdded;

  const sendFailureMessage = errorMessageOf(sendMutationError);
  // a skipped duplicate trigger (step 06) is not a failure — the node is
  // already running, so the send's skip surfaces muted, not destructive
  const sendSkipped = errorCodeOf(sendMutationError) === API_ERROR_CODE.SKIPPED_DUPLICATE_TRIGGER;

  const chatFeed = (
    <ChatFeed
      rows={rows}
      loading={messagesLoading}
      errorText={messagesError?.message}
      onRetry={refetchMessage}
      awaitingReply={awaitingReply}
      nodeLabel={nodeLabel}
      emptyTitle={activeThread?.emptyTitle}
      emptyDescription={activeThread?.emptyDescription}
    />
  );

  return (
    <div className="flex h-full min-h-0 flex-col">
      {/* panel heading — a configured panel title replaces the generic agent label */}
      <div className="flex shrink-0 items-center gap-2 pb-2.5 pl-1 pr-4.5">
        <MessageCircleDashedIcon className="size-4 shrink-0 text-muted-foreground" />
        <h2 className="m-0 text-[13.5px] font-semibold leading-none">Chat</h2>
        <span className="truncate text-[11px] text-muted-foreground">
          {threads && activeThread ? activeThread.label : (capabilities?.panelTitle ?? `${nodeLabel} agent`)}
        </span>
      </div>

      {threads && threads.length > 0 && activeThread ? (
        <ControlledTabs
          items={threads.map(thread => ({ value: thread.id, label: thread.label }))}
          value={activeThread.id}
          onValueChange={onThreadChange}
          ariaLabel="Conversation tabs"
          className="flex min-h-0 flex-1 flex-col gap-0"
          listClassName="mx-1 mr-4.5 mb-2"
        >
          {threads.map(thread => (
            <TabsContent key={thread.id} value={thread.id} className="flex min-h-0 flex-1 flex-col">
              {thread.id === activeThread.id ? chatFeed : null}
            </TabsContent>
          ))}
        </ControlledTabs>
      ) : (
        <div className="flex min-h-0 flex-1 flex-col">{chatFeed}</div>
      )}

      {/* send feedback and the harness warning sit directly above the composer */}
      {sendSkipped ? (
        <p className="flex shrink-0 items-center gap-1.5 px-4 pb-1 text-[11px] text-muted-foreground">
          <ClockIcon className="size-3 shrink-0" />
          {SKIPPED_DUPLICATE_TRIGGER_COPY}
        </p>
      ) : sendFailureMessage ? (
        <p role="alert" className="flex shrink-0 items-center gap-1.5 px-4 pb-1 text-[11px] text-destructive">
          <CircleAlertIcon className="size-3 shrink-0" />
          {sendFailureMessage}
        </p>
      ) : null}

      {!harnessAdded ? (
        <Alert className="py-2 mx-2 w-fit shrink-0 border-amber-200 bg-amber-50 text-amber-900 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-50">
          <AlertTriangleIcon />
          <AlertTitle className="text-xs">No agent harness connected</AlertTitle>
          <AlertDescription className="text-xs">
            Add one in Settings → Integrations → Harness to pick a model and run agents.
          </AlertDescription>
        </Alert>
      ) : null}

      <ChatComposerForm
        aside={aside}
        error={error}
        caption={caption}
        loading={loading}
        canSend={effectiveCanSend}
        canSelectModel={harnessAdded}
        canReset={canReset}
        sending={isSendingMessage}
        onStop={busy ? onStop : undefined}
        stopDisabled={stopDisabled}
        draft={initialDraft}
        sendLabel={sendLabel}
        modelChoice={modelChoice}
        placeholder={placeholder}
        onSend={onSend}
        onAction={handleAction}
        chatInputRef={chatInputRef}
        turn={turn}
        onTurnChange={onTurnChange}
      />
    </div>
  );
}
