'use client';

import { SkipForward } from 'lucide-react';

/** A non-taken gate has no result to interpret and no valid run actions. */
export function PipelineSkippedState() {
  return (
    <section className="flex flex-1 flex-col items-center justify-center px-5 py-10 text-center">
      <div className="mb-4 flex size-11 items-center justify-center rounded-full border border-border bg-muted text-muted-foreground">
        <SkipForward size={20} />
      </div>
      <h3 className="m-0 text-[15px] font-semibold text-foreground">CI gate skipped</h3>
      <p className="m-0 mt-2 max-w-[380px] text-[13px] leading-relaxed text-muted-foreground">
        This flow did not use the CI gate for this branch. No pipeline result or run actions apply.
      </p>
    </section>
  );
}
