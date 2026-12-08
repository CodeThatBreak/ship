import { DropdownMenuCheckboxItem } from '@/components/ui/dropdown-menu';
import type { TableFilterOption } from './types/filter';

/** One filter option as a checkbox item, shared by the filter menu and each
 *  applied chip's edit menu. */
export function FilterOptionItem({ option }: { option: TableFilterOption }) {
  return (
    <DropdownMenuCheckboxItem checked={option.checked} onCheckedChange={() => option.onToggle()}>
      {option.label}
    </DropdownMenuCheckboxItem>
  );
}
