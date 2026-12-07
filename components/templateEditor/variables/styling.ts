import type { VarGroupId } from './types';

/**
 * Color coding of the inline refs (Phase 3): `{{input.*}}` blue (logical —
 * survives re-mapping), `{{nodes.*}}` violet (physical — wiring-dependent),
 * other roots neutral. Takes the inner ref (no braces).
 */
export function refColorClass(ref: string): string {
  const root = ref.trim().split('.')[0];
  if (root === 'input') return 'prompt-var-input';
  if (root === 'nodes') return 'prompt-var-nodes';
  return 'prompt-var-other';
}

/** The popover's accent for a group's refs — matches the inline color coding. */
export function varGroupAccent(id: VarGroupId): string {
  switch (id) {
    case 'inputs':
      return 'text-blue-400';
    case 'upstream':
      return 'text-violet-400';
    default:
      return 'text-muted-foreground';
  }
}
