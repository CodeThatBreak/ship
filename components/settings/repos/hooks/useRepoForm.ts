'use client';
import { useCallback, useMemo, useRef, useState } from 'react';
import type { Repo } from '@/components/settings/context';
import { useFormState, type FormValidationResult } from '@/hooks/useFormState';
import { REPO_DEFAULT_BRANCH } from '../constants';
import type { RepoFormState, RepoFormValidationError } from '../types';
import { diffRepoFormFields } from '../utils/repoFormDirty';
import { isRepoPolicyField, touchedPolicyFromRepo, type RepoPolicyField } from '../utils/repoSavePayload';

export const EMPTY_REPO_FORM: RepoFormState = {
  name: '',
  cloudUrl: '',
  localPath: '',
  defaultBranch: REPO_DEFAULT_BRANCH,
  useWorktrees: true,
  installCommand: '',
  skipInstall: false,
  syncPaths: '',
  sharedDirs: '',
  setupCommand: '',
  worktreeTimeoutS: '',
};

/** Map a stored repo row onto the editable form shape (paths stored verbatim). */
export const formFromRepo = (repo: Repo): RepoFormState => ({
  name: repo.name,
  cloudUrl: repo.cloudUrl,
  localPath: repo.localPath ?? '',
  defaultBranch: repo.defaultBranch || REPO_DEFAULT_BRANCH,
  useWorktrees: Boolean(repo.useWorktrees),
  installCommand: repo.installCommand ?? '',
  skipInstall: Boolean(repo.skipInstall),
  syncPaths: repo.syncPaths ?? '',
  sharedDirs: repo.sharedDirs ?? '',
  setupCommand: repo.setupCommand ?? '',
  worktreeTimeoutS: repo.worktreeTimeoutMs ? String(Math.round(repo.worktreeTimeoutMs / 1000)) : '',
});

/** Name and Cloud URL are required (whitespace-only does not count). */
const validateRepoForm = (values: RepoFormState): FormValidationResult<RepoFormState, RepoFormValidationError> => {
  if (!values.name.trim()) {
    return { ok: false, error: { fieldKey: 'name', message: 'Name is required.' } };
  }
  if (!values.cloudUrl.trim()) {
    return { ok: false, error: { fieldKey: 'cloudUrl', message: 'Cloud URL is required.' } };
  }
  return { ok: true, values };
};

/** What `loadRepo`/`reset` seed the form with — values, touched policy, target row. */
type RepoFormSeed = {
  values: RepoFormState;
  touchedPolicy: Set<RepoPolicyField>;
  editingId: string | null;
};

const EMPTY_SEED: RepoFormSeed = {
  values: EMPTY_REPO_FORM,
  touchedPolicy: new Set(),
  editingId: null,
};

/**
 * Add/edit repo form state over the shared `useFormState` (values, validation,
 * submission lifecycle): `loadRepo`/`reset` replace the seed, and the seed
 * drives `useFormState`'s `initialValues`/`resetKey` — the pattern the flow
 * dialogs use. `setField` keeps its typed signature and additionally tracks
 * touched policy fields (only edits ship in the save payload); `dirtyFields`
 * diffs against the seed baseline. `setField`, `loadRepo` and `reset` are
 * stable so they flow into the overlay page without re-render churn (§2.5).
 */
export const useRepoForm = ({
  onSave,
  onSaved,
}: {
  /** Persist the draft; reject to surface `submissionError` and stay open. */
  onSave: (
    values: RepoFormState,
    touchedPolicy: ReadonlySet<RepoPolicyField>,
    editingId: string | null
  ) => Promise<void>;
  /** Called after a successful save (the owner closes the editor). */
  onSaved: () => void;
}) => {
  const [seed, setSeed] = useState<RepoFormSeed>(EMPTY_SEED);
  const resetKey = useMemo(
    () => JSON.stringify({ values: seed.values, touched: [...seed.touchedPolicy].sort(), id: seed.editingId }),
    [seed]
  );

  // Touched policy reseeds with the form (same render-phase pattern
  // `useFormState` uses for values); the ref gives the submit callback the
  // latest set without re-creating `setField`.
  const [touchedPolicy, setTouchedPolicy] = useState<Set<RepoPolicyField>>(seed.touchedPolicy);
  const touchedPolicyRef = useRef(seed.touchedPolicy);
  const [activeResetKey, setActiveResetKey] = useState(resetKey);
  if (!Object.is(activeResetKey, resetKey)) {
    setActiveResetKey(resetKey);
    touchedPolicyRef.current = seed.touchedPolicy;
    setTouchedPolicy(seed.touchedPolicy);
  }

  const submitRepo = useCallback(
    async (values: RepoFormState) => {
      await onSave(values, touchedPolicyRef.current, seed.editingId);
      onSaved();
    },
    [onSave, onSaved, seed.editingId]
  );

  const { values, validation, submissionError, isSubmitting, setValue, submit } = useFormState<
    RepoFormState,
    RepoFormValidationError
  >({
    initialValues: seed.values,
    resetKey,
    validate: validateRepoForm,
    onSubmit: submitRepo,
  });

  const setField = useCallback(
    <K extends keyof RepoFormState>(key: K, value: RepoFormState[K]) => {
      setValue(key, value);
      if (isRepoPolicyField(key)) {
        const next = new Set(touchedPolicyRef.current);
        next.add(key);
        touchedPolicyRef.current = next;
        setTouchedPolicy(next);
      }
    },
    [setValue]
  );

  const loadRepo = useCallback((repo: Repo) => {
    setSeed({
      values: formFromRepo(repo),
      touchedPolicy: touchedPolicyFromRepo(repo),
      editingId: repo.id,
    });
  }, []);

  const reset = useCallback(() => {
    setSeed(EMPTY_SEED);
  }, []);

  const dirtyFields = useMemo(() => diffRepoFormFields(seed.values, values), [seed.values, values]);

  return {
    state: values,
    touchedPolicy,
    dirtyFields,
    setField,
    loadRepo,
    reset,
    submit,
    submitting: isSubmitting,
    canSubmit: validation.ok,
    submissionError,
  };
};
