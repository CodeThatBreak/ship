import type { ReactNode } from 'react';

export type FormFieldBaseProps = {
  id: string;
  label: ReactNode;
  name?: string;
  required?: boolean;
  disabled?: boolean;
  description?: ReactNode;
  error?: string;
  labelSuffix?: ReactNode;
  className?: string;
};

export type TextFieldProps = FormFieldBaseProps & {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  inputClassName?: string;
  autoComplete?: string;
};

export type PasswordFieldProps = FormFieldBaseProps & {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  inputClassName?: string;
  autoComplete?: string;
};

export type TextAreaFieldProps = FormFieldBaseProps & {
  value: string;
  onChange: (value: string) => void;
  onBlur?: (value: string) => void;
  placeholder?: string;
  rows?: number;
  inputClassName?: string;
};

export type SelectFieldOption = {
  value: string;
  label: ReactNode;
  disabled?: boolean;
  hint?: ReactNode;
};

export type SelectFieldProps = FormFieldBaseProps & {
  value: string | null;
  options: ReadonlyArray<SelectFieldOption>;
  onValueChange: (value: string) => void;
  placeholder?: string;
  triggerClassName?: string;
  contentClassName?: string;
  /** Renders each popup item; `label` stays the trigger's resolved text. */
  renderOption?: (option: SelectFieldOption) => ReactNode;
};

export type NumberFieldProps = FormFieldBaseProps & {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  min?: number;
  max?: number;
  step?: number;
  inputClassName?: string;
};

export type BooleanFieldProps = FormFieldBaseProps & {
  value: boolean;
  onChange: (value: boolean) => void;
};

export type SwitchFieldProps = BooleanFieldProps & {
  size?: 'sm' | 'default';
};

export type JsonFieldProps = FormFieldBaseProps & {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  rows?: number;
  inputClassName?: string;
};
