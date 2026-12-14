import type { ReactNode } from 'react';
import type { VariantProps } from 'class-variance-authority';
import { DATA_LIST_FIELD_TYPE } from './constants';
import type { DataListColumnSpan, DataListColumns, DataListFieldType } from './constants';
import type { badgeVariants } from '@/components/ui/badge';

export type { DataListColumnSpan, DataListColumns, DataListFieldType };

export type DataListOrientation = 'vertical' | 'horizontal';

type DataListFieldBase = {
  /** the field's label (the `dt`) */
  label: ReactNode;
  /** stable React key; derived from a string label when omitted */
  id?: string;
  /** columns occupied in vertical orientation; clamped to the grid's column count */
  span?: DataListColumnSpan;
  /** null/undefined/empty-string values render nothing (default) */
  hideWhenEmpty?: boolean;
  /** shown instead of the value when empty and `hideWhenEmpty` is false (default `—`) */
  emptyValue?: ReactNode;
  /** single-line ellipsis with a `title` tooltip (default); false wraps instead */
  truncate?: boolean;
  /** appends a copy-to-clipboard button (text/code/link fields with a string value only) */
  copyable?: boolean;
  copyLabel?: string;
  className?: string;
  labelClassName?: string;
  valueClassName?: string;
};

export type DataListTextField = DataListFieldBase & {
  type?: typeof DATA_LIST_FIELD_TYPE.TEXT;
  value: string | number | null | undefined;
};

export type DataListCodeField = DataListFieldBase & {
  type: typeof DATA_LIST_FIELD_TYPE.CODE;
  value: string | number | null | undefined;
};

export type DataListLinkField = DataListFieldBase & {
  type: typeof DATA_LIST_FIELD_TYPE.LINK;
  value: string | number | null | undefined;
  /** defaults to the value */
  href?: string;
  /** `_blank` + `noopener noreferrer` */
  external?: boolean;
  /** link text; defaults to the value */
  linkLabel?: ReactNode;
};

export type DataListBadgeField = DataListFieldBase & {
  type: typeof DATA_LIST_FIELD_TYPE.BADGE;
  value: ReactNode;
  badgeVariant?: VariantProps<typeof badgeVariants>['variant'];
  badgeClassName?: string;
};

/** Escape hatch for values no built-in type fits (a chip, a meter, actions). */
export type DataListCustomField = DataListFieldBase & {
  type: typeof DATA_LIST_FIELD_TYPE.CUSTOM;
  value?: ReactNode;
  children?: ReactNode;
  render?: () => ReactNode;
};

/** One label/value pair rendered by `DataList`, discriminated by `type`. */
export type DataListField =
  DataListTextField | DataListCodeField | DataListLinkField | DataListBadgeField | DataListCustomField;
