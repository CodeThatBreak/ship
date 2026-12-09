import { DropdownMenuCheckboxItem } from '@/components/ui/dropdown-menu';
import { TABLE_SCREEN_ACTION } from '../../../../constants/action';
import type { TableScreenChromeAction } from '../../../../types/action';
import type { TableFilterOption } from './types/filter';

/** One filter option as a checkbox item, shared by the filter menu and each
 *  applied chip's edit menu. Toggling dispatches `FILTER_TOGGLED` for its
 *  group + option ids. */
export function FilterOptionItem({
  groupId,
  option,
  onAction,
}: {
  groupId: string;
  option: TableFilterOption;
  onAction: (action: TableScreenChromeAction) => void;
}) {
  return (
    <DropdownMenuCheckboxItem
      checked={option.checked}
      onCheckedChange={() =>
        onAction({ type: TABLE_SCREEN_ACTION.FILTER_TOGGLED, payload: { groupId, optionId: option.id } })
      }
    >
      {option.label}
    </DropdownMenuCheckboxItem>
  );
}
