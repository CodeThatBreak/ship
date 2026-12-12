'use client';
import { CheckCircle2, FileText, XCircle } from 'lucide-react';
import { CodeBlock, CodeBlockContent, CodeBlockCopyButton } from '@/components/ui/code-block';
import { EmptyHint } from '@/components/shared/EmptyHint';
import { ArtifactLoader } from '../../../../artifacts/components/ArtifactLoader';
import { VERIFY_SEVERITY_VARIANT, VERIFY_ARTIFACT_KIND, VERIFY_MODE } from '../constants/verify';
import type { VerifyVerdictInfo, AgentFinding } from '../types/verifyRun';
import type { Node } from '@/types/flow';
import { latestReportArtifactOf, parseAgentVerdictContent, verifyModeOf } from '../utils/verifyRun';

const FindingRow = ({ finding }: { finding: AgentFinding }) => (
  <li className="flex items-start gap-2 py-1 text-[12.5px]">
    <span className={`text-[11px] px-1.5 py-px rounded shrink-0 ${VERIFY_SEVERITY_VARIANT[finding.severity]}`}>
      {finding.severity}
    </span>
    <span className="min-w-0">
      <span className="font-medium">{finding.area}</span>
      <span className="text-muted-foreground"> — {finding.description}</span>
      <span className="block text-[11.5px] text-muted-foreground/80">{finding.evidence}</span>
    </span>
  </li>
);

/** The terminal verdict card: passed / failed / failed-without-verdict, the
 *  watch-mode note, and the run's report artifact — agent mode renders its
 *  summary + findings, command mode renders the report JSON. */
export function VerifyVerdict({ node, verdict }: { node: Node; verdict: VerifyVerdictInfo }) {
  const report = latestReportArtifactOf(node);
  const mode = verifyModeOf(node);

  const headline = (
    <div className="flex items-center gap-2">
      {verdict.passed === true ? (
        <CheckCircle2 size={15} className="text-success" />
      ) : (
        <XCircle size={15} className="text-destructive" />
      )}
      <span className={`text-sm font-semibold ${verdict.passed === true ? 'text-success' : 'text-destructive'}`}>
        {verdict.passed === true
          ? 'Verification passed'
          : verdict.passed === false
            ? 'Verification failed'
            : 'The run failed without a verdict'}
      </span>
      {verdict.watchMode && verdict.passed === false && (
        <span className="text-[11px] text-muted-foreground">
          watch mode — the verdict was recorded and the chain advanced
        </span>
      )}
    </div>
  );

  return (
    <section aria-label="Verify verdict" className="mb-3.5">
      {headline}
      {report ? (
        <div className="mt-2">
          <ArtifactLoader
            id={report.id}
            render={loaded => {
              if (mode === VERIFY_MODE.AGENT) {
                const parsed = parseAgentVerdictContent(loaded.content);
                if (parsed) {
                  return (
                    <div>
                      <p className="text-[12.5px] text-foreground/85 m-0 mb-1">{parsed.summary}</p>
                      {parsed.findings.length > 0 ? (
                        <ul className="m-0 p-0 list-none divide-y divide-border/40">
                          {parsed.findings.map((f, i) => (
                            <FindingRow key={`${f.area}-${i}`} finding={f} />
                          ))}
                        </ul>
                      ) : null}
                    </div>
                  );
                }
              }
              return (
                <CodeBlock size="sm">
                  <CodeBlockContent wrap>{loaded.content}</CodeBlockContent>
                  <CodeBlockCopyButton value={loaded.content} className="absolute end-2 top-2" />
                </CodeBlock>
              );
            }}
          />
        </div>
      ) : (
        verdict.passed !== true && (
          <EmptyHint icon={FileText}>
            {`No ${VERIFY_ARTIFACT_KIND.REPORT} report was produced.`}
          </EmptyHint>
        )
      )}
    </section>
  );
}
