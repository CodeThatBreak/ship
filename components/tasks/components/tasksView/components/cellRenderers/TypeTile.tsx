'use client';
import type { LucideIcon } from 'lucide-react';
import { TASK_TILE_GLYPH_CLASS } from '../../../../constants/tasks';
import { cn } from '@/lib/utils';

/**
 * The solid-tone rounded-square tile with a white glyph that leads every
 * issue-type tag (soft pills design).
 */
export const TypeTile = ({ tileClassName, tileIcon: TileIcon }: { tileClassName: string; tileIcon: LucideIcon }) => (
  <span
    aria-hidden="true"
    className={cn('inline-flex size-3.5 shrink-0 items-center justify-center rounded-[3px]', tileClassName)}
  >
    <TileIcon className={cn('size-2.5', TASK_TILE_GLYPH_CLASS)} />
  </span>
);