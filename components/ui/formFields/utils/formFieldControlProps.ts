import type { FormFieldBaseProps } from "@/types/formFields";

/** Shared accessibility wiring for a control rendered inside {@link FormField}. */
export function getFormFieldControlProps({
  id,
  label,
  name,
  required,
  disabled,
  description,
  error,
}: FormFieldBaseProps) {
  const describedBy = [
    description ? `${id}-description` : "",
    error ? `${id}-error` : "",
  ].filter(Boolean).join(" ") || undefined;

  return {
    id,
    name,
    disabled,
    "aria-label": typeof label === "string" ? label : undefined,
    "aria-labelledby": typeof label === "string" ? undefined : `${id}-label`,
    "aria-required": required || undefined,
    "aria-invalid": Boolean(error),
    "aria-describedby": describedBy,
  };
}
