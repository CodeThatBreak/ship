'use client';

import { GITLAB_INSTANCE_DEFAULT_MR_LABELS_TEXT } from '@/constants/gitlab';
import { Field, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { INSTANCE_SURFACE, type InstanceSurface } from '../../../constants/providers';
import type { InstanceEditDraft } from '../../../utils/buildInstancePatchPayload';

/** Presentational fields for the edit-instance modal. Which fields show is
 *  decided by the surface: git hosts carry MR labels, task providers an email. */
export function EditInstanceFields({
  surface,
  draft,
  onFieldChange,
}: {
  surface: InstanceSurface;
  draft: InstanceEditDraft;
  onFieldChange: (field: keyof InstanceEditDraft, value: string) => void;
}) {
  return (
    <>
      <Field>
        <FieldLabel htmlFor="instance-edit-name">Label</FieldLabel>
        <Input
          id="instance-edit-name"
          placeholder="e.g. Corp GitLab"
          value={draft.name}
          onChange={e => onFieldChange('name', e.target.value)}
        />
      </Field>
      <Field>
        <FieldLabel htmlFor="instance-edit-url">URL</FieldLabel>
        <Input
          id="instance-edit-url"
          placeholder="https://gitlab.company.com"
          value={draft.baseUrl}
          onChange={e => onFieldChange('baseUrl', e.target.value)}
        />
      </Field>
      {surface === INSTANCE_SURFACE.TASK && (
        <Field>
          <FieldLabel htmlFor="instance-edit-email">Email</FieldLabel>
          <Input
            id="instance-edit-email"
            placeholder="your Jira login email"
            type="email"
            value={draft.email ?? ''}
            onChange={e => onFieldChange('email', e.target.value)}
          />
        </Field>
      )}
      <Field>
        <FieldLabel htmlFor="instance-edit-token">
          {surface === INSTANCE_SURFACE.TASK ? 'API token' : 'Access token'}
        </FieldLabel>
        <Input
          id="instance-edit-token"
          placeholder="Leave blank to keep the stored token"
          type="password"
          value={draft.token}
          onChange={e => onFieldChange('token', e.target.value)}
        />
      </Field>
      {surface === INSTANCE_SURFACE.HOST && (
        <Field>
          <FieldLabel htmlFor="instance-edit-labels">MR labels</FieldLabel>
          <Input
            id="instance-edit-labels"
            placeholder={`e.g. ${GITLAB_INSTANCE_DEFAULT_MR_LABELS_TEXT}, needs-review`}
            value={draft.labelsText ?? ''}
            onChange={e => onFieldChange('labelsText', e.target.value)}
          />
          <p className="text-muted-foreground text-[11.5px]">
            Extra labels on DevFlow-created merge requests. The {GITLAB_INSTANCE_DEFAULT_MR_LABELS_TEXT} label is always
            applied for telemetry.
          </p>
        </Field>
      )}
    </>
  );
}
