'use client';
import { Play } from 'lucide-react';
import { Button } from '@/components/ui/button';
import type { LiveTask } from '@/types/tasks';

/** Starts a build for one task; the handler is stable from the container. */
export function BuildTaskButton({ task, onBuild }: { task: LiveTask; onBuild: (task: LiveTask) => void }) {
  return (
    <Button variant="outline" size="xs" onClick={() => onBuild(task)}>
      <Play size={12} /> Build
    </Button>
  );
}
