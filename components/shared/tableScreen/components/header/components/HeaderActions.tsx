import { Button } from '@/components/ui/button';
import { TABLE_SCREEN_ACTION } from '../../../constants/action';
import type { TableScreenChromeAction } from '../../../types/action';
import { TABLE_SCREEN_HEADER_ACTION_VARIANT } from '../constants/header';
import type { TableScreenHeaderAction } from '../types/header';

/** The header's right-side action buttons (icon-only or icon + label). A click
 *  dispatches `HEADER_ACTION_CLICKED` with the action's id. */
export function HeaderActions({
  actions,
  onAction,
}: {
  actions: readonly TableScreenHeaderAction[];
  onAction: (action: TableScreenChromeAction) => void;
}) {
  return (
    <>
      {actions.map(action => {
        const iconOnly = action.variant === TABLE_SCREEN_HEADER_ACTION_VARIANT.ICON;
        return (
          <Button
            key={action.id}
            variant={iconOnly ? 'ghost' : 'outline'}
            size={iconOnly ? 'icon' : 'default'}
            aria-label={iconOnly ? action.label : undefined}
            title={action.label}
            onClick={() =>
              onAction({ type: TABLE_SCREEN_ACTION.HEADER_ACTION_CLICKED, payload: { actionId: action.id } })
            }
            disabled={action.disabled}
          >
            {action.icon}
            {!iconOnly && action.label}
          </Button>
        );
      })}
    </>
  );
}
