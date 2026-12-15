'use client';

import { GITLAB_INSTANCE_DEFAULT_MR_LABELS_TEXT } from '@/constants/gitlab';
import { GitLabIcon } from '../../../icons/GitLabIcon';
import { HOSTING, PROVIDER_KIND } from '../../constants/providers';
import { HostingSelect } from '../HostingSelect';
import { ProviderSelect } from '../ProviderSelect';
import { Field, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';

// hoisted option lists — referentially stable across renders
const GIT_PROVIDER_OPTIONS = [
  { value: PROVIDER_KIND.GITLAB, label: 'GitLab', icon: <GitLabIcon size={14} /> },
] as const;

const GIT_HOSTING_OPTIONS = [
  { value: HOSTING.CLOUD, label: 'Cloud (gitlab.com)' },
  { value: HOSTING.CUSTOM, label: 'Self-hosted (custom URL)' },
] as const;

/** The GitLab connect stepper's fields: provider, hosting type, then (for
 *  self-hosted) a label + URL, and the access token. */
export function GitConnectFields({
  provider,
  hosting,
  fields,
  isCustom,
  onProviderChange,
  onHostingChange,
  onFieldChange,
}: {
  provider: string;
  hosting: string;
  fields: Record<string, string>;
  isCustom: boolean;
  onProviderChange: (provider: string) => void;
  onHostingChange: (hosting: string) => void;
  onFieldChange: (field: string, value: string) => void;
}) {
  return (
    <>
      <Field>
        <FieldLabel htmlFor="gitlab-provider">Provider</FieldLabel>
        <ProviderSelect id="gitlab-provider" value={provider} onChange={onProviderChange} options={GIT_PROVIDER_OPTIONS} />
      </Field>

      {provider === PROVIDER_KIND.GITLAB && (
        <Field>
          <FieldLabel htmlFor="gitlab-hosting-type">Type</FieldLabel>
          <HostingSelect
            id="gitlab-hosting-type"
            value={hosting}
            onChange={onHostingChange}
            options={GIT_HOSTING_OPTIONS}
          />
        </Field>
      )}

      {provider === PROVIDER_KIND.GITLAB && hosting !== '' && (
        <>
          {isCustom && (
            <div className="grid gap-3.5">
              <Field>
                <FieldLabel htmlFor="gitlab-name">Label</FieldLabel>
                <Input
                  id="gitlab-name"
                  placeholder="e.g. Corp GitLab"
                  value={fields.name ?? ''}
                  onChange={e => onFieldChange('name', e.target.value)}
                />
              </Field>
              <Field>
                <FieldLabel htmlFor="gitlab-url">URL</FieldLabel>
                <Input
                  id="gitlab-url"
                  placeholder="https://gitlab.company.com"
                  value={fields.baseUrl ?? ''}
                  onChange={e => onFieldChange('baseUrl', e.target.value)}
                />
              </Field>
            </div>
          )}
          <Field>
            <FieldLabel htmlFor="gitlab-token">Access token</FieldLabel>
            <Input
              id="gitlab-token"
              placeholder="Personal access token (api scope)"
              type="password"
              value={fields.token ?? ''}
              onChange={e => onFieldChange('token', e.target.value)}
            />
          </Field>
          <Field>
            <FieldLabel htmlFor="gitlab-labels">MR labels</FieldLabel>
            <Input
              id="gitlab-labels"
              placeholder={`e.g. ${GITLAB_INSTANCE_DEFAULT_MR_LABELS_TEXT}, needs-review`}
              value={fields.labels ?? GITLAB_INSTANCE_DEFAULT_MR_LABELS_TEXT}
              onChange={e => onFieldChange('labels', e.target.value)}
            />
            <p className="text-muted-foreground text-[11.5px]">
              Extra labels on DevFlow-created merge requests. The {GITLAB_INSTANCE_DEFAULT_MR_LABELS_TEXT} label is always
              applied for telemetry.
            </p>
          </Field>
        </>
      )}
    </>
  );
}
