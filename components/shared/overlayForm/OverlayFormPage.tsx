'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { OverlayFormNav } from './OverlayFormNav';
import type { OverlayFormNavItem } from './types/overlayForm';

/**
 * Full-screen overlay page for forms too large for a modal: a header band
 * (breadcrumb slot, title, status slot such as an "Unsaved changes" pill),
 * a section nav beside a scrollable column of `OverlayFormSection` cards,
 * and a sticky Cancel / submit footer. Scrolling the body drives the nav's
 * active entry; picking a nav entry scrolls its section into view. Mount it
 * only while the form is open (conditional render), like `ConfirmDialog`;
 * it locks body scroll and closes on Escape while mounted.
 */
export function OverlayFormPage({
  title,
  breadcrumb,
  headerStatus,
  navItems,
  cancelLabel = 'Cancel',
  submitLabel,
  submitIcon,
  canSubmit,
  submitting,
  onClose,
  onSubmit,
  children,
}: {
  title: string;
  breadcrumb?: ReactNode;
  headerStatus?: ReactNode;
  navItems: readonly OverlayFormNavItem[];
  cancelLabel?: string;
  submitLabel: string;
  submitIcon?: ReactNode;
  canSubmit: boolean;
  submitting?: boolean;
  onClose: () => void;
  onSubmit: () => void;
  children: ReactNode;
}) {
  const bodyRef = useRef<HTMLDivElement>(null);
  const [activeId, setActiveId] = useState<string | undefined>(navItems[0]?.id);
  const navIds = navItems.map(item => item.id).join(',');

  // Lock the page behind the overlay and close on Escape.
  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !submitting) onClose();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [onClose, submitting]);

  // Scroll-spy: the section crossing the body's middle band becomes active.
  useEffect(() => {
    const root = bodyRef.current;
    if (!root) return;
    const observer = new IntersectionObserver(
      entries => {
        for (const entry of entries) {
          if (entry.isIntersecting) setActiveId(entry.target.id);
        }
      },
      { root, rootMargin: '-45% 0px -50% 0px', threshold: 0 }
    );
    for (const id of navIds.split(',')) {
      if (!id) continue;
      const section = root.querySelector(`#${CSS.escape(id)}`);
      if (section) observer.observe(section);
    }
    return () => observer.disconnect();
  }, [navIds]);

  const onSelectSection = useCallback((id: string) => {
    setActiveId(id);
    document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, []);

  const onFormSubmit = useCallback(
    (event: FormEvent) => {
      event.preventDefault();
      if (canSubmit && !submitting) onSubmit();
    },
    [canSubmit, submitting, onSubmit]
  );

  return (
    <form
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onSubmit={onFormSubmit}
      className="fixed inset-0 z-50 flex flex-col bg-background text-foreground"
    >
      <header className="shrink-0 border-b border-border px-4 py-2.5 sm:px-6">
        <div className="flex items-center justify-between gap-4">
          <div className="flex min-w-0 items-center gap-2">
            {breadcrumb ? (
              <>
                <div className="truncate text-[13px] text-muted-foreground">{breadcrumb}</div>
                <span aria-hidden="true" className="shrink-0 text-muted-foreground/60">
                  /
                </span>
              </>
            ) : null}
            <h1 className="truncate text-[15px] leading-snug font-semibold">{title}</h1>
          </div>
          {headerStatus ? <div className="flex shrink-0 items-center">{headerStatus}</div> : null}
        </div>
      </header>

      <div ref={bodyRef} className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto grid w-full max-w-6xl gap-5 px-4 py-6 sm:px-6 md:grid-cols-[200px_minmax(0,1fr)] md:gap-10">
          {navItems.length ? (
            <OverlayFormNav items={navItems} activeId={activeId} onSelect={onSelectSection} />
          ) : null}
          <div className="grid min-w-0 content-start gap-5">{children}</div>
        </div>
      </div>

      <footer className="shrink-0 border-t border-border px-4 py-3.5 sm:px-6">
        <div className="flex w-full items-center justify-end gap-2">
          <Button type="button" variant="outline" size="lg" disabled={submitting} onClick={onClose}>
            {cancelLabel}
          </Button>
          <Button type="submit" size="lg" disabled={submitting || !canSubmit}>
            {submitting ? <Spinner /> : submitIcon} {submitLabel}
          </Button>
        </div>
      </footer>
    </form>
  );
}
