'use client';
import { useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { ConfigFieldSection } from '../configurator/components/fields/components/ConfigFieldSection';
import { Field, FieldDescription, FieldLabel } from '../../../ui/field';
import { Button } from '../../../ui/button';
import { Skeleton } from '../../../ui/skeleton';
import { NumberField } from '../../../ui/formFields/NumberField';
import { SelectField } from '../../../ui/formFields/SelectField';
import { SwitchField } from '../../../ui/formFields/SwitchField';
import type { RepoOption } from './FlowSettings';

const NO_REPO_BOUND_LABEL = 'no repo bound';
const NO_REPOS_LABEL = 'no repos imported yet';
const INTERVAL_ERROR = 'Enter a positive number of minutes';
const BOUND_REPO_LABEL = 'Bound repo';
/** The bound-repo hint, the field description in every repos-loading state. */
const BOUND_REPO_HINT = (
  <>
    Fires attach this repo. A webhook delivery can point at another registered repo instead, pass{' '}
    <code className="font-mono">repo</code> in its payload.
  </>
);

export const FlowSettingsSchedule = ({
  scheduled,
  intervalMin,
  repos,
  boundRepo,
  readonly,
  reposPending = false,
  reposError = null,
  onRetryRepos,
  onToggleScheduled,
  onIntervalChange,
  onRepoChange,
}: {
  scheduled: boolean;
  intervalMin: number | undefined;
  repos: RepoOption[];
  boundRepo: RepoOption | null;
  readonly: boolean;
  reposPending?: boolean;
  reposError?: string | null;
  onRetryRepos?: () => void;
  onToggleScheduled: () => void;
  onIntervalChange: (minutes: number | undefined) => void;
  onRepoChange: (repoId: string) => void;
}) => {
  const [intervalText, setIntervalText] = useState(() =>
    intervalMin != null && intervalMin > 0 ? String(intervalMin) : ''
  );
  const [intervalErr, setIntervalErr] = useState<string | null>(null);

  /** Valid text commits immediately; invalid text flags the error and keeps
   *  the last committed interval in the draft. */
  const commitInterval = (raw: string) => {
    const n = Number(raw.trim());
    if (!raw.trim() || !Number.isFinite(n) || n <= 0) {
      setIntervalErr(INTERVAL_ERROR);
      return;
    }
    if (intervalErr) setIntervalErr(null);
    onIntervalChange(n);
  };

  return (
    <ConfigFieldSection title="When flows start" defaultOpen bleed>
      <SwitchField
        id="flow-schedule"
        label="Schedule"
        size="sm"
        disabled={readonly}
        value={scheduled}
        onChange={onToggleScheduled}
        description="Flows also start on demand, from the task picker or a webhook delivery. When on, one extra flow is auto-created from the bound repo below every interval."
      />
      {scheduled && (
        <>
          <NumberField
            id="flow-interval"
            label="Interval (minutes)"
            value={intervalText}
            min={1}
            disabled={readonly}
            error={intervalErr ?? undefined}
            onChange={raw => {
              setIntervalText(raw);
              commitInterval(raw);
            }}
          />
          {!reposPending && !reposError && repos.length > 0 ? (
            <SelectField
              id="flow-bound-repo"
              label={BOUND_REPO_LABEL}
              value={boundRepo?.id ?? ''}
              disabled={readonly}
              options={repos.map(r => ({
                value: r.id,
                label: `${r.name}${r.localPath ? ' (local)' : ''}`,
              }))}
              onValueChange={onRepoChange}
              placeholder={NO_REPO_BOUND_LABEL}
              triggerClassName="w-full rounded-lg border-border bg-card"
              description={BOUND_REPO_HINT}
            />
          ) : (
            <Field>
              <FieldLabel htmlFor="flow-bound-repo">{BOUND_REPO_LABEL}</FieldLabel>
              {reposPending ? (
                <Skeleton className="h-9 w-full rounded-lg" />
              ) : reposError ? (
                <p className="text-[12px] text-destructive m-0 flex items-center gap-2">
                  {reposError}
                  {onRetryRepos && (
                    <Button variant="outline" size="xs" onClick={() => void onRetryRepos()}>
                      <RefreshCw size={12} /> Retry
                    </Button>
                  )}
                </p>
              ) : (
                <div
                  className="flex items-center h-9 rounded-lg border border-dashed border-border bg-muted/30 px-3 text-[12.5px] text-muted-foreground"
                  aria-disabled
                >
                  {NO_REPOS_LABEL}
                </div>
              )}
              <FieldDescription>{BOUND_REPO_HINT}</FieldDescription>
            </Field>
          )}
        </>
      )}
    </ConfigFieldSection>
  );
};
