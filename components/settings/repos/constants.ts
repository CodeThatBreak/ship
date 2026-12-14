// ── Repositories settings feature constants (AGENTS.md §1.6) ────────────────

/** Branch used when a repo doesn't specify one — matches the API default. */
export const REPO_DEFAULT_BRANCH = 'main';

/** Card badge copy for the local-checkout state. */
export const REPO_BADGE = {
  LOCAL_READY: 'local-ready',
  LOCAL_MISSING: 'path missing',
} as const;

/** Which dialog the repositories overlay shows (see `RepositoriesDialogState`). */
export const REPOSITORIES_DIALOG_KIND = {
  EDITOR: 'editor',
  DELETE: 'delete',
} as const;

/** Page titles for the add / edit overlay forms. */
export const REPO_OVERLAY_TITLE = {
  ADD: 'New repository',
  EDIT: 'Repository settings',
} as const;

/** Section ids of the repo overlay page — nav targets and dirty tracking. */
export const REPO_FORM_SECTION_ID = {
  REPOSITORY: 'repository',
  ENVIRONMENT: 'environment',
  ADVANCED: 'advanced',
} as const;

export type RepoFormSectionId = (typeof REPO_FORM_SECTION_ID)[keyof typeof REPO_FORM_SECTION_ID];
