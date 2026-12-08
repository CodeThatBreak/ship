import { Button } from '@/components/ui/button';
import { TABLE_SCREEN_HEADER_ACTION_VARIANT } from '../../header/constants/header';
import type { TableToolbarAction } from '../types/toolbar';

/**
 * One caller-supplied toolbar action. Icon-only by default; the `button`
 * variant renders the label next to the icon, matching the header actions.
 */
export function ToolbarActionButton({ action }: { action: TableToolbarAction }) {
  const iconOnly = action.variant !== TABLE_SCREEN_HEADER_ACTION_VARIANT.BUTTON;

  return (
    <Button
      variant="outline"
      size={iconOnly ? 'icon-sm' : 'sm'}
      aria-label={iconOnly ? action.label : undefined}
      title={action.label}
      onClick={action.onClick}
      disabled={action.disabled}
    >
      {action.icon}
      {!iconOnly && action.label}
    </Button>
  );
}
