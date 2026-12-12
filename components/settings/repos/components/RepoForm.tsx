'use client';
import { ErrorMessage } from '@/components/shared/ErrorMessage';
import { SoftPill } from '@/components/shared/pill/SoftPill';
import { OverlayFormSection } from '@/components/shared/overlayForm/OverlayFormSection';
import { NumberField } from '@/components/ui/formFields/NumberField';
import { SwitchField } from '@/components/ui/formFields/SwitchField';
import { TextAreaField } from '@/components/ui/formFields/TextAreaField';
import { TextField } from '@/components/ui/formFields/TextField';
import { InstallModeField } from './InstallModeField';
import { SetupTestPanel } from './SetupTestPanel';
import { REPO_FORM_SECTION_ID } from '../constants';
import type { DetectedPolicy } from '../hooks/useDetectedPolicy';
import type { RepoFormState } from '../types';

const DEFAULT_SYNC_PLACEHOLDER = '.env*\n*.rc';
const DEFAULT_SHARED_PLACEHOLDER = 'node_modules/.cache\n.turbo';
const MONO_INPUT = 'font-mono text-[12px]';
const NO_LOCAL_CHECKOUT = 'no local checkout';

/**
 * The add/edit repo body: three overlay sections (Repository, Environment,
 * Advanced) built from the shared `formFields` components. Auto-detected
 * policy is shown as placeholders, help text and the detection badge only —
 * never copied into form state (see /api/repos/detect).
 */
export const RepoForm = ({
  form,
  setField,
  detected,
  submissionError,
}: {
  form: RepoFormState;
  setField: <K extends keyof RepoFormState>(key: K, value: RepoFormState[K]) => void;
  detected?: DetectedPolicy | null;
  submissionError?: string | null;
}) => {
  const detectedSource =
    detected?.source && detected.source !== NO_LOCAL_CHECKOUT ? detected.source : null;

  return (
    <>
      {submissionError ? <ErrorMessage title="Couldn't save repo" message={submissionError} /> : null}
      <OverlayFormSection
        id={REPO_FORM_SECTION_ID.REPOSITORY}
        title="Repository"
        description="Shown wherever flows pick a repo."
      >
        <div className="grid gap-5 sm:grid-cols-2">
          <TextField
            id="repo-name"
            label="Name"
            required
            description="Shown wherever flows pick a repo."
            placeholder="payments-api"
            value={form.name}
            onChange={value => setField('name', value)}
          />
          <TextField
            id="repo-default-branch"
            label="Default branch"
            description="Branch worktrees start from."
            placeholder="main"
            value={form.defaultBranch}
            onChange={value => setField('defaultBranch', value)}
          />
        </div>
        <TextField
          id="repo-cloud-url"
          label="Cloud URL"
          required
          description="Git clone URL used for cloud-mode runs."
          placeholder="https://gitlab.company.com/group/repo"
          value={form.cloudUrl}
          onChange={value => setField('cloudUrl', value)}
        />
        <TextField
          id="repo-local-path"
          label="Local path"
          description="Optional existing checkout for local runs. Must be a git repo."
          placeholder="~/work/repo"
          inputClassName={MONO_INPUT}
          value={form.localPath}
          onChange={value => setField('localPath', value)}
        />
      </OverlayFormSection>

      <OverlayFormSection
        id={REPO_FORM_SECTION_ID.ENVIRONMENT}
        title="Environment"
        description="How local runs set up a checkout."
        headerSuffix={
          detectedSource ? (
            <SoftPill variant="outline" filled={false} className="text-muted-foreground">
              {detectedSource} detected
            </SoftPill>
          ) : undefined
        }
      >
        <SwitchField
          id="repo-use-worktrees"
          label="Use worktrees"
          description="Run each local flow in its own worktree so flows can run in parallel."
          value={form.useWorktrees}
          onChange={value => setField('useWorktrees', value)}
        />
        <InstallModeField
          skipInstall={form.skipInstall}
          installCommand={form.installCommand}
          detectedCommand={detected?.installCommand}
          detectedSource={detectedSource}
          onSkipInstallChange={value => setField('skipInstall', value)}
          onInstallCommandChange={value => setField('installCommand', value)}
        />
        <TextAreaField
          id="repo-setup-command"
          label="Setup command"
          description="Runs last in a new worktree, after install and sync."
          placeholder="make bootstrap"
          rows={1}
          inputClassName={MONO_INPUT}
          value={form.setupCommand}
          onChange={value => setField('setupCommand', value)}
        />
        <SetupTestPanel form={form} />
      </OverlayFormSection>

      <OverlayFormSection
        id={REPO_FORM_SECTION_ID.ADVANCED}
        title="Advanced"
        description="Worktree sync, links, and timeouts. Leave policy fields empty to use auto-detection."
      >
        <TextAreaField
          id="repo-sync-paths"
          label="Sync paths"
          description="Globs copied from the checkout into each worktree, one per line. Leave unset for defaults; clear a set value to disable."
          placeholder={detected?.syncPaths?.trim() || DEFAULT_SYNC_PLACEHOLDER}
          rows={3}
          inputClassName={MONO_INPUT}
          value={form.syncPaths}
          onChange={value => setField('syncPaths', value)}
        />
        <TextAreaField
          id="repo-shared-dirs"
          label="Symlinks"
          description="Directories symlinked into each worktree instead of copied, to cache them."
          placeholder={detected?.sharedDirs?.trim() || DEFAULT_SHARED_PLACEHOLDER}
          rows={3}
          inputClassName={MONO_INPUT}
          value={form.sharedDirs}
          onChange={value => setField('sharedDirs', value)}
        />
        <NumberField
          id="repo-worktree-timeout"
          label="Worktree timeout (seconds)"
          description="Time allowed to create the worktree checkout. Raise this for very large repos. The default is 120s and a timeout fails the node."
          placeholder="120"
          min={1}
          value={form.worktreeTimeoutS}
          onChange={value => setField('worktreeTimeoutS', value)}
        />
      </OverlayFormSection>
    </>
  );
};
