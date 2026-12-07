import { useState } from 'react';

/**
 * A local Set-toggle idiom for the collapsible sections (AGENTS.md §2.6:
 * derived during render, no effect-synced state).
 */
export function useOpenSections(): [Set<string>, (id: string) => void] {
  const [openSections, setOpenSections] = useState<Set<string>>(new Set());
  const toggle = (id: string) =>
    setOpenSections(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  return [openSections, toggle];
}
