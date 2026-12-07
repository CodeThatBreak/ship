'use client';

import { type ReactNode, type RefObject } from 'react';

import type { ModelChoice } from '@/types/modelSpec';
import type { NodeUiCapabilities } from '@/types/nodeCapabilities';
import type { FeedEvent } from '../timeline';
import type { ChatTab, ChatInputHandle } from '../types/chat';
import { errorMessageOf, errorCodeOf } from '@/hooks/fetchJson';
import { useSettingsQuery } from '@/components/settings/hooks/useSettingsQuery';
import { API_ERROR_CODE } from '@/constants/api';
import { useChatComposer, type SendMutationFn } from '../hooks/useChatComposer';
import { useChatFeed } from '../hooks/useChatFeed';
import ChatFeed from './ChatFeed';
import ChatComposerForm from '../components/chatComposerForm/ChatComposerForm';
import { ChatAction } from '../types/action';
import { useActiveChatThread } from './hooks/useActiveChatThread';
import { useChatPanelActions } from './hooks/useChatPanelActions';
import ChatPanelHeader from './components/ChatPanelHeader';
import ChatPanelThreads from './components/ChatPanelThreads';
import ChatSendStatus from './components/ChatSendStatus';
import ChatHarnessWarning from './components/ChatHarnessWarning';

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
}) {
  const { activeThread, feedThread } = useActiveChatThread(threads, activeThreadId);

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
  });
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
  });

  const { handleAction, onThreadChange, onSend } = useChatPanelActions({
    onAction,
    setModelChoice,
    resetSendError,
    sendMessageMutation,
  });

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
      <ChatPanelHeader
        threads={threads}
        activeThread={activeThread}
        capabilities={capabilities}
        nodeLabel={nodeLabel}
      />

      <ChatPanelThreads threads={threads} activeThread={activeThread} onThreadChange={onThreadChange}>
        {chatFeed}
      </ChatPanelThreads>

      {/* send feedback and the harness warning sit directly above the composer */}
      <ChatSendStatus skipped={sendSkipped} failureMessage={sendFailureMessage} />

      {!harnessAdded ? <ChatHarnessWarning /> : null}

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
      />
    </div>
  );
}
