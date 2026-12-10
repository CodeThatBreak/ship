'use client';
import { Badge } from '@/components/ui/badge';
import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

/**
 * Visual variants of the soft pill. `tinted` keeps the caller's tone fill;
 * `outline` and `dashed` paint the neutral background so the tone classes
 * only need to carry text color (the `border-current` recipe tints the
 * border with the text color automatically).
 */
const SOFT_PILL_VARIANTS = {
  tinted: '',
  outline: 'bg-background',
  dashed: 'bg-background border-dashed',
} as const;

export type SoftPillVariant = keyof typeof SOFT_PILL_VARIANTS;

type SoftPillProps = {
  /** visual treatment — tinted fill, outline, or dashed outline */
  variant?: SoftPillVariant;
  /** tone classes (fill/text or text-only for outline variants) from the caller's palette */
  className?: string;
  /** leading slot — an icon, a tile, or any small node rendered before the label */
  leading?: ReactNode;
  /** tooltip text (typically the classification the tone encodes) */
  title?: string;
  children: ReactNode;
};

/**
 * Soft pill — the shared badge primitive for metadata chips (status, priority,
 * type, …). Owns the pill recipe (shape, gap, text size, subtle current-color
 * border); callers supply only the tone classes, the leading slot and the
 * label, so every consumer family stays visually consistent without sharing
 * domain vocabulary.
 */
export const SoftPill = ({ variant = 'tinted', className, leading, title, children }: SoftPillProps) => (
  <Badge variant="outline" title={title} className={cn('gap-1.5 border-current/15 text-[11px] font-medium', SOFT_PILL_VARIANTS[variant], className)}>
    {leading}
    {children}
  </Badge>
);