import type { Repo } from '@/components/settings/context';
import { REPOSITORIES_DIALOG_KIND, type RepoFormSectionId } from './constants';
import type { DetectedPolicy } from './hooks/useDetectedPolicy';

/** Editable shape of the add/edit repo overlay-page form. */
export type RepoFormState = {
  name: string;
  cloudUrl: string;
  localPath: string;
  defaultBranch: string;
  useWorktrees: boolean;
  installCommand: string;
  skipInstall: boolean;
  syncPaths: string;
  sharedDirs: string;
  setupCommand: string;
  worktreeTimeoutS: string;
};

/** Field-level validation failure for the repo form (see `useFormState`). */
export type RepoFormValidationError = {
  fieldKey: 'name' | 'cloudUrl';
  message: string;
};

/** The end-to-end setup probe result (see /api/repos/test-setup). */
export type SetupTestResult = {
  ok: boolean;
  error?: string;
  /** what the real setup did (lifecycle-action strings, in order) */
  actions: string[];
  worktree?: string;
  branch?: string;
  /** set when the post-run cleanup couldn't fully finish */
  cleanup?: string;
  durationMs: number;
};

/** The single dialog currently open (`null` = none). Renders via `RepositoriesOverlay`. */
export type RepositoriesDialogState =
  | {
      kind: typeof REPOSITORIES_DIALOG_KIND.EDITOR;
      /** the stored row being edited — null = an add */
      repo: Repo | null;
    }
  | {
      kind: typeof REPOSITORIES_DIALOG_KIND.DELETE;
      repo: Repo;
      busy: boolean;
    }
  | null;

/** The add/edit form's live state, owned by `useRepositoriesState` and rendered by the overlay page's editor. */
export type RepositoriesEditorState = {
  form: RepoFormState;
  setField: <K extends keyof RepoFormState>(key: K, value: RepoFormState[K]) => void;
  detected: DetectedPolicy | null;
  submitting: boolean;
  canSubmit: boolean;
  /** Any field differs from the loaded/reset baseline ("Unsaved changes"). */
  isDirty: boolean;
  /** Overlay sections containing a dirty field (nav dots), in page order. */
  dirtySections: readonly RepoFormSectionId[];
  /** Last save failure, shown in the overlay (the table error sits behind it). */
  submissionError: string | null;
};
