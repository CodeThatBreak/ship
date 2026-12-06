'use client';

import { JiraIcon } from '../../../icons/JiraIcon';
import { HOSTING, PROVIDER_KIND } from '../../constants/providers';
import { HostingSelect } from '../HostingSelect';
import { ProviderSelect } from '../ProviderSelect';
import { Field, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';

// hoisted option lists — referentially stable across renders
const JIRA_PROVIDER_OPTIONS = [{ value: PROVIDER_KIND.JIRA, label: 'Jira', icon: <JiraIcon size={14} /> }] as const;

const JIRA_HOSTING_OPTIONS = [
  { value: HOSTING.CLOUD, label: 'Cloud (atlassian.net)' },
  { value: HOSTING.CUSTOM, label: 'Self-hosted (Data Center / Server)' },
] as const;

/** The Jira connect stepper's fields: provider, hosting type, then URL (and a
 *  label for self-hosted), email and API token. */
export function TaskConnectFields({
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
        <FieldLabel htmlFor="jira-provider">Provider</FieldLabel>
        <ProviderSelect id="jira-provider" value={provider} onChange={onProviderChange} options={JIRA_PROVIDER_OPTIONS} />
      </Field>

      {provider === PROVIDER_KIND.JIRA && (
        <Field>
          <FieldLabel htmlFor="jira-hosting-type">Type</FieldLabel>
          <HostingSelect
            id="jira-hosting-type"
            value={hosting}
            onChange={onHostingChange}
            options={JIRA_HOSTING_OPTIONS}
          />
        </Field>
      )}

      {provider === PROVIDER_KIND.JIRA && hosting !== '' && (
        <>
          <Field>
            <FieldLabel htmlFor="jira-url">URL</FieldLabel>
            <Input
              id="jira-url"
              placeholder={isCustom ? 'https://jira.company.com' : 'https://your-site.atlassian.net'}
              value={fields.baseUrl ?? ''}
              onChange={e => onFieldChange('baseUrl', e.target.value)}
            />
          </Field>
          {isCustom && (
            <Field>
              <FieldLabel htmlFor="jira-name">Label</FieldLabel>
              <Input
                id="jira-name"
                placeholder="e.g. Corp Jira"
                value={fields.name ?? ''}
                onChange={e => onFieldChange('name', e.target.value)}
              />
            </Field>
          )}
          <Field>
            <FieldLabel htmlFor="jira-email">Email</FieldLabel>
            <Input
              id="jira-email"
              placeholder="your Jira login email"
              type="email"
              value={fields.email ?? ''}
              onChange={e => onFieldChange('email', e.target.value)}
            />
          </Field>
          <Field>
            <FieldLabel htmlFor="jira-token">API token</FieldLabel>
            <Input
              id="jira-token"
              placeholder="API token (cloud) or PAT (self-hosted)"
              type="password"
              value={fields.token ?? ''}
              onChange={e => onFieldChange('token', e.target.value)}
            />
          </Field>
        </>
      )}
    </>
  );
}
