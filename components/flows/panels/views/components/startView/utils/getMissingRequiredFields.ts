import type { StartContractField } from '@/modules/startContract/types';

export const getMissingRequiredFieldsCount = (
  fields: StartContractField[],
  values: Record<string, unknown>
): number => {
  return fields.filter(
    field =>
      field.required && (values[field.key] === undefined || values[field.key] === null || values[field.key] === '')
  ).length;
};
