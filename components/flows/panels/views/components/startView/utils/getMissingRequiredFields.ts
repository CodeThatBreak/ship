import type { StartContractField } from '@/modules/startContract/types';
import { hasStartValue } from '@/modules/startContract/utils';

export const getMissingRequiredFieldsCount = (
  fields: StartContractField[],
  values: Record<string, unknown>
): number => {
  return fields.filter(
    field =>
      field.required &&
      !hasStartValue(values[field.key]) &&
      !hasStartValue(field.default)
  ).length;
};
