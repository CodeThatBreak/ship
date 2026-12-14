// @vitest-environment jsdom

import '@/tests/setupDom';
import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { ArrayField } from '@/components/ui/formFields/ArrayField';
import { BooleanField } from '@/components/ui/formFields/BooleanField';
import { FORM_FIELD_TYPES } from '@/components/ui/formFields/constants/fieldTypes';
import { FormFieldRenderer } from '@/components/ui/formFields/FormFieldRenderer';
import { NumberField } from '@/components/ui/formFields/NumberField';
import { ObjectField } from '@/components/ui/formFields/ObjectField';
import { PasswordField } from '@/components/ui/formFields/PasswordField';
import { SelectField } from '@/components/ui/formFields/SelectField';
import { SwitchField } from '@/components/ui/formFields/SwitchField';
import { TextAreaField } from '@/components/ui/formFields/TextAreaField';
import { TextField } from '@/components/ui/formFields/TextField';

const baseProps = {
  id: 'title',
  label: 'Title',
  value: '',
  onChange: () => undefined,
};

const selectOptions = [
  { value: 'open', label: 'Open' },
  { value: 'closed', label: 'Closed' },
  { value: 'blocked', label: 'Blocked', disabled: true },
] as const;

const hintedSelectOptions = [{ value: 'open', label: 'Open', hint: 'Available' }] as const;

describe('form fields', () => {
  it('renders registered field types through the shared renderer', () => {
    render(<FormFieldRenderer {...baseProps} fieldType={FORM_FIELD_TYPES.BOOLEAN} value={true} />);

    expect(screen.getByRole('checkbox', { name: 'Title' })).toBeChecked();
  });

  it('renders nothing for an unsupported runtime field type', () => {
    const { container } = render(<FormFieldRenderer {...baseProps} fieldType="unsupported" />);

    expect(container).toBeEmptyDOMElement();
  });

  it('shares label, description, and inline-error accessibility for text fields', () => {
    render(<TextField {...baseProps} required description="A short title" error="Title is required" />);

    const input = screen.getByRole('textbox', { name: 'Title' });
    expect(input).toHaveAttribute('aria-required', 'true');
    expect(input).toBeInvalid();
    expect(input).toHaveAttribute('aria-describedby', 'title-description title-error');
    expect(input).toHaveAccessibleDescription('A short title Title is required');
    expect(screen.getByRole('alert')).toHaveTextContent('Title is required');
  });

  it('emits text changes through the shared field API', () => {
    const onChange = vi.fn();
    render(<TextField {...baseProps} value="" onChange={onChange} />);

    fireEvent.change(screen.getByRole('textbox', { name: 'Title' }), {
      target: { value: 'Hello' },
    });

    expect(onChange).toHaveBeenCalledWith('Hello');
  });

  it('shares label, description, and inline-error accessibility for textarea fields', () => {
    render(
      <TextAreaField {...baseProps} rows={6} description="A longer description" error="Description is required" />
    );

    const textarea = screen.getByRole('textbox', { name: 'Title' });
    expect(textarea.tagName).toBe('TEXTAREA');
    expect(textarea).toHaveAttribute('rows', '6');
    expect(textarea).toBeInvalid();
    expect(textarea).toHaveAttribute('aria-describedby', 'title-description title-error');
    expect(textarea).toHaveAccessibleDescription('A longer description Description is required');
  });

  it('emits textarea changes and blur values through the shared field API', () => {
    const onChange = vi.fn();
    const onBlur = vi.fn();
    render(<TextAreaField {...baseProps} value="Hello" onChange={onChange} onBlur={onBlur} />);

    const textarea = screen.getByRole('textbox', { name: 'Title' });
    fireEvent.change(textarea, { target: { value: 'Goodbye' } });
    fireEvent.blur(textarea);

    expect(onChange).toHaveBeenCalledWith('Goodbye');
    expect(onBlur).toHaveBeenCalledWith('Hello');
  });

  it('renders a number input with numeric constraints', () => {
    render(<NumberField {...baseProps} min={1} max={10} step={2} />);

    const input = screen.getByRole('spinbutton', { name: 'Title' });
    expect(input).toHaveAttribute('type', 'number');
    expect(input).toHaveAttribute('inputmode', 'decimal');
    expect(input).toHaveAttribute('min', '1');
    expect(input).toHaveAttribute('max', '10');
    expect(input).toHaveAttribute('step', '2');
  });

  it('renders a masked password input with shared accessibility and emits changes', () => {
    const onChange = vi.fn();
    render(
      <PasswordField
        {...baseProps}
        id="secret-value"
        label="Value"
        required
        description="Write-only"
        error="Value is required"
        value=""
        onChange={onChange}
      />
    );

    const input = screen.getByLabelText(/^Value/);
    expect(input).toHaveAttribute('type', 'password');
    expect(input).toHaveAttribute('aria-required', 'true');
    expect(input).toHaveAttribute('aria-describedby', 'secret-value-description secret-value-error');
    expect(input).toHaveAccessibleDescription('Write-only Value is required');

    fireEvent.change(input, { target: { value: 's3cret' } });
    expect(onChange).toHaveBeenCalledWith('s3cret');
  });

  it('emits boolean changes through the shared field API', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<BooleanField {...baseProps} value={false} onChange={onChange} />);

    await user.click(screen.getByRole('checkbox', { name: 'Title' }));

    expect(onChange).toHaveBeenCalledWith(true);
  });

  it('shares label, description, and inline-error accessibility for switches', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(
      <SwitchField
        {...baseProps}
        value={false}
        onChange={onChange}
        description="Enable this behavior"
        error="Choose whether to enable this behavior"
      />
    );

    const control = screen.getByRole('switch', { name: 'Title' });
    expect(control).not.toBeChecked();
    expect(control).toBeInvalid();
    expect(control).toHaveAttribute('aria-describedby', 'title-description title-error');
    expect(control).toHaveAccessibleDescription('Enable this behavior Choose whether to enable this behavior');
    expect(screen.getByRole('alert')).toHaveTextContent('Choose whether to enable this behavior');

    await user.click(control);

    expect(onChange).toHaveBeenCalledWith(true);
  });

  it('does not emit switch changes while disabled', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<SwitchField {...baseProps} value={false} onChange={onChange} disabled />);

    const control = screen.getByRole('switch', { name: 'Title' });
    expect(control).toHaveAttribute('aria-disabled', 'true');
    expect(control).toHaveAttribute('data-disabled');
    await user.click(control);
    expect(onChange).not.toHaveBeenCalled();
  });

  it('renders an object field as a JSON textarea', () => {
    render(<ObjectField {...baseProps} id="metadata" label="Metadata" />);

    expect(screen.getByRole('textbox', { name: 'Metadata' })).toHaveAttribute('placeholder', '{ … }');
  });

  it('renders an array field as a JSON textarea', () => {
    render(<ArrayField {...baseProps} id="items" label="Items" />);

    expect(screen.getByRole('textbox', { name: 'Items' })).toHaveAttribute('placeholder', '[ … ]');
  });

  it('renders the selected option label in a select trigger', () => {
    render(
      <SelectField id="status" label="Status" value="open" options={selectOptions} onValueChange={() => undefined} />
    );

    const select = screen.getByRole('combobox', { name: 'Status' });
    expect(select).toHaveTextContent('Open');
    expect(select).not.toHaveTextContent('open');
  });

  it('emits select changes through the shared field API', async () => {
    const user = userEvent.setup();
    const onValueChange = vi.fn();
    render(
      <SelectField
        id="status"
        label="Status"
        value={null}
        options={selectOptions}
        placeholder="Select status"
        onValueChange={onValueChange}
      />
    );

    await user.click(screen.getByRole('combobox', { name: 'Status' }));
    await user.click(await screen.findByRole('option', { name: 'Closed' }));

    expect(onValueChange).toHaveBeenCalledOnce();
    expect(onValueChange).toHaveBeenCalledWith('closed');
  });

  it('does not select a disabled option', async () => {
    const user = userEvent.setup();
    const onValueChange = vi.fn();
    render(
      <SelectField id="status" label="Status" value={null} options={selectOptions} onValueChange={onValueChange} />
    );

    await user.click(screen.getByRole('combobox', { name: 'Status' }));
    const disabledOption = await screen.findByRole('option', {
      name: 'Blocked',
    });
    expect(disabledOption).toHaveAttribute('aria-disabled', 'true');

    await user.click(disabledOption);

    expect(onValueChange).not.toHaveBeenCalled();
  });

  it('associates select descriptions and inline errors with the trigger', () => {
    render(
      <SelectField
        id="status"
        label="Status"
        value="open"
        options={selectOptions}
        required
        description="Current task status"
        error="Status is required"
        onValueChange={() => undefined}
      />
    );

    const select = screen.getByRole('combobox', { name: 'Status' });
    expect(select).toHaveAttribute('aria-required', 'true');
    expect(select).toBeInvalid();
    expect(select).toHaveAttribute('aria-describedby', 'status-description status-error');
    expect(select).toHaveAccessibleDescription('Current task status Status is required');
    expect(screen.getByRole('alert')).toHaveTextContent('Status is required');
  });

  it('renders an option hint beside its label', async () => {
    const user = userEvent.setup();
    render(
      <SelectField
        id="status"
        label="Status"
        value={null}
        options={hintedSelectOptions}
        onValueChange={() => undefined}
      />
    );

    await user.click(screen.getByRole('combobox', { name: 'Status' }));

    expect(await screen.findByRole('option', { name: 'Open Available' })).toBeInTheDocument();
  });
});
