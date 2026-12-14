/** The verify run's durable artifacts: progress meta, report artifact and
 *  the agent verdict envelope parsed from the report's content. */
import { FLOW_STATUS, isTerminalFlowStatus } from '@/constants/flow';
import type { Artifact, Node } from '@/types/flow';
import { VERIFY_ARTIFACT_KIND, VERIFY_SEVERITY } from '../constants/verify';
import type { AgentFinding, VerifyProgressMeta, VerifyVerdictInfo } from '../types/verifyRun';
import { numberOrNull, stringOf } from './eventValues';
import { maxFixAttemptsOf } from './verifyConfig';

const parseProgressMeta = (meta: unknown): VerifyProgressMeta | null => {
  if (meta == null || typeof meta !== 'object') return null;
  const m = meta as Record<string, unknown>;
  const phase = stringOf(m.phase);
  const deadlineAt = numberOrNull(m.deadlineAt);
  if (phase == null && deadlineAt == null) return null;
  return { phase, deadlineAt, fixes: numberOrNull(m.fixes) };
};

/** The run's durable progress — the newest `verify_progress` artifact's meta. */
export const latestProgressOf = (node: Node): VerifyProgressMeta | null => {
  const versions = node.artifacts.filter((a: Artifact) => a.kind === VERIFY_ARTIFACT_KIND.PROGRESS);
  const latest = versions[versions.length - 1];
  if (!latest) return null;
  return parseProgressMeta(latest.meta);
};

/** The newest `verify_report` artifact — null until one exists. */
export const latestReportArtifactOf = (node: Node): Artifact | null => {
  const versions = node.artifacts.filter((a: Artifact) => a.kind === VERIFY_ARTIFACT_KIND.REPORT);
  return versions[versions.length - 1] ?? null;
};

/** The run has concluded and its verdict is recorded — the statuses the
 *  verdict card may show it in: a hold at `awaiting_approval` carries the
 *  concluded run's verdict (the human needs the report to decide; hiding it
 *  forces an approve-blind), and `done`/`approved`/`failed` are terminal. */
export const isVerdictVisibleStatus = (status: string): boolean =>
  status === FLOW_STATUS.AWAITING_APPROVAL || status === FLOW_STATUS.FAILED || isTerminalFlowStatus(status);

/** The run's verdict — null until the run concludes (see
 *  `isVerdictVisibleStatus`); recorded output rides every visible status. */
export const verdictOf = (node: Node): VerifyVerdictInfo | null => {
  if (!isVerdictVisibleStatus(node.status)) return null;
  let passed: boolean | null = null;
  if (node.output != null && typeof node.output.passed === 'boolean') passed = node.output.passed;
  return { passed, watchMode: maxFixAttemptsOf(node) === 0 };
};

const findingOf = (raw: unknown): AgentFinding | null => {
  if (raw == null || typeof raw !== 'object') return null;
  const f = raw as Record<string, unknown>;
  const severity = stringOf(f.severity);
  const area = stringOf(f.area);
  const description = stringOf(f.description);
  const evidence = stringOf(f.evidence);
  if (severity == null || area == null || description == null || evidence == null) return null;
  if (!(severity in VERIFY_SEVERITY)) return null;
  return { severity: severity as AgentFinding['severity'], area, description, evidence };
};

/** The agent-mode report artifact's content is the full verdict envelope
 *  { passed, summary, findings, report }; command mode's is the report JSON.
 *  Returns the summary + findings when the content parses as the envelope. */
export const parseAgentVerdictContent = (content: string): { summary: string; findings: AgentFinding[] } | null => {
  let parsed: unknown;
  try {
    parsed = JSON.parse(content);
  } catch {
    return null;
  }
  if (parsed == null || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
  const p = parsed as Record<string, unknown>;
  const summary = stringOf(p.summary);
  if (summary == null) return null;
  const findings = Array.isArray(p.findings)
    ? p.findings.map(findingOf).filter((f): f is AgentFinding => f != null)
    : [];
  return { summary, findings };
};
