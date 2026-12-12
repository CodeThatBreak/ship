'use client';
/**
 * A declarative kind's full definition form (§8): every knob the runtime
 * class declares (`configFields`, delivered via /api/contracts) rendered
 * with the same editors the builder drawer uses — so "configure everything"
 * is one surface, not a trimmed create-dialog copy that silently drops
 * fields (model, output schemas, headers, timeouts, response maps, …).
 *
 * Host-agnostic: values write straight through to the given config object —
 * the persisted `node_templates` definition on the Template Nodes page, the
 * instance override in the builder drawer. Field gating mirrors ConfigTab:
 * the agent's output schema only matters for json output and the decision's
 * prompt only for the agent source.
 */
import type { ReactNode } from 'react';
import { NODE_KIND } from '@/constants/nodeKind';
import { groupConfigFields } from '../../../../groupConfigFields';
import type { ConfigFieldGroupId } from '../../../../constants/configFieldGroups';
import type { NodeContract } from '../../../../types';
import { ConfigFieldRow } from './components/ConfigFieldRow';
import { ConfigFieldSection } from './components/ConfigFieldSection';
import { ConfigFieldsSkeleton } from './components/ConfigFieldsSkeleton';
import {
  companionTextOf,
  freeTextFields,
  promptEditorKeys,
  secretFields,
  secretRefFields,
  secretRefOptions,
  verifyModeHiddenFields,
  writeConfig,
} from '../../../../configFieldLogic';
import { PromptSectionField, type PromptTemplateSection } from '../prompt/PromptSectionField';
import { EffectsConfigFields } from './components/EffectsConfigFields';
import { httpResponseVarGroups } from '../../../../variables/groupBuilders';
import type { VarGroup } from '../../../../variables/types';

type ContractField = NonNullable<NodeContract['config']['fields']>[number];

/** The secret-refs knob's options ARE the configured secret names (task 15):
 *  the `multi` field's options come from the secrets list API (names only)
 *  — the same source the http kinds' `{{secrets.NAME}}` chips read — instead
 *  of a static vocabulary that could drift from Settings. */
const withSecretRefOptions = (field: ContractField, secretNames: string[] | null): ContractField =>
  field.type === 'multi' && secretRefFields.has(field.key)
    ? { ...field, options: secretRefOptions(secretNames) ?? field.options }
    : field;

export interface DeclarativeConfigFieldsProps {
  /** the declarative kind (agent / decision / http / script) */
  kind: string;
  /** the config being edited (the definition or the instance override) */
  config: Record<string, unknown>;
  /** the kind's contract — `/api/contracts?kind=…` (fields + defaults) */
  contract: NodeContract | null;
  /** configured secret names — http nodes' {{secrets.NAME}} chip groups */
  secretNames?: string[] | null;
  /** the variable vocabulary for the prompt/variables pickers */
  varGroups?: VarGroup[];
  /** live-linted refs → problem (prompt fields underline them; drawer only) */
  invalidRefs?: Record<string, string>;
  /** the owning template's id — the expression editors' live preview */
  templateId?: string;
  /** field keys rendered elsewhere (the builder drawer's Prompt tab) */
  hideFields?: Set<string>;
  /** field keys rendered HERE (the drawer's Verification tab) — everything
   *  else drops, the inverse of `hideFields` */
  onlyFields?: ReadonlySet<string>;
  /** render the fields without their collapsible group sections (a host tab
   *  that IS the group — the Verification tab) */
  flat?: boolean;
  /** the def's prompt template section (unrendered body / locked rules /
   *  contract) — prefills the prompt editor and lists its registry variables */
  promptSection?: PromptTemplateSection;
  /** per-field write (the drawer's debounced prompt-write path) — when set,
   *  every editor writes through it instead of the whole-config callback, so
   *  the host applies functional patches against the latest node draft */
  onFieldChange?: (key: string, v: unknown, extra?: Record<string, unknown>) => void;
  /** Extend section headers to the host surface edges (builder drawer only). */
  bleedSections?: boolean;
  /** Contextual empty state rendered inside the section that uses secrets. */
  secretsNotice?: ReactNode;
  secretsNoticeGroupId?: ConfigFieldGroupId;
  /** writes the whole next config object */
  onConfigChange: (config: Record<string, unknown>) => void;
}

export function DeclarativeConfigFields({
  kind,
  config,
  contract,
  secretNames = null,
  varGroups,
  invalidRefs,
  templateId,
  hideFields,
  onlyFields,
  flat = false,
  promptSection,
  onFieldChange,
  bleedSections = false,
  secretsNotice,
  secretsNoticeGroupId,
  onConfigChange,
}: DeclarativeConfigFieldsProps) {
  const fields = contract?.config?.fields ?? [];
  const defaults = (contract?.config?.defaults ?? {}) as Record<string, unknown>;
  if (!contract) {
    return <ConfigFieldsSkeleton bleed={bleedSections} />;
  }
  if (!fields.length) {
    return <p className="text-muted-foreground text-[13px]">This node has no settings.</p>;
  }
  // the agent's output schema only matters when the output format is json —
  // an override output wins over the catalog default
  const agentOutputJson = kind === NODE_KIND.AGENT && (config.output ?? defaults.output) === 'json';
  // the decision's source picks its fields: the prompt only matters for the
  // agent source, and the single global expression field is superseded by the
  // per-choice conditions edited inside the choices editor
  const decisionSource = kind === NODE_KIND.DECISION ? String(config.source ?? defaults.source ?? 'manual') : undefined;
  // the verify kind's knobs are mode-relevant: the selected verify_mode decides
  // which of the command/agent knobs render (the decision question's pattern)
  const verifyMode = kind === NODE_KIND.VERIFY ? String(config.verify_mode ?? defaults.verify_mode ?? 'command') : undefined;
  const isHttp = kind === NODE_KIND.HTTP;
  // the builder drawer's Config tab: prompt fields moved to the Prompt tab —
  // the create/configure dialog (no tabs) still renders them inline below
  const hidden = hideFields ?? new Set<string>();
  // Apply every visibility rule first, then group the surviving fields.
  const visibleFields = fields
    .filter(
      f => !(f.key === 'output_schema' && kind === NODE_KIND.AGENT) || agentOutputJson || config.output_schema != null
    )
    .filter(f => !(kind === NODE_KIND.DECISION && f.key === 'expression'))
    .filter(f => !(kind === NODE_KIND.DECISION && f.key === 'question') || decisionSource === 'agent')
    .filter(f => !(verifyMode != null && verifyModeHiddenFields(verifyMode).has(f.key)))
    .filter(f => !hidden.has(f.key))
    .filter(f => !onlyFields || onlyFields.has(f.key));
  if (visibleFields.length === 0) {
    return <p className="text-muted-foreground text-[13px]">This node has no settings.</p>;
  }
  const groups = groupConfigFields(kind, visibleFields);

  // the per-field writer: the debounced host path (functional patches against
  // the latest draft) when provided, the whole-config path otherwise
  const writeField = (f: ContractField, v: unknown, extra?: Record<string, unknown>) =>
    onFieldChange ? onFieldChange(f.key, v, extra) : onConfigChange(writeConfig(config, f.key, v, extra));

  // One renderer for every group; only the placement changes.
  const renderField = (f: ContractField) => {
    // the effects block: a nested { afterApproval, afterSuccess } object
    // with a closed checkbox vocabulary — no plain ConfigField row can
    // express it
    if (f.key === 'effects') {
      return (
        <EffectsConfigFields
          key={f.key}
          kind={kind}
          field={f}
          value={config[f.key]}
          onChange={next => writeField(f, next)}
        />
      );
    }
    if (promptEditorKeys.has(f.key)) {
      // the prompt surface: body + everything in one — declarative
      // prompts have no locked blocks yet (the verify kind's brief does,
      // via its contract's prompt section)
      return (
        <PromptSectionField
          key={f.key}
          field={f}
          value={config[f.key]}
          defaultValue={defaults[f.key]}
          section={promptSection}
          varGroups={f.key === 'response_map' ? httpResponseVarGroups() : varGroups}
          invalidRefs={invalidRefs}
          onBodyChange={(v, extra) => writeField(f, v, extra)}
        />
      );
    }
    return (
      <ConfigFieldRow
        key={f.key}
        field={withSecretRefOptions(f, secretNames)}
        value={config[f.key]}
        defaultValue={defaults[f.key]}
        companionText={companionTextOf(config, f.key, defaults[f.key])}
        decisionSource={decisionSource}
        secrets={isHttp && secretFields.has(f.key) ? (secretNames ?? undefined) : undefined}
        varGroups={
          f.key === 'response_map'
            ? httpResponseVarGroups()
            : freeTextFields.has(f.key) || f.type === 'choices' || f.type === 'map'
              ? varGroups
              : undefined
        }
        invalidRefs={invalidRefs}
        templateId={templateId}
        onChange={(v, extra) => writeField(f, v, extra)}
      />
    );
  };

  if (flat) {
    // the host tab IS the group — no collapsible section wrappers
    return <div className="grid gap-5">{groups.flatMap(group => group.fields.map(renderField))}</div>;
  }

  return (
    <div className="grid">
      {groups.map((group, index) => (
        <ConfigFieldSection
          key={`${kind}:${group.id}`}
          title={group.title}
          defaultOpen={index === 0}
          bleed={bleedSections}
        >
          {group.fields.map(renderField)}
          {group.id === secretsNoticeGroupId && secretsNotice}
        </ConfigFieldSection>
      ))}
    </div>
  );
}
