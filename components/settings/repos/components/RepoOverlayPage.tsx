'use client';
import { useMemo } from 'react';
import { OverlayFormPage } from '@/components/shared/overlayForm/OverlayFormPage';
import type { OverlayFormNavItem } from '@/components/shared/overlayForm/types/overlayForm';
import { SoftPill } from '@/components/shared/pill/SoftPill';
import { REPO_FORM_SECTION_ID, REPO_OVERLAY_TITLE } from '../constants';
import type { RepositoriesEditorState } from '../types';
import { RepoForm } from './RepoForm';

/**
 * Full-page overlay chrome for the add/edit repo form (replaces the old
 * modal): breadcrumb + title header with an "Unsaved changes" pill, the
 * Repository / Environment / Advanced section nav (dirty dots), and the
 * shared overlay-form footer.
 */
export const RepoOverlayPage = ({
  repoName,
  editor,
  onClose,
  onSubmit,
}: {
  repoName: string | null;
  editor: RepositoriesEditorState;
  onClose: () => void;
  onSubmit: () => void;
}) => {
  const navItems = useMemo<readonly OverlayFormNavItem[]>(
    () => [
      {
        id: REPO_FORM_SECTION_ID.REPOSITORY,
        label: 'Repository',
        dirty: editor.dirtySections.includes(REPO_FORM_SECTION_ID.REPOSITORY),
      },
      {
        id: REPO_FORM_SECTION_ID.ENVIRONMENT,
        label: 'Environment',
        dirty: editor.dirtySections.includes(REPO_FORM_SECTION_ID.ENVIRONMENT),
      },
      {
        id: REPO_FORM_SECTION_ID.ADVANCED,
        label: 'Advanced',
        dirty: editor.dirtySections.includes(REPO_FORM_SECTION_ID.ADVANCED),
      },
    ],
    [editor.dirtySections]
  );

  return (
    <OverlayFormPage
      title={repoName ? REPO_OVERLAY_TITLE.EDIT : REPO_OVERLAY_TITLE.ADD}
      breadcrumb={
        <>
          <button
            type="button"
            onClick={onClose}
            className="cursor-pointer underline-offset-2 transition-colors hover:text-foreground hover:underline"
          >
            Repositories
          </button>
          <span aria-hidden="true"> / </span>
          <span>{repoName ?? 'New repository'}</span>
        </>
      }
      headerStatus={
        editor.isDirty ? (
          <SoftPill variant="outline" filled={false} className="border-amber-500/50 text-amber-600 dark:text-amber-400">
            Unsaved changes
          </SoftPill>
        ) : undefined
      }
      navItems={navItems}
      submitLabel={repoName ? 'Save changes' : 'Add repo'}
      canSubmit={editor.canSubmit}
      submitting={editor.submitting}
      onClose={onClose}
      onSubmit={onSubmit}
    >
      <RepoForm
        form={editor.form}
        setField={editor.setField}
        detected={editor.detected}
        submissionError={editor.submissionError}
      />
    </OverlayFormPage>
  );
};
