export const FORM_FIELD_TYPES = {
  STRING: "string",
  NUMBER: "number",
  BOOLEAN: "boolean",
  OBJECT: "object",
  ARRAY: "array",
} as const;

export const FORM_FIELD_TYPE_VALUES = [
  FORM_FIELD_TYPES.STRING,
  FORM_FIELD_TYPES.NUMBER,
  FORM_FIELD_TYPES.BOOLEAN,
  FORM_FIELD_TYPES.OBJECT,
  FORM_FIELD_TYPES.ARRAY,
] as const;

export type FormFieldType = (typeof FORM_FIELD_TYPE_VALUES)[number];
