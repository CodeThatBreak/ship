'use client';
import { RefreshCw, XCircle } from 'lucide-react';
import { GeneralSection } from './GeneralSection';
import { GENERAL_FORM_SECTION_ID } from './constants';
import { useGeneralSectionNav } from './hooks/useGeneralSectionNav';
import { GeneralSettingsSkeleton } from '../components/GeneralSettingsSkeleton';
import { useSettingsPageError } from '../hooks/useSettingsPageError';
import { useSettingsQuery } from '../hooks/useSettingsQuery';
import { OverlayFormNav } from '@/components/shared/overlayForm/OverlayFormNav';
import type { OverlayFormNavItem } from '@/components/shared/overlayForm/types/overlayForm';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';

/** The section rail's entries, in page order — hoisted so their identity is stable. */
const GENERAL_NAV_ITEMS: readonly OverlayFormNavItem[] = [
  { id: GENERAL_FORM_SECTION_ID.STATUS, label: 'Status' },
  { id: GENERAL_FORM_SECTION_ID.EXECUTION, label: 'Agent execution' },
  { id: GENERAL_FORM_SECTION_ID.CUSTOM_NODES, label: 'Custom nodes' },
];

/**
 * Settings → General client island — hydrates the prefetched settings query
 * and owns page-scoped action errors. The body follows the overlay-form
 * design adapted to a route page: a sticky section rail beside the
 * `OverlayFormSection` cards (`GeneralSection`). Fields save immediately,
 * so there is no submit footer and no unsaved-changes state.
 */
export const GeneralSettingsPage = () => {
  const { settings, isPending, isError, errorMessage, refetch } = useSettingsQuery();
  const { actionError, reportError, clearError } = useSettingsPageError();
  const { activeId, onSelectSection } = useGeneralSectionNav(settings !== null && !isPending);

  const bannerError = actionError ?? errorMessage;

  const onError = (message: string | null) => {
    if (message === null) {
      clearError();
      return;
    }
    reportError(message);
  };

  return (
    <div>
      <header className="mb-7">
        <h1 className="text-lg font-semibold tracking-tight m-0">General</h1>
        <p className="text-muted-foreground text-[13px] mt-1 mb-0">
          Execution defaults (harness, mode, model), custom-node secrets and HTTP allowlist.
        </p>
      </header>

      {bannerError && (
        <Alert variant="destructive" className="mb-5 flex items-center gap-2">
          <XCircle size={16} />
          <span className="flex-1">{bannerError}</span>
          {isError && (
            <Button variant="outline" size="sm" onClick={() => void refetch()}>
              <RefreshCw size={12} /> Retry
            </Button>
          )}
        </Alert>
      )}

      {isPending ? (
        <GeneralSettingsSkeleton />
      ) : isError ? null : settings ? (
        <div className="grid gap-5 md:grid-cols-[200px_minmax(0,1fr)] md:gap-10">
          {/* self-start + sticky here (not on the nav): a stretched grid item
              has no room to stick, so the wrapper carries the rail. */}
          <div className="self-start md:sticky md:top-6">
            <OverlayFormNav items={GENERAL_NAV_ITEMS} activeId={activeId} onSelect={onSelectSection} />
          </div>
          <div className="grid min-w-0 content-start gap-5">
            <GeneralSection settings={settings} onError={onError} />
          </div>
        </div>
      ) : (
        <p className="text-muted-foreground text-[13px]">Settings are unavailable right now. Try reloading.</p>
      )}
    </div>
  );
};
