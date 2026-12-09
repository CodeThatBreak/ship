'use client';
import { CircleFadingPlay } from 'lucide-react';
import { Button } from '@/components/ui/button';
import type { LiveTask } from '@/types/tasks';

/** Starts a build for one task; the handler is stable from the container. */
export function BuildTaskButton({ task, onBuild }: { task: LiveTask; onBuild: (task: LiveTask) => void }) {
  return (
    <Button size="icon-sm" onClick={() => onBuild(task)}>
      <CircleFadingPlay size={12} />
    </Button>
  );
}
