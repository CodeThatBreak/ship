import {
  DropdownMenuContent,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
} from '@/components/ui/dropdown-menu';
import { FilterOptionItem } from './FilterOptionItem';
import type { TableFilterGroup } from './types/filter';

const MENU_CLASS = 'min-w-[160px]';

const FilterGroupMenu = ({ group }: { group: TableFilterGroup }) => (
  <DropdownMenuSub>
    <DropdownMenuSubTrigger>{group.label}</DropdownMenuSubTrigger>
    <DropdownMenuSubContent className={MENU_CLASS}>
      {group.options.map(option => (
        <FilterOptionItem key={option.id} option={option} />
      ))}
    </DropdownMenuSubContent>
  </DropdownMenuSub>
);

/** The nested filter dropdown: one submenu per filter group. */
export function FilterMenu({ groups }: { groups: readonly TableFilterGroup[] }) {
  return (
    <DropdownMenuContent align="end" className={MENU_CLASS}>
      {/* plain header (Base UI's GroupLabel requires a Menu.Group parent) */}
      <div className="px-2 py-1 text-xs text-muted-foreground">Filter by</div>
      {groups.map((group, index) => (
        <div key={group.id}>
          {index > 0 && <DropdownMenuSeparator />}
          <FilterGroupMenu group={group} />
        </div>
      ))}
    </DropdownMenuContent>
  );
}
