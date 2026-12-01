'use client';

import { CHAT_TURN, CHAT_TURN_HINT, CHAT_TURN_LABEL, CHAT_TURNS, type ChatTurnKind } from '@/constants/chat';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

/**
 * The composer's turn switch: refine (re-run and publish) vs ask (answer
 * read-only). Generic by contract (AGENTS §2.4) — plain props, no domain
 * types, so any chat rail can render it.
 *
 * A two-button group rather than a toggle or a select: the choice is stated
 * up front, the two options are always both visible, and neither is hidden
 * behind a menu — which matters because picking the wrong turn is exactly
 * what makes a question fail a json node's output contract.
 *
 * Accessibility: `role="group"` with a label, `aria-pressed` per option, and
 * native buttons so keyboard activation is free.
 */
export default function ChatTurnSwitch({
  turn,
  onTurnChange,
  disabled = false,
  className,
}: {
  turn: ChatTurnKind;
  onTurnChange: (turn: ChatTurnKind) => void;
  disabled?: boolean;
  className?: string;
}) {
  return (
    <div
      role="group"
      aria-label="Chat turn type"
      className={cn('flex items-center gap-0.5 rounded-lg bg-muted p-0.5', className)}
    >
      {CHAT_TURNS.map(kind => {
        const active = kind === turn;
        return (
          <Button
            key={kind}
            type="button"
            size="sm"
            variant="ghost"
            aria-pressed={active}
            title={CHAT_TURN_HINT[kind]}
            disabled={disabled}
            onClick={() => onTurnChange(kind)}
            className={cn(
              'h-6 rounded-md px-2 text-[11px] font-medium',
              active
                ? 'bg-background text-foreground shadow-sm hover:bg-background'
                : 'text-muted-foreground hover:bg-transparent hover:text-foreground'
            )}
          >
            {CHAT_TURN_LABEL[kind]}
          </Button>
        );
      })}
    </div>
  );
}

export { CHAT_TURN };
