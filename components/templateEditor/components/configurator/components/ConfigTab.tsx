'use client';
/**
 * The node configurator's Config tab: built-ins get the schema-driven config
 * form from their `configFields` (prompt fields excluded — the Prompt tab has
 * them); declarative kinds (agent / decision / http / script) edit instance
 * overrides through the shared DeclarativeConfigFields form. Http nodes get
 * the {{secrets.NAME}} vocabulary read from the shared settings query.
 */
import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { RefreshCw } from 'lucide-react';
import { NODE_KIND } from '@/constants/nodeKind';
import { APP_ROUTES } from '@/constants/routes';
import { Button } from '../../../../ui/button';
import { settingsQueryOptions } from '../../../../settings/queries';
import type { EditorNode, NodeContract } from '../../../types';
import { groupConfigFields } from '../../../groupConfigFields';
import { BUILTIN_CONFIG_KIND, CONFIG_FIELD_GROUP, VERIFICATION_FIELD_KEYS } from '../../../constants/configFieldGroups';
import { ConfigFieldRow } from './fields/components/ConfigFieldRow';
import { ConfigFieldSection } from './fields/components/ConfigFieldSection';
import { ConfigFieldsSkeleton } from './fields/components/ConfigFieldsSkeleton';
import {
  companionTextOf,
  freeTextFields,
  promptEditorKeys,
  secretRefFields,
  writeConfig,
} from '../../../configFieldLogic';
import { DeclarativeConfigFields } from './fields/DeclarativeConfigFields';
import { PIPELINE_CONFIG_KEY } from '@/modules/pipelineConfig/constants/pipelineConfig';
import { PipelinePolicyFields } from './PipelinePolicyFields';
import type { VarGroup } from '../../../variables/types';

export function ConfigTab({
  node,
  onChange,
  contract,
  varGroups,
  hasUpstream,
  invalidRefs,
  templateId,
}: {
  node: EditorNode;
  onChange: (p: Partial<EditorNode>) => void;
  contract: NodeContract | null;
  /** the grouped variable vocabulary — the pickers' single source (Phase 3) */
  varGroups: VarGroup[];
  /** any `next`-edge parent connected — false shows the inherit hint */
  hasUpstream: boolean;
  /** live-linted refs → the linter's problem (underlined in prompt fields) */
  invalidRefs?: Record<string, string>;
  /** the owning template's id (Phase 5) — the expression editors' preview */
  templateId?: string;
}) {
  // http nodes (Phase 6): the configured secret names — read through the
  // shared settings query (names only; values never leave the server) and
  // offered as {{secrets.NAME}} chips under the fields where secrets resolve.
  // Task 15: declarative knobs whose options ARE the secret names (the agent
  // kind's `secret_refs`) read the same list.
  const isHttp = node.kind === NODE_KIND.HTTP;
  const needsSecretNames = isHttp || (contract?.config?.fields ?? []).some(f => secretRefFields.has(f.key));
  const secretsQuery = useQuery({
    ...settingsQueryOptions(),
    enabled: needsSecretNames,
  });
  const secretNames = needsSecretNames ? (secretsQuery.data?.secrets ?? null) : null;
  // the read failed — surface it with a retry (otherwise the chips/options just
  // vanish) — rendered in both the declarative and builtin branches
  const secretsError =
    needsSecretNames && secretsQuery.isError ? (
      <p className="text-[11px] text-destructive m-0 flex items-center gap-2">
        Couldn&apos;t load the configured secrets.
        <Button variant="outline" size="xs" onClick={() => void secretsQuery.refetch()}>
          <RefreshCw size={12} /> Retry
        </Button>
      </p>
    ) : null;
  const hasNoSecrets = needsSecretNames && secretsQuery.isSuccess && secretNames !== null && secretNames.length === 0;
  const noSecretsNotice = hasNoSecrets ? (
    <p className="text-[11px] text-muted-foreground m-0">
      No secrets configured. Add them under{' '}
      <Link href={APP_ROUTES.SETTINGS} className="underline underline-offset-2">
        Settings
      </Link>{' '}
      to use secret references.
    </p>
  ) : null;
  const secretsNoticeGroupId = isHttp ? CONFIG_FIELD_GROUP.REQUEST : CONFIG_FIELD_GROUP.TOOLS;

  // no upstream yet (unconnected node or an entry): the inherit hint
  const inheritHint = !hasUpstream ? (
    <p className="text-[11px] text-muted-foreground m-0">Connect a node to inherit its outputs as variables.</p>
  ) : null;
  // declarative kinds: the catalog definition IS the config — the shared
  // DeclarativeConfigFields form (also the Template Nodes create dialog's)
  // renders every knob the kind declares; values set here override the
  // catalog definition for this template instance
  if (!node.isBuiltin) {
    // the verify kind's verification knobs live on the dedicated Verification
    // tab (the brief edits as the prompt surface there) — hidden here alongside
    // every kind's prompt fields
    const hideFields =
      node.kind === NODE_KIND.VERIFY
        ? new Set([...promptEditorKeys, ...VERIFICATION_FIELD_KEYS])
        : promptEditorKeys;
    return (
      <div className="grid gap-5">
        {inheritHint}
        {secretsError}
        <DeclarativeConfigFields
          key={`${node.key}:${node.nodeTemplateId}`}
          kind={node.kind ?? ''}
          config={node.config ?? {}}
          contract={contract}
          secretNames={secretNames}
          varGroups={varGroups}
          invalidRefs={invalidRefs}
          templateId={templateId}
          hideFields={hideFields}
          bleedSections
          secretsNotice={noSecretsNotice}
          secretsNoticeGroupId={secretsNoticeGroupId}
          onConfigChange={config => onChange({ config })}
        />
      </div>
    );
  }
  const fields = contract?.config?.fields ?? [];
  // the class/catalog defaults (from the contract) — shown in place when a
  // knob has no override (e.g. the MCP sources field shows the node's
  // all-sources default checked before anything was picked)
  const defaults = (contract?.config?.defaults ?? {}) as Record<string, unknown>;
  const configKind = node.catalogKey ?? node.catalogName?.toLowerCase() ?? '';
  const isPipeline = configKind === BUILTIN_CONFIG_KIND.PIPELINE;
  const maxFixAttemptsField = isPipeline
    ? fields.find(field => field.key === PIPELINE_CONFIG_KEY.MAX_FIX_ATTEMPTS)
    : undefined;
  // Prompt fields moved to the Prompt tab; the pipeline budget is composed
  // with Watch Mode instead of rendered as an independent numeric row.
  const nonPromptFields = fields.filter(f => !promptEditorKeys.has(f.key) && f.key !== maxFixAttemptsField?.key);
  const groups = groupConfigFields(configKind, nonPromptFields);
  return (
    <div className="grid gap-5">
      {inheritHint}
      {secretsError}
      {nonPromptFields.length === 0 && !contract && <ConfigFieldsSkeleton bleed />}
      {nonPromptFields.length === 0 && contract && (
        <p className="text-muted-foreground text-[13px]">
          {fields.length > 0 ? 'Configurable prompt fields are under Prompt.' : 'This node has no settings.'}
        </p>
      )}
      {groups.length > 0 && (
        <div className="grid">
          {groups.map((group, index) => (
            <ConfigFieldSection key={`${node.key}:${group.id}`} title={group.title} defaultOpen={index === 0} bleed>
              {isPipeline && group.id === CONFIG_FIELD_GROUP.CI_BEHAVIOR && maxFixAttemptsField && (
                <PipelinePolicyFields node={node} field={maxFixAttemptsField} defaults={defaults} onChange={onChange} />
              )}
              {group.fields.map(f => (
                <ConfigFieldRow
                  key={`${node.key}:${f.key}`}
                  field={f}
                  value={node.config?.[f.key]}
                  defaultValue={defaults[f.key]}
                  companionText={companionTextOf(node.config, f.key)}
                  varGroups={freeTextFields.has(f.key) ? varGroups : undefined}
                  invalidRefs={invalidRefs}
                  templateId={templateId}
                  onChange={(v, extra) => onChange({ config: writeConfig(node.config, f.key, v, extra) })}
                />
              ))}
              {group.id === secretsNoticeGroupId && noSecretsNotice}
            </ConfigFieldSection>
          ))}
        </div>
      )}
    </div>
  );
}
