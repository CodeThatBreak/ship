import { Button } from '@/components/ui/button';
import type { TableToolbarAction } from '../types/toolbar';

/** One caller-supplied icon action in the toolbar. */
export function ToolbarActionButton({ action }: { action: TableToolbarAction }) {
  return (
    <Button
      variant="ghost"
      size="icon-sm"
      aria-label={action.label}
      title={action.label}
      onClick={action.onClick}
      disabled={action.disabled}
    >
      {action.icon}
    </Button>
  );
}
