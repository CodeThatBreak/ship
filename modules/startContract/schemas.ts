import { z } from 'zod';
import { FORM_FIELD_TYPES, FORM_FIELD_TYPE_VALUES } from '@/constants/formFieldTypes';
import { INPUT_FIELD_NAME_PATTERN } from '@/constants/inputFields';

export const StartContractFieldSchema = z.object({
  key: z
    .string()
    .min(1, 'a field needs a name')
    .regex(INPUT_FIELD_NAME_PATTERN, 'field names use letters, digits and underscores'),
  label: z.string().optional(),
  type: z.enum(FORM_FIELD_TYPE_VALUES).default(FORM_FIELD_TYPES.STRING),
  required: z.boolean().default(false),
  default: z.unknown().optional(),
});

/** The contract lives on the start node instance's config under `contract`. */
export const StartContractConfigSchema = z.object({
  contract: z.array(StartContractFieldSchema).default([]),
});
