'use client';
import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { SoftPill } from '@/components/shared/pill/SoftPill';
import { useTestSetup } from '../hooks/useTestSetup';
import type { RepoFormState } from '../types';

/**
 * Probe the form's current worktree setup END-TO-END ("Test setup" button):
 * a real throwaway worktree is created, the full setup pipeline (config sync,
 * warm caches, dep strategy, setup command) actually runs in it, and the
 * worktree is removed again. This can take minutes on the first run (deps are
 * really installed) — every step streams into the terminal panel below the
 * button as it happens, timestamped from the probe's start. Disabled until a
 * local path is filled in; a failing probe keeps the step list visible — it
 * is the evidence.
 */
export function SetupTestPanel({ form }: { form: RepoFormState }) {
  const { isPending, isError, error, data, mutate } = useTestSetup();
  // live progress: each streamed step line, stamped from the probe's start
  const [steps, setSteps] = useState<string[]>([]);
  const startedAt = useRef(0);
  const logRef = useRef<HTMLDivElement>(null);

  // Keep the newest streamed step in view while the probe runs.
  useEffect(() => {
    const log = logRef.current;
    if (log) log.scrollTop = log.scrollHeight;
  }, [steps]);

  const start = () => {
    startedAt.current = Date.now();
    setSteps([]);
    mutate({
      form,
      onStep: message => {
        const elapsed = ((Date.now() - startedAt.current) / 1000).toFixed(1);
        setSteps(prev => [...prev, `[${elapsed}s] ${message}`]);
      },
    });
  };

  const disabled = !form.localPath.trim();
  const seconds = data ? (data.durationMs / 1000).toFixed(1) : null;
  const showLog = steps.length > 0 || data !== undefined;

  return (
    <div className="rounded-lg border border-border bg-background/60">
      <div className="flex flex-wrap items-center gap-2.5 px-4 py-3">
        <Button variant="outline" size="sm" disabled={disabled || isPending} onClick={start}>
          {isPending ? <Spinner /> : null} Test setup
        </Button>
        {isPending ? (
          <SoftPill variant="outline" filled={false} className="text-muted-foreground">
            Running…
          </SoftPill>
        ) : data ? (
          data.ok ? (
            <SoftPill variant="outline" filled={false} className="border-emerald-500/50 text-emerald-600 dark:text-emerald-400">
              Passed in {seconds}s
            </SoftPill>
          ) : (
            <SoftPill variant="outline" filled={false} className="border-destructive/50 text-destructive">
              Failed in {seconds}s
            </SoftPill>
          )
        ) : null}
        <span className="ml-auto text-xs text-muted-foreground">
          {disabled ? 'Fill in a local path first.' : 'Runs in a throwaway worktree'}
        </span>
      </div>

      {isError ? <p className="px-4 pb-3 text-[12px] text-destructive">{error.message}</p> : null}

      {showLog ? (
        <div ref={logRef} className="mx-4 mb-4 max-h-56 overflow-y-auto rounded-md bg-neutral-950 dark:bg-black">
          <ul className="space-y-0.5 p-3 font-mono text-[12px] leading-relaxed break-all text-neutral-300">
            {steps.map((step, i) => (
              <li key={i} className={isPending && i === steps.length - 1 ? 'text-neutral-100' : undefined}>
                {step}
              </li>
            ))}
            {data ? (
              <>
                <li className={data.ok ? 'text-emerald-400' : 'text-red-400'}>
                  {data.ok ? `Setup verified (${seconds}s). Throwaway worktree removed.` : 'Setup failed.'}
                </li>
                {data.error ? <li className="text-red-400">{data.error}</li> : null}
                {data.cleanup ? <li className="text-neutral-400">{data.cleanup}</li> : null}
              </>
            ) : null}
          </ul>
        </div>
      ) : null}
    </div>
  );
}
