'use client';

import { useCallback, useState } from 'react';
import { Pencil } from 'lucide-react';
import { FormModal } from '@/components/shared/FormModal';
import type { InstanceRow } from '@/types/settings';
import { INSTANCE_SURFACE, type InstanceSurface } from '../../../constants/providers';
import { useUpdateInstance } from '../../../hooks/useInstances';
import {
  buildInstancePatchPayload,
  instanceLabelsOf,
  type InstanceEditDraft,
} from '../../../utils/buildInstancePatchPayload';
import { EditInstanceFields } from './EditInstanceFields';

/**
 * Edit one connected instance (label, URL, credentials, MR labels).
 * Mounted only while open (see EditInstanceSection-style callers in the
 * tabs), so the draft seeds fresh from the instance on every open.
 */
export function EditInstanceModal({
  surface,
  kind,
  title,
  instance,
  onClose,
  onError,
}: {
  surface: InstanceSurface;
  kind: string;
  title: string;
  instance: InstanceRow;
  onClose: () => void;
  onError: (message: string | null) => void;
}) {
  const update = useUpdateInstance(surface, kind);
  const [draft, setDraft] = useState<InstanceEditDraft>(() => ({
    name: instance.name ?? '',
    baseUrl: instance.baseUrl,
    token: '',
    email: instance.email ?? '',
    labelsText: instanceLabelsOf(instance).join(', '),
  }));

  const setField = useCallback((field: keyof InstanceEditDraft, value: string) => {
    setDraft(prev => ({ ...prev, [field]: value }));
  }, []);

  const canSubmit =
    Boolean(draft.baseUrl.trim()) &&
    (surface !== INSTANCE_SURFACE.TASK || Boolean((draft.email ?? '').trim()));

  const submit = useCallback(() => {
    update.mutate(
      { id: instance.id, payload: buildInstancePatchPayload(surface, instance, draft) },
      {
        onSuccess: () => {
          onClose();
          onError(null);
        },
        onError: e => onError(e.message),
      }
    );
  }, [draft, instance, onClose, onError, surface, update]);

  return (
    <FormModal
      open
      onClose={onClose}
      title={title}
      width="sm"
      submitLabel="Save changes"
      submitIcon={<Pencil size={13} />}
      canSubmit={canSubmit}
      submitting={update.isPending}
      onSubmit={submit}
    >
      <EditInstanceFields surface={surface} draft={draft} onFieldChange={setField} />
    </FormModal>
  );
}
