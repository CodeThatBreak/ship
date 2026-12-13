'use client';
import { CheckCircle2, XCircle } from 'lucide-react';
import { cn } from 'cn';
import type { VerifyVerdictInfo } from '../../types/verifyRun';
import { verdictPresentationOf } from '../../utils/verdictPresentation';

const VerdictIcon = ({ passed }: { passed: boolean | null }) => {
  const presentation = verdictPresentationOf(passed);
  if (presentation.kind === 'passed') return <CheckCircle2 size={15} className={presentation.iconClass} />;
  return <XCircle size={15} className={presentation.iconClass} />;
};

/** The verdict headline: outcome icon + label, plus the watch-mode note
 *  when a failed verdict rode a done outcome. */
export function VerdictHeadline({ verdict }: { verdict: VerifyVerdictInfo }) {
  const presentation = verdictPresentationOf(verdict.passed);
  const showWatchNote = verdict.watchMode && verdict.passed === false;
  return (
    <div className="flex items-center gap-2">
      <VerdictIcon passed={verdict.passed} />
      <span className={cn('text-sm font-semibold', presentation.textClass)}>{presentation.label}</span>
      {showWatchNote && (
        <span className="text-[11px] text-muted-foreground">
          watch mode — the verdict was recorded and the chain advanced
        </span>
      )}
    </div>
  );
}
