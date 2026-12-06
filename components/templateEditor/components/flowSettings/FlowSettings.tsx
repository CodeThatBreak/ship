/**
 * The flow-settings drawer body (Phase 6 grouping, F2): template meta, then
 * the collapsible sections (the Config tab's ConfigFieldSection groups) —
 * the declared task context, "When flows start", the delivery filter and
 * the webhook hook details. Manual starts (the task picker) and webhook
 * deliveries are built-in levers for every flow, so the declared trigger
 * only toggles the optional Schedule (interval + bound repo).
 *
 * Decomposed per AGENTS.md §2.2: the meta fields + composition stay here;
 * each section owns its collapsible wrapper in its own component.
 */
"use client";
import { Lock } from "lucide-react";
import { TextField } from '../../../ui/formFields/TextField';
import { TextAreaField } from '../../../ui/formFields/TextAreaField';
import { TaskContextSection } from '../configurator/components/prompt/components/TaskContextSection';
import { FlowSettingsSchedule } from './FlowSettingsSchedule';
import { FlowSettingsFilter } from './FlowSettingsFilter';
import { FlowSettingsWebhook } from './FlowSettingsWebhook';
import type { TaskProviderInfo } from '../../types';

/** A registered repo (GET /repos list slice) — the Bound-repo picker's option. */
export type RepoOption = {
  id: string;
  name: string;
  localPath: string | null;
};

/** An inbound hook — the template's always-provisioned webhook endpoint. */
export type FlowSettingsHook = { id: string; secret: string } | null;

/** The slice of the template draft this drawer edits. */
export type FlowSettingsDraft = {
  template: {
    name: string;
    description: string | null;
    /** the flow trigger ({ type, task_type, repo_id, filter, … }) */
    trigger: Record<string, unknown>;
  };
};

export function FlowSettingsBody({
  draft,
  readonly,
  hook,
  providers,
  repos,
  providersPending = false,
  providersError = null,
  onRetryProviders,
  reposPending = false,
  reposError = null,
  onRetryRepos,
  templateId,
  onChange,
}: {
  draft: FlowSettingsDraft;
  readonly: boolean;
  hook: FlowSettingsHook;
  providers: TaskProviderInfo[];
  repos: RepoOption[];
  providersPending?: boolean;
  providersError?: string | null;
  onRetryProviders?: () => void;
  reposPending?: boolean;
  reposError?: string | null;
  onRetryRepos?: () => void;
  /** the owning template's id (Phase 5) — the filter's live preview */
  templateId: string;
  onChange: (t: Partial<FlowSettingsDraft["template"]>) => void;
}) {
  const trigger = draft.template.trigger ?? {};
  const setTrigger = (patch: Record<string, unknown>) =>
    onChange({ trigger: { ...trigger, ...patch } });
  /** the declared trigger only carries the schedule — manual starts and
   *  webhook deliveries are always available, no picker for them */
  const scheduled = String(trigger.type ?? "manual") === "schedule";
  const scheduledOn = () => setTrigger({ type: scheduled ? "manual" : "schedule" });
  /** the bound repo row — SelectValue's label is computed from it, and the
   *  copy action's sample payload seeds its reserved `repo` key from it */
  const triggerRepoId =
    typeof trigger.repo_id === "string" ? trigger.repo_id : "";
  const boundRepo = repos.find((r) => r.id === triggerRepoId) ?? null;
  // the declared task type (Phase 3): which task type the template's flows run
  // on. Absent → the first registered provider (matching the store's parse
  // rule); its fields become the {{task.*}} vocabulary the sections below
  // advertise.
  const taskType = String(trigger.task_type ?? providers[0]?.kind ?? "");
  return (
    <div className="grid px-5 py-4">
      <div className="grid gap-3 pb-5">
        <TextField
          id="flow-template-name"
          label="Template name"
          value={draft.template.name}
          disabled={readonly}
          onChange={(name) => onChange({ name })}
        />
        <TextAreaField
          id="flow-template-description"
          label="Description"
          value={draft.template.description ?? ""}
          rows={2}
          disabled={readonly}
          onChange={(description) => onChange({ description: description || null })}
          inputClassName="bg-card text-foreground border-border text-[13px] px-3 py-2 resize-y"
        />
      </div>

      {/* ── Collapsible sections: flush groups, edge-to-edge headers ── */}
      <div className="grid">
        {/* Task context (Phase 3): the declared task type + its fields */}
        <TaskContextSection
          providers={providers}
          taskType={taskType}
          readonly={readonly}
          pending={providersPending}
          error={providersError}
          onRetry={onRetryProviders}
          onPick={(v) => setTrigger({ task_type: v || undefined })}
        />

        {/* When flows start (Phase 6 grouping): built-in levers + schedule */}
        <FlowSettingsSchedule
          scheduled={scheduled}
          intervalMin={
            typeof trigger.interval_min === "number" && trigger.interval_min > 0
              ? trigger.interval_min
              : undefined
          }
          repos={repos}
          boundRepo={boundRepo}
          readonly={readonly}
          reposPending={reposPending}
          reposError={reposError}
          onRetryRepos={onRetryRepos}
          onToggleScheduled={scheduledOn}
          onIntervalChange={(intervalMin) => setTrigger({ interval_min: intervalMin })}
          onRepoChange={(repoId) => setTrigger({ repo_id: repoId })}
        />

        {/* Delivery filter: which webhook deliveries start a flow */}
        <FlowSettingsFilter
          filter={typeof trigger.filter === "string" ? trigger.filter : null}
          templateId={templateId}
          readonly={readonly}
          onFilterChange={(raw) => setTrigger({ filter: raw || undefined })}
        />

        {/* Webhook: the template's always-provisioned hook endpoint */}
        <FlowSettingsWebhook hook={hook} />
      </div>

      {readonly && (
        <p className="text-[11.5px] text-muted-foreground m-0 pt-4 flex items-start gap-1.5">
          <Lock size={12} className="mt-0.5 shrink-0" />
          Built-in templates are read-only. Use the gallery&apos;s duplicate
          action to make an editable copy.
        </p>
      )}
    </div>
  );
}
