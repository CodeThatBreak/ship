import { cn } from '@/lib/utils';
import type { OverlayFormNavItem } from './types/overlayForm';

/**
 * Section navigation for an `OverlayFormPage`: a vertical rail on `md+`, a
 * horizontal scroll row below it. The active entry follows scroll (owned by
 * the page); `dirty` entries carry the modified dot.
 */
export function OverlayFormNav({
  items,
  activeId,
  onSelect,
}: {
  items: readonly OverlayFormNavItem[];
  activeId: string | undefined;
  onSelect: (id: string) => void;
}) {
  return (
    <nav aria-label="Form sections" className="md:sticky md:top-6">
      <ul className="flex gap-1 overflow-x-auto md:flex-col md:overflow-visible">
        {items.map(item => {
          const active = item.id === activeId;
          return (
            <li key={item.id} className="shrink-0 md:shrink">
              <button
                type="button"
                aria-current={active ? 'true' : undefined}
                onClick={() => onSelect(item.id)}
                className={cn(
                  'flex w-full items-center gap-2 rounded-lg px-3 py-2 text-sm whitespace-nowrap transition-colors',
                  active
                    ? 'bg-muted font-medium text-foreground'
                    : 'text-muted-foreground hover:bg-muted/60 hover:text-foreground'
                )}
              >
                {item.label}
                {item.dirty ? (
                  <>
                    <span aria-hidden="true" className="ml-auto size-1.5 shrink-0 rounded-full bg-destructive" />
                    <span className="sr-only">(modified)</span>
                  </>
                ) : null}
              </button>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
