import { describe, expect, it } from 'vitest';
import { REPO_FORM_SECTION_ID } from '@/components/settings/repos/constants';
import { EMPTY_REPO_FORM } from '@/components/settings/repos/hooks/useRepoForm';
import { diffRepoFormFields, dirtyRepoFormSections } from '@/components/settings/repos/utils/repoFormDirty';

describe('diffRepoFormFields', () => {
  it('returns no fields for an untouched form', () => {
    expect(diffRepoFormFields(EMPTY_REPO_FORM, { ...EMPTY_REPO_FORM }).size).toBe(0);
  });

  it('flags changed fields against the baseline', () => {
    const dirty = diffRepoFormFields(EMPTY_REPO_FORM, { ...EMPTY_REPO_FORM, name: 'api', useWorktrees: false });
    expect([...dirty].sort()).toEqual(['name', 'useWorktrees']);
  });
});

describe('dirtyRepoFormSections', () => {
  it('maps dirty fields to their overlay sections in page order', () => {
    expect(
      dirtyRepoFormSections(diffRepoFormFields(EMPTY_REPO_FORM, { ...EMPTY_REPO_FORM, worktreeTimeoutS: '300' }))
    ).toEqual([REPO_FORM_SECTION_ID.ADVANCED]);
    expect(
      dirtyRepoFormSections(
        diffRepoFormFields(EMPTY_REPO_FORM, { ...EMPTY_REPO_FORM, syncPaths: '.env*', localPath: '~/api' })
      )
    ).toEqual([REPO_FORM_SECTION_ID.REPOSITORY, REPO_FORM_SECTION_ID.ADVANCED]);
  });

  it('returns no sections when nothing is dirty', () => {
    expect(dirtyRepoFormSections(new Set())).toEqual([]);
  });
});
