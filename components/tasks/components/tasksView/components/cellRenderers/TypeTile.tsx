'use client';
import type { LucideIcon } from 'lucide-react';
import { cn } from '@/lib/utils';

/**
 * The solid-tile glyph from the task-badges design reference: a 14px rounded
 * square in the type's solid tone (`bg-*-600`) carrying the white Lucide
 * glyph at 10px. Radius is pinned to 3px — the design's `rounded-sm` on its
 * own scale; the app theme's `rounded-sm` token is 6px, which would pill the
 * tile.
 */
export const TypeTile = ({ tileClassName, tileIcon: TileIcon }: { tileClassName: string; tileIcon: LucideIcon }) => (
  <span
    aria-hidden="true"
    className={cn('flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-[3px] text-white', tileClassName)}
  >
    <TileIcon size={10} strokeWidth={2.5} />
  </span>
);
