'use client';
import { PasswordField } from '@/components/ui/formFields/PasswordField';
import { TextField } from '@/components/ui/formFields/TextField';
import { SECRET_MASK, SECRET_PLACEHOLDER } from '../constants';
import { SecretUsageCode } from './SecretUsageCode';
import type { SecretFormState } from '../types';

/** The add/edit secret body: name + write-only value. The value hint changes
 *  with the mode — blank on edit keeps the stored value (the server never
 *  hands values back, so a rename needs it retyped). */
export const SecretForm = ({
  state,
  editingName,
  setField,
}: {
  state: SecretFormState;
  /** stored secret name while editing; null while adding */
  editingName: string | null;
  setField: <K extends keyof SecretFormState>(key: K, value: SecretFormState[K]) => void;
}) => (
  <>
    <TextField
      id="secret-name"
      label="Name"
      required
      autoComplete="off"
      description={
        <>
          Referenced as <SecretUsageCode />
        </>
      }
      placeholder={SECRET_PLACEHOLDER.NAME}
      value={state.name}
      onChange={value => setField('name', value)}
    />
    <PasswordField
      id="secret-value"
      label="Value"
      required={editingName === null || state.name.trim() !== editingName}
      description={
        editingName === null
          ? 'Resolves at execution time only. Never written into flow rows, run inputs or events.'
          : `Leave blank to keep the stored value (${SECRET_MASK}). A rename requires the value.`
      }
      placeholder={SECRET_MASK}
      value={state.value}
      onChange={value => setField('value', value)}
    />
  </>
);
