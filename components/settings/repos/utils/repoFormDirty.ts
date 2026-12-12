import { REPO_FORM_SECTION_ID, type RepoFormSectionId } from '../constants';
import type { RepoFormState } from '../types';

/** Form fields grouped by the overlay page section that renders them. */
export const REPO_FORM_SECTION_FIELDS = {
  [REPO_FORM_SECTION_ID.REPOSITORY]: ['name', 'defaultBranch', 'cloudUrl', 'localPath'],
  [REPO_FORM_SECTION_ID.ENVIRONMENT]: ['useWorktrees', 'installCommand', 'skipInstall', 'setupCommand'],
  [REPO_FORM_SECTION_ID.ADVANCED]: ['syncPaths', 'sharedDirs', 'worktreeTimeoutS'],
} as const satisfies Record<RepoFormSectionId, readonly (keyof RepoFormState)[]>;

/** Fields whose value differs between the loaded/reset baseline and now. */
export const diffRepoFormFields = (
  baseline: RepoFormState,
  current: RepoFormState
): ReadonlySet<keyof RepoFormState> => {
  const dirty = new Set<keyof RepoFormState>();
  for (const key of Object.keys(current) as (keyof RepoFormState)[]) {
    if (baseline[key] !== current[key]) dirty.add(key);
  }
  return dirty;
};

/** Sections containing at least one dirty field, in page order. */
export const dirtyRepoFormSections = (
  dirtyFields: ReadonlySet<keyof RepoFormState>
): readonly RepoFormSectionId[] =>
  (Object.entries(REPO_FORM_SECTION_FIELDS) as [RepoFormSectionId, readonly (keyof RepoFormState)[]][])
    .filter(([, fields]) => fields.some(field => dirtyFields.has(field)))
    .map(([sectionId]) => sectionId);
