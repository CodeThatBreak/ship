'use client';

import {
  useRef,
  useState,
  useCallback,
  useImperativeHandle,
  type RefObject,
  type ChangeEvent,
  type KeyboardEvent,
  type FormEvent,
} from 'react';
import type { ModelChoice } from '@/types/modelSpec';
import type { ChatInputHandle } from '../../../types/chat';
import type { ChatAction } from '../../../types/action';
import { ACTION_TYPES } from '../../../constants/action';

interface UseComposerDraftArgs {
  initialDraft: string;
  sending?: boolean;
  canSend?: boolean;
  onStop?: () => void;
  chatInputRef?: RefObject<ChatInputHandle | null>;
  onSend?: (draft: string) => void | Promise<unknown>;
  onAction: (action: ChatAction) => void;
}

/**
 * The composer's draft/send state machine: the managed draft, the accepted-send
 * pending flag, the send gate, the imperative input handle and the textarea
 * event handlers. Kept out of the form so it stays purely presentational.
 */
export function useComposerDraft({
  initialDraft,
  sending,
  canSend,
  onStop,
  chatInputRef,
  onSend,
  onAction,
}: UseComposerDraftArgs) {
  const formRef = useRef<HTMLFormElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  const [draftState, setDraftState] = useState(initialDraft);
  const [pending, setPending] = useState(false);

  // the send gate: an explicit override stays authoritative; the default gate
  // is a non-empty draft (and no pending send — ours or the outer mutation's).
  // In stop mode the composer has no send affordance, so submitting (Enter
  // included) is blocked entirely.
  const isSending = pending || sending === true;
  const stopping = onStop != null;
  const disableSendButton = !stopping && (canSend ?? true) && draftState.trim().length > 0 && !isSending;

  const onModelChange = useCallback(
    (choice: ModelChoice | null) => {
      onAction({ type: ACTION_TYPES.SET_MODEL, payload: { model: choice } });
    },
    [onAction]
  );

  const onDraftChange = useCallback(
    (next: string) => {
      setDraftState(next);
      onAction({ type: ACTION_TYPES.DRAFT_CHANGED, payload: { draft: next } });
    },
    [onAction]
  );

  const onReset = useCallback(() => {
    onAction({ type: ACTION_TYPES.RESET });
  }, [onAction]);

  useImperativeHandle(
    chatInputRef,
    () => ({
      focus: () => {
        textareaRef.current?.focus();
      },

      setSelectionRange: (start: number, end: number) => {
        textareaRef.current?.setSelectionRange(start, end);
      },

      setDraft: (draft: string) => setDraftState(draft),
    }),
    []
  );

  const onInputKeyDown = useCallback((event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      formRef.current?.requestSubmit();
    }
  }, []);

  const onDraftEdit = useCallback(
    (event: ChangeEvent<HTMLTextAreaElement>) => onDraftChange(event.target.value),
    [onDraftChange]
  );

  const onFormSubmit = useCallback(
    (event: FormEvent<HTMLFormElement>) => {
      event.preventDefault();
      if (!onSend || !disableSendButton) return;

      const send = onSend(draftState);

      setPending(true);

      Promise.resolve(send)
        .then(() => {
          // the accepted send clears the draft; the dispatched change keeps
          // the owner's per-thread draft map truthful (the sent draft is gone)
          setDraftState('');
          onAction({ type: ACTION_TYPES.DRAFT_CHANGED, payload: { draft: '' } });
        })
        .catch(() => {})
        .finally(() => setPending(false));
    },
    [onSend, draftState, disableSendButton, onAction]
  );

  return {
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
  };
}
