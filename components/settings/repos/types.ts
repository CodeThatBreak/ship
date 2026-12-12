import type { Repo } from '@/components/settings/context';
import { REPOSITORIES_DIALOG_KIND } from './constants';
import type { DetectedPolicy } from './hooks/useDetectedPolicy';

/** Editable shape of the add/edit repo modal form. */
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

/** The add/edit form's live state, owned by `useRepositoriesState` and rendered by the overlay's editor dialog. */
export type RepositoriesEditorState = {
  form: RepoFormState;
  setField: <K extends keyof RepoFormState>(key: K, value: RepoFormState[K]) => void;
  detected: DetectedPolicy | null;
  submitting: boolean;
  canSubmit: boolean;
};
