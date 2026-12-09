import { Search } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { TABLE_SCREEN_ACTION } from '../../../constants/action';
import type { TableScreenChromeAction } from '../../../types/action';

/** Controlled search input with the magnifier affix. Typing dispatches
 *  `SEARCH_CHANGED` through `onAction`. */
export function SearchField({
  value,
  placeholder = 'Search…',
  onAction,
}: {
  value?: string;
  placeholder?: string;
  onAction: (action: TableScreenChromeAction) => void;
}) {
  return (
    <div className="relative min-w-0 flex-1 sm:w-56 sm:flex-none">
      <Search
        size={13}
        className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-muted-foreground"
      />
      <Input
        type="search"
        value={value ?? ''}
        onChange={event =>
          onAction({ type: TABLE_SCREEN_ACTION.SEARCH_CHANGED, payload: { value: event.target.value } })
        }
        placeholder={placeholder}
        aria-label={placeholder}
        className="h-8 pl-8"
      />
    </div>
  );
}
