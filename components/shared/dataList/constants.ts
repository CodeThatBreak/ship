/**
 * Field rendering types (the `type` discriminant of a `DataListField`, see
 * `types.ts`) — the single source of truth for the closed set. Consumers
 * write `DATA_LIST_FIELD_TYPE.CODE` etc. instead of repeating the literals.
 */
export const DATA_LIST_FIELD_TYPE = {
  TEXT: 'text',
  CODE: 'code',
  LINK: 'link',
  BADGE: 'badge',
  CUSTOM: 'custom',
} as const;

export type DataListFieldType = (typeof DATA_LIST_FIELD_TYPE)[keyof typeof DATA_LIST_FIELD_TYPE];

/** How many grid columns a field spans in vertical orientation (`'full'` = every column). */
export type DataListColumnSpan = 1 | 2 | 3 | 4 | 'full';

export type DataListColumns = 1 | 2 | 3 | 4;

/** Static grid-template classes per column count (Tailwind cannot see interpolated names). */
export const DATA_LIST_COLUMNS_CLASS: Record<DataListColumns, string> = {
  1: 'grid-cols-1',
  2: 'grid-cols-2',
  3: 'grid-cols-3',
  4: 'grid-cols-4',
};

/** Static span classes per span value; numeric spans are clamped to the column count at render. */
export const DATA_LIST_SPAN_CLASS: Record<DataListColumnSpan, string> = {
  1: '',
  2: 'col-span-2',
  3: 'col-span-3',
  4: 'col-span-4',
  full: 'col-span-full',
};

/** Placeholder for an empty value that is shown (`hideWhenEmpty: false`). */
export const DATA_LIST_EMPTY_VALUE = '—';

/** Default label column width in horizontal orientation. */
export const DATA_LIST_LABEL_WIDTH_CLASS = 'w-32';
