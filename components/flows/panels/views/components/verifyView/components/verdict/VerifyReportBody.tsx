'use client';
import { FileText } from 'lucide-react';
import { CodeBlock, CodeBlockContent, CodeBlockCopyButton } from '@/components/ui/code-block';
import { EmptyHint } from '@/components/shared/EmptyHint';
import { ArtifactLoader } from '../../../../../artifacts/components/ArtifactLoader';
import { VERIFY_ARTIFACT_KIND, VERIFY_MODE } from '../../constants/verify';
import type { VerifyVerdictInfo } from '../../types/verifyRun';
import type { Node } from '@/types/flow';
import { latestReportArtifactOf, parseAgentVerdictContent } from '../../utils/verifyArtifacts';
import { verifyModeOf } from '../../utils/verifyConfig';
import { AgentFindingRow } from './AgentFindingRow';

const AgentVerdictBody = ({ content }: { content: string }) => {
  const parsed = parseAgentVerdictContent(content);
  if (parsed == null) return null;
  return (
    <div>
      <p className="text-[12.5px] text-foreground/85 m-0 mb-1">{parsed.summary}</p>
      {parsed.findings.length > 0 && (
        <ul className="m-0 p-0 list-none divide-y divide-border/40">
          {parsed.findings.map((finding, index) => (
            <AgentFindingRow key={`${finding.area}-${index}`} finding={finding} />
          ))}
        </ul>
      )}
    </div>
  );
};

const RawReportBody = ({ content }: { content: string }) => (
  <CodeBlock size="sm">
    <CodeBlockContent wrap>{content}</CodeBlockContent>
    <CodeBlockCopyButton value={content} className="absolute end-2 top-2" />
  </CodeBlock>
);

/** The report artifact under the verdict headline: agent mode renders its
 *  summary + findings when the content parses as the verdict envelope
 *  (otherwise the raw report), command mode renders the report JSON. With
 *  no report, a non-passing run shows the empty hint. */
export function VerifyReportBody({ node, verdict }: { node: Node; verdict: VerifyVerdictInfo }) {
  const report = latestReportArtifactOf(node);
  if (report == null) {
    if (verdict.passed === true) return null;
    return (
      <EmptyHint icon={FileText}>{`No ${VERIFY_ARTIFACT_KIND.REPORT} report was produced.`}</EmptyHint>
    );
  }
  const agentMode = verifyModeOf(node) === VERIFY_MODE.AGENT;
  return (
    <div className="mt-2">
      <ArtifactLoader
        id={report.id}
        render={loaded => {
          if (agentMode) {
            const parsed = parseAgentVerdictContent(loaded.content);
            if (parsed != null) return <AgentVerdictBody content={loaded.content} />;
          }
          return <RawReportBody content={loaded.content} />;
        }}
      />
    </div>
  );
}
