import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

/**
 * One card section of an `OverlayFormPage`: a titled panel (optional
 * description and header slot, e.g. a detection badge) holding a vertical
 * stack of form fields. The `id` is what the page's nav scrolls to.
 */
export function OverlayFormSection({
  id,
  title,
  description,
  headerSuffix,
  className,
  children,
}: {
  id: string;
  title: string;
  description?: ReactNode;
  headerSuffix?: ReactNode;
  className?: string;
  children: ReactNode;
}) {
  return (
    <section
      id={id}
      className={cn('scroll-mt-6 rounded-xl border border-border bg-card p-5 sm:p-6', className)}
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-[15px] font-semibold">{title}</h2>
          {description ? <p className="mt-1 text-sm text-muted-foreground">{description}</p> : null}
        </div>
        {headerSuffix}
      </div>
      <div className="mt-5 grid gap-5">{children}</div>
    </section>
  );
}
