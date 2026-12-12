'use client';
/**
 * A select config knob on the shared SelectField. Variants:
 *  - rich (options carry descriptions): gray description items, no
 *    "(default)" option — the effective value always resolves to one of the
 *    options (the catalog default shows as its own choice)
 *  - icon: the effective value is always one of the options (no empty item)
 *  - plain: a sentinel item resets to the default ("Use default").
 */
import type { ReactNode } from 'react';
import { SelectField } from '@/components/ui/formFields/SelectField';
import { iconForIconName } from '../../../../../icons';
import { SelectOption } from '@/components/shared/SelectOption';

/** the plain variant's sentinel value — reset to the catalog/class default */
const DEFAULT_RESET_VALUE = '__default__';

const TRIGGER_CLASS = 'w-full rounded-lg border-border bg-card';

export function ConfigSelect({
  options,
  optionIcons,
  effective,
  defaultValue,
  defaultLabel,
  id,
  label,
  description,
  labelSuffix,
  onChange,
}: {
  options: { value: string; label: string; description?: string }[];
  optionIcons?: Record<string, string>;
  effective: unknown;
  defaultValue?: unknown;
  defaultLabel: string;
  /** the trigger's DOM id — pairs with the field label's htmlFor */
  id: string;
  /** heading props forwarded to the shared field's label row */
  label: string;
  description?: string;
  labelSuffix?: ReactNode;
  onChange: (v: unknown) => void;
}) {
  const current = effective != null && options.some(o => o.value === String(effective)) ? String(effective) : '';
  const selected = options.find(o => o.value === current);
  const fieldProps = { id, label, description, labelSuffix };
  if (options.some(o => o.description)) {
    const value =
      selected?.value ?? options.find(o => o.value === String(defaultValue))?.value ?? options[0]?.value ?? '';
    return (
      <SelectField
        {...fieldProps}
        value={value}
        options={options.map(o => ({ value: o.value, label: o.label, hint: o.description }))}
        renderOption={option => {
          const source = options.find(o => o.value === option.value);
          return <SelectOption label={option.label} description={source?.description ?? ''} />;
        }}
        triggerClassName={TRIGGER_CLASS}
        onValueChange={onChange}
      />
    );
  }
  if (optionIcons) {
    // icon variant (agent mode) — the effective value is always one of the options
    const icons = optionIcons;
    const value = current || options[0]?.value || '';
    return (
      <SelectField
        {...fieldProps}
        value={value}
        options={options.map(o => ({ value: o.value, label: o.label }))}
        renderOption={option => {
          const Icon = icons[option.value] ? iconForIconName(icons[option.value]) : null;
          return (
            <>
              {Icon && <Icon size={13} className="text-muted-foreground shrink-0" />}
              {option.label}
            </>
          );
        }}
        triggerClassName={TRIGGER_CLASS}
        onValueChange={onChange}
      />
    );
  }
  return (
    <SelectField
      {...fieldProps}
      value={current || DEFAULT_RESET_VALUE}
      options={[
        { value: DEFAULT_RESET_VALUE, label: defaultLabel },
        ...options.map(o => ({ value: o.value, label: o.label })),
      ]}
      triggerClassName={TRIGGER_CLASS}
      onValueChange={v => onChange(v === DEFAULT_RESET_VALUE ? undefined : v)}
    />
  );
}
