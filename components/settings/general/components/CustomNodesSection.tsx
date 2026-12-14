'use client';
import { useCallback, useState } from 'react';
import type { Settings } from '../../context';
import { SECRET_MODAL_TITLE } from '../constants';
import { formFromSecret, useSecretForm } from '../hooks/useSecretForm';
import { useSecretMutations } from '../hooks/useSecretMutations';
import { HttpAllowlist } from './HttpAllowlist';
import { SecretForm } from './SecretForm';
import { SecretModal } from './SecretModal';
import { SecretsList } from './SecretsList';

/**
 * Settings → Custom nodes: write-only secrets for `{{secrets.NAME}}`
 * interpolation in http nodes (managed through the add/edit modal) and the
 * outbound hostname allowlist the SSRF guard enforces — the field body of
 * the page's Custom nodes overlay section. Each modal save PATCHes
 * `secrets` independently — `{name: value}` upserts, `{name: null}` deletes,
 * absent keys stay untouched.
 */
export const CustomNodesSection = ({
  settings,
  onError,
}: {
  settings: Settings;
  onError: (e: string | null) => void;
}) => {
  const secrets = settings.secrets ?? [];
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingName, setEditingName] = useState<string | null>(null);
  const { state, setField, replace, reset } = useSecretForm();
  const { patchSecrets, isPending } = useSecretMutations();

  const openAdd = useCallback(() => {
    reset();
    setEditingName(null);
    setEditorOpen(true);
  }, [reset]);
  const openEdit = useCallback(
    (name: string) => {
      replace(formFromSecret(name));
      setEditingName(name);
      setEditorOpen(true);
    },
    [replace]
  );
  // closing (cancel, backdrop, or success) always rolls the form back;
  // `reset` is stable so this callback keeps its identity between renders
  const close = useCallback(() => {
    reset();
    setEditingName(null);
    setEditorOpen(false);
  }, [reset]);

  // derived validity: a name is always required; a value is required when
  // adding, and when renaming (values never leave the server, so a rename
  // must carry the value again); renaming onto a set name is an upsert
  const name = state.name.trim();
  const renaming = editingName !== null && name !== editingName;
  const canSubmit = Boolean(name) && (Boolean(state.value) || !(renaming || editingName === null));

  /** Modal save: a rename writes the new name and deletes the old one in one
   *  PATCH; a same-name edit with a new value upserts it; an unchanged edit
   *  with an empty value keeps the stored value — nothing is written. */
  const submit = useCallback(() => {
    const editing = editingName;
    if (editing !== null && name !== editing) {
      patchSecrets(
        { [name]: state.value, [editing]: null },
        {
          onSuccess: () => {
            close();
            onError(null);
          },
          onError: e => onError(e.message),
        }
      );
    } else if (state.value) {
      patchSecrets(
        { [name]: state.value },
        {
          onSuccess: () => {
            close();
            onError(null);
          },
          onError: e => onError(e.message),
        }
      );
    } else if (editing !== null) {
      // empty value on an edit keeps the stored value — close quietly
      close();
    }
  }, [name, state.value, editingName, patchSecrets, close, onError]);

  const deleteSecret = useCallback(
    (secretName: string) => {
      patchSecrets(
        { [secretName]: null },
        {
          onSuccess: () => onError(null),
          onError: e => onError(e.message),
        }
      );
    },
    [patchSecrets, onError]
  );

  /** allowlist textarea re-keys when the saved list changes (key-reset) */
  const allowlistKey = settings.httpAllowlist?.join('\n') ?? '';

  return (
    <>
      <SecretsList secrets={secrets} pending={isPending} onAdd={openAdd} onEdit={openEdit} onDelete={deleteSecret} />

      <HttpAllowlist key={allowlistKey} initial={settings.httpAllowlist ?? []} onError={onError} />

      <SecretModal
        open={editorOpen}
        onClose={close}
        title={editingName ? SECRET_MODAL_TITLE.EDIT : SECRET_MODAL_TITLE.ADD}
        submitLabel={editingName ? 'Save changes' : 'Add secret'}
        canSubmit={canSubmit}
        submitting={isPending}
        onSubmit={submit}
      >
        <SecretForm state={state} editingName={editingName} setField={setField} />
      </SecretModal>
    </>
  );
};
