"use client";

import { ArrayField } from "./ArrayField";
import { BooleanField } from "./BooleanField";
import { FORM_FIELD_TYPES } from "./constants/fieldTypes";
import { NumberField } from "./NumberField";
import { ObjectField } from "./ObjectField";
import { TextField } from "./TextField";
import type { FormFieldBaseProps } from "@/types/formFields";

export type FormFieldRendererProps = FormFieldBaseProps & {
  value: unknown;
  onChange: (value: unknown) => void;
};

function textValue(value: unknown): string {
  if (value == null) return "";
  return typeof value === "string" ? value : JSON.stringify(value, null, 2);
}

export function FormFieldRenderer({
  fieldType,
  value,
  onChange,
  ...fieldProps
}: FormFieldRendererProps & { fieldType: string }) {
  switch (fieldType) {
    case FORM_FIELD_TYPES.STRING:
      return <TextField {...fieldProps} value={textValue(value)} onChange={onChange} />;
    case FORM_FIELD_TYPES.NUMBER:
      return <NumberField {...fieldProps} value={textValue(value)} onChange={onChange} />;
    case FORM_FIELD_TYPES.BOOLEAN:
      return <BooleanField {...fieldProps} value={value === true} onChange={onChange} />;
    case FORM_FIELD_TYPES.OBJECT:
      return <ObjectField {...fieldProps} value={textValue(value)} onChange={onChange} />;
    case FORM_FIELD_TYPES.ARRAY:
      return <ArrayField {...fieldProps} value={textValue(value)} onChange={onChange} />;
    default:
      return null;
  }
}
