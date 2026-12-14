import { DATA_LIST_FIELD_TYPE } from './constants';
import type { DataListField } from './types';

/** A field is empty when its value carries nothing to show (custom `render` never is). */
export function isDataListFieldEmpty(field: DataListField): boolean {
  if (field.type === DATA_LIST_FIELD_TYPE.CUSTOM) {
    if (field.render != null) return false;
    return field.value == null && field.children == null;
  }
  return field.value == null || field.value === '';
}
