'use client';
import { useCallback, useEffect, useState } from 'react';
import { GENERAL_FORM_SECTION_ID } from '../constants';

/** The page's section ids, in nav order — hoisted so the spy effect is stable. */
const GENERAL_SECTION_IDS: readonly string[] = [
  GENERAL_FORM_SECTION_ID.STATUS,
  GENERAL_FORM_SECTION_ID.EXECUTION,
  GENERAL_FORM_SECTION_ID.CUSTOM_NODES,
];

/**
 * Scroll-spy for the general settings page's section rail — the page-level
 * counterpart of `OverlayFormPage`'s body spy. The section crossing the
 * viewport's middle band becomes active; picking a nav entry scrolls its
 * section into view. The observer arms only once `ready` (sections are
 * mounted, i.e. settings loaded), so the skeleton phase observes nothing.
 */
export const useGeneralSectionNav = (ready: boolean) => {
  const [activeId, setActiveId] = useState<string>(GENERAL_FORM_SECTION_ID.STATUS);

  useEffect(() => {
    if (!ready) return;
    const observer = new IntersectionObserver(
      entries => {
        for (const entry of entries) {
          if (entry.isIntersecting) setActiveId(entry.target.id);
        }
      },
      { rootMargin: '-45% 0px -50% 0px', threshold: 0 }
    );
    for (const id of GENERAL_SECTION_IDS) {
      const section = document.getElementById(id);
      if (section) observer.observe(section);
    }
    return () => observer.disconnect();
  }, [ready]);

  const onSelectSection = useCallback((id: string) => {
    setActiveId(id);
    document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, []);

  return { activeId, onSelectSection };
};
