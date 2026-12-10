'use client';
import { TASK_TYPE_ICONS } from '../constants/taskTypeIcons';
import { taskTypeTileVariants } from '../constants/taskTypeVariants';
import type { CanonicalTaskIssueType } from '@/constants/taskCanonical';

/**
 * The solid-tile glyph from the task-badges design reference: a 14px rounded
 * square in the type's solid tone carrying the white Lucide glyph at 10px.
 */
export const TaskTypeTile = ({ type }: { type: CanonicalTaskIssueType }) => {
  const TileIcon = TASK_TYPE_ICONS[type];
  return (
    <span aria-hidden="true" className={taskTypeTileVariants({ type })}>
      <TileIcon size={10} strokeWidth={2.5} />
    </span>
  );
};