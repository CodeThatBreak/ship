'use client';
import type { VerifyVerdictInfo } from '../../types/verifyRun';
import type { Node } from '@/types/flow';
import { VerifyReportBody } from './VerifyReportBody';
import { VerdictHeadline } from './VerdictHeadline';

/** The terminal verdict card: passed / failed / failed-without-verdict, the
 *  watch-mode note, and the run's report artifact. */
export function VerifyVerdict({ node, verdict }: { node: Node; verdict: VerifyVerdictInfo }) {
  return (
    <section aria-label="Verify verdict" className="mb-3.5">
      <VerdictHeadline verdict={verdict} />
      <VerifyReportBody node={node} verdict={verdict} />
    </section>
  );
}
