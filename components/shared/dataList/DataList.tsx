import { cn } from '@/lib/utils';
import { DATA_LIST_COLUMNS_CLASS, DATA_LIST_LABEL_WIDTH_CLASS, DATA_LIST_SPAN_CLASS } from './constants';
import { DataListValue } from './DataListValue';
import type { DataListColumnSpan, DataListColumns, DataListField, DataListOrientation } from './types';
import { isDataListFieldEmpty } from './utils';

/**
 * Generic label/value list (§2.4), modelled on Radix Data List: a semantic
 * `dl` of label/value pairs driven by a `fields` array instead of hand-rolled
 * markup per panel. Each field declares its own rendering `type`
 * (`DATA_LIST_FIELD_TYPE`), column `span`, truncation and copy affordance
 * — see `types.ts`. Empty fields are hidden unless they opt out with
 * `hideWhenEmpty: false`.
 *
 * - `vertical` (default): labels stack above values in a `columns`-wide grid.
 * - `horizontal`: one row per field, label in a fixed-width column.
 */
export function DataList({
  fields,
  orientation = 'vertical',
  columns = 1,
  labelWidthClassName = DATA_LIST_LABEL_WIDTH_CLASS,
  className,
}: {
  fields: DataListField[];
  orientation?: DataListOrientation;
  /** grid width in vertical orientation (ignored horizontally) */
  columns?: DataListColumns;
  /** label column width in horizontal orientation (Tailwind class, e.g. `w-40`) */
  labelWidthClassName?: string;
  className?: string;
}) {
  const visible = fields.filter(field => field.hideWhenEmpty === false || !isDataListFieldEmpty(field));
  if (visible.length === 0) return null;

  const horizontal = orientation === 'horizontal';

  return (
    <dl
      className={cn(
        'm-0',
        horizontal ? 'flex flex-col gap-y-2' : cn('grid gap-x-3 gap-y-2', DATA_LIST_COLUMNS_CLASS[columns]),
        className
      )}
    >
      {visible.map((field, index) => {
        const span = field.span ?? 1;
        const clampedSpan = span === 'full' ? 'full' : (Math.min(span, columns) as DataListColumnSpan);
        const spanClass = horizontal || clampedSpan === 1 ? '' : DATA_LIST_SPAN_CLASS[clampedSpan];
        return (
          <div
            key={field.id ?? (typeof field.label === 'string' ? field.label : index)}
            className={cn('min-w-0', horizontal && 'flex items-baseline gap-3', spanClass, field.className)}
          >
            <dt
              className={cn(
                'text-[11px] text-muted-foreground',
                horizontal && cn('shrink-0', labelWidthClassName),
                field.labelClassName
              )}
            >
              {field.label}
            </dt>
            <dd className={cn('m-0 min-w-0 text-[12.5px]', horizontal && 'flex-1', field.valueClassName)}>
              <DataListValue field={field} />
            </dd>
          </div>
        );
      })}
    </dl>
  );
}
