import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

/**
 * Visual variants of the soft pill. `tinted` carries the caller's exact fill
 * and ink; `dashed` adds the dashed border (its color comes from the caller,
 * as in the design's unknown status); `outline` is a neutral bordered chip.
 */
const SOFT_PILL_VARIANTS = {
  tinted: '',
  outline: 'border border-current/30 bg-transparent',
  dashed: 'border border-dashed',
} as const;

export type SoftPillVariant = keyof typeof SOFT_PILL_VARIANTS;

/**
 * Pill anatomy per shape, from the task-badges design reference: status and
 * priority are full-radius pills (`px-2.5 py-0.5`); issue-type tags are
 * 6px-radius (`py-0.5 pl-1.5 pr-2` — the reference's `rounded-md` on the
 * default scale; the app theme's `rounded-md` token is 8px, hence pinned).
 * Both sit on the reference's `text-xs font-semibold` label with a 6px gap.
 */
const SOFT_PILL_SHAPES = {
  pill: 'rounded-full px-2.5 py-0.5',
  tag: 'rounded-[6px] py-0.5 pr-2 pl-1.5',
} as const;

export type SoftPillShape = keyof typeof SOFT_PILL_SHAPES;

type SoftPillProps = {
  /** visual treatment — tinted fill, outline, or dashed outline */
  variant?: SoftPillVariant;
  /**
   * Whether the fill renders. `false` drops the background to transparent
   * (overriding the caller's tone fill) so only text, glyph and border show.
   */
  filled?: boolean;
  /** corner language — full pill (status, priority) or rounded tag (issue type) */
  shape?: SoftPillShape;
  /** tone classes (the design's exact fill/ink hexes) from the caller's palette */
  className?: string;
  /** leading slot — a glyph, tile, or meter rendered before the label */
  leading?: ReactNode;
  /** tooltip text (typically the classification the tone encodes) */
  title?: string;
  children: ReactNode;
};

/**
 * Soft pill — the shared badge primitive for metadata chips (status, priority,
 * type, …). Owns the pill recipe (12px/16px semibold label, 6px gap, design
 * padding/radii); callers supply only the exact tone classes, the leading
 * glyph and the label.
 */
export const SoftPill = ({
  variant = 'tinted',
  filled = true,
  shape = 'pill',
  className,
  leading,
  title,
  children,
}: SoftPillProps) => (
  <span
    title={title}
    className={cn(
      'inline-flex w-fit shrink-0 items-center gap-1.5 text-xs font-semibold whitespace-nowrap',
      SOFT_PILL_VARIANTS[variant],
      SOFT_PILL_SHAPES[shape],
      className,
      filled ? undefined : 'bg-transparent'
    )}
  >
    {leading}
    {children}
  </span>
);
