import * as React from 'react';
import { cn } from 'cn';

import { ScrollArea } from '@/components/ui/scroll-area';

/**
 * The shell (border, background, focus ring) lives on the ScrollArea root so
 * it stays stationary while the auto-growing textarea scrolls inside the
 * capped viewport — the chat composer's pattern, custom scrollbar included.
 * A consumer `max-h-*` class caps the shell + viewport instead of the 320px
 * default; every other className token styles the shell and inherits into
 * the textarea.
 */
function Textarea({ className, ...props }: React.ComponentProps<'textarea'>) {
  const maxHeightClass =
    className
      ?.split(/\s+/)
      .filter(token => token.split(':').pop()?.startsWith('max-h-'))
      .join(' ') || undefined;

  return (
    <ScrollArea
      data-slot="textarea"
      className={cn(
        'relative w-full min-h-16 max-h-[320px] overflow-hidden rounded-lg border border-transparent bg-input/50 px-2.5 py-2 text-base transition-[color,box-shadow] duration-200 outline-none focus-within:border-ring focus-within:ring-3 focus-within:ring-ring/30 has-[[aria-invalid=true]]:border-destructive has-[[aria-invalid=true]]:ring-3 has-[[aria-invalid=true]]:ring-destructive/20 dark:has-[[aria-invalid=true]]:border-destructive/50 dark:has-[[aria-invalid=true]]:ring-destructive/40 md:text-sm',
        className
      )}
      viewportClassName={cn('max-h-[320px]', maxHeightClass)}
    >
      <textarea
        className="block field-sizing-content w-full resize-none border-0 bg-transparent outline-none placeholder:text-muted-foreground disabled:cursor-not-allowed disabled:opacity-50"
        {...props}
      />
    </ScrollArea>
  );
}

export { Textarea };
