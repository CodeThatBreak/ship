import { Loader2, Play } from 'lucide-react';
import { Button } from '@/components/ui/button';
import type { BuildModalFooterProps } from '../types/buildModalComponents';

export function BuildModalFooter({ onCancel, onStartBuild, canStartBuild, isPending }: BuildModalFooterProps) {
  return (
    <>
      <Button variant="ghost" onClick={onCancel}>
        Cancel
      </Button>
      <Button onClick={onStartBuild} disabled={!canStartBuild || isPending}>
        {isPending ? (
          <>
            <Loader2 size={13} className="animate-spin" /> Starting…
          </>
        ) : (
          <>
            <Play size={13} /> Start build
          </>
        )}
      </Button>
    </>
  );
}
