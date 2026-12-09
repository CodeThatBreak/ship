import { Button } from '@/components/ui/button';
import { TABLE_SCREEN_ACTION } from '../../../constants/action';
import type { TableScreenChromeAction } from '../../../types/action';
import { TABLE_SCREEN_HEADER_ACTION_VARIANT } from '../../header/constants/header';
import type { TableToolbarAction } from '../types/toolbar';

/**
 * One caller-supplied toolbar action. Icon-only by default; the `button`
 * variant renders the label next to the icon, matching the header actions.
 * A click dispatches `TOOLBAR_ACTION_CLICKED` with the action's id.
 */
export function ToolbarActionButton({
  action,
  onAction,
}: {
  action: TableToolbarAction;
  onAction: (action: TableScreenChromeAction) => void;
}) {
  const iconOnly = action.variant !== TABLE_SCREEN_HEADER_ACTION_VARIANT.BUTTON;

  return (
    <Button
      variant="outline"
      size={iconOnly ? 'icon-sm' : 'sm'}
      aria-label={iconOnly ? action.label : undefined}
      title={action.label}
      onClick={() =>
        onAction({ type: TABLE_SCREEN_ACTION.TOOLBAR_ACTION_CLICKED, payload: { actionId: action.id } })
      }
      disabled={action.disabled}
    >
      {action.icon}
      {!iconOnly && action.label}
    </Button>
  );
}
