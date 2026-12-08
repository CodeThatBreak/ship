import { Button } from '@/components/ui/button';
import { TABLE_SCREEN_HEADER_ACTION_VARIANT } from '../constants/header';
import type { TableScreenHeaderAction } from '../types/header';

/** The header's right-side action buttons (icon-only or icon + label). */
export function HeaderActions({ actions }: { actions: readonly TableScreenHeaderAction[] }) {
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
            onClick={action.onClick}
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
