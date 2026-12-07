'use client';

import { type RefObject, type ReactNode } from 'react';
import ModelSelector from '../../modelSelector/ModelSelector';
import { ScrollArea } from '@/components/ui/scroll-area';
import { SendButton } from './components/SendButton';
import { StopButton } from './components/StopButton';
import { ResetButton } from './components/ResetButton';
import { ChatSkeleton } from './components/ChatSkeleton';
import { InputGroup, InputGroupAddon, InputGroupTextarea } from '@/components/ui/input-group';
import { useComposerDraft } from './hooks/useComposerDraft';

import type { ModelChoice } from '@/types/modelSpec';
import type { ChatInputHandle } from '../../types/chat';
import type { ChatAction } from '../../types/action';

/**
 * The chat composer — the config-driven input form (docs/plan-conversation-
 * refine.md §4d): message textarea, model selector, and the optional slots
 * a `ComposerConfig` feature fills (caption/reset/aside, label, growing,
 * loading + error states). Purely presentational — the draft, sends and
 * their errors live in the config builder (the standard mechanics come from
 * the chat panel's `useChatComposer`, plan states from `usePlanComposer`).
 *
 * The controlled draft (`config.draft`) vs composer-managed draft
 * (`config.draft === null`) both end here: a managed draft clears itself
 * once the send promise resolves, so the owner never needs a change-noop.
 */
export default function ChatComposerForm({
  modelChoice,
  draft: initialDraft = '',
  loading,
  caption,
  placeholder,
  sendLabel,
  canReset,
  canSend,
  canSelectModel = true,
  sending,
  onStop,
  stopDisabled,
  chatInputRef,
  aside,
  error,
  onSend,
  onAction,
}: {
  modelChoice: ModelChoice | null;
  draft?: string;
  loading: boolean;
  caption?: ReactNode;
  placeholder?: string;
  sendLabel: string;

  canReset: boolean;
  /** explicit send-gating override (e.g. the invalidated scoped chip) */
  canSend?: boolean;
  /** model-picker gating (false when no agent harness is connected) */
  canSelectModel?: boolean;

  /** outer send-in-progress state (the mutation's isPending); combined with
   *  the form's own pending — true while a send is accepted but unfinished */
  sending?: boolean;

  /** when given, the send button becomes a stop button (the agent is running) */
  onStop?: () => void;
  /** disables the stop button while its cancel action is in flight */
  stopDisabled?: boolean;

  chatInputRef?: RefObject<ChatInputHandle | null>;

  aside: ReactNode;
  error?: ReactNode;

  /** The send target — a returned promise is the "accepted" signal: the
   *  managed draft clears on its resolution (and keeps the draft while
   *  pending/rejected). */
  onSend?: (draft: string) => void | Promise<unknown>;

  onAction: (action: ChatAction) => void;
}) {
  const {
    formRef,
    textareaRef,
    draftState,
    isSending,
    disableSendButton,
    onModelChange,
    onReset,
    onInputKeyDown,
    onDraftEdit,
    onFormSubmit,
  } = useComposerDraft({ initialDraft, sending, canSend, onStop, chatInputRef, onSend, onAction });

  const textarea = (
    <InputGroupTextarea
      ref={textareaRef}
      value={draftState}
      onChange={onDraftEdit}
      placeholder={placeholder}
      aria-label="Message"
      disabled={isSending}
      className="min-h-16 py-2"
      onKeyDown={onInputKeyDown}
    />
  );

  if (loading) {
    return <ChatSkeleton />;
  }

  return (
    <form ref={formRef} className="shrink-0 pl-3 pr-6.5 pb-4 pt-2" onSubmit={onFormSubmit}>
      {(caption != null || canReset) && (
        <div className="flex items-center gap-2 px-1 pb-1.5 text-[11px] text-muted-foreground">
          {caption}
          <span className="flex-1" />
          {canReset ? <ResetButton onReset={onReset} /> : null}
        </div>
      )}

      {error ? (
        <div className="flex items-center gap-2 rounded-lg border border-border bg-background px-3 py-3 text-[11.5px]">
          {error}
        </div>
      ) : (
        <InputGroup>
          <ScrollArea className="max-h-[30vh] flex-1 w-full" viewportClassName="max-h-[30vh]">
            {textarea}
          </ScrollArea>
          <InputGroupAddon align="block-end">
            <ModelSelector value={modelChoice} onChange={onModelChange} disabled={!canSelectModel} />
            {aside}
            {onStop ? (
              <StopButton onStop={onStop} disabled={stopDisabled} />
            ) : (
              <SendButton sendLabel={sendLabel} canSend={disableSendButton} sending={isSending} />
            )}
          </InputGroupAddon>
        </InputGroup>
      )}
    </form>
  );
}
