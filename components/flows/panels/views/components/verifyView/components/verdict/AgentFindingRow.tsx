'use client';
import { cn } from 'cn';
import { VERIFY_SEVERITY_VARIANT } from '../../constants/verify';
import type { AgentFinding } from '../../types/verifyRun';

export function AgentFindingRow({ finding }: { finding: AgentFinding }) {
  return (
    <li className="flex items-start gap-2 py-1 text-[12.5px]">
      <span
        className={cn('text-[11px] px-1.5 py-px rounded shrink-0', VERIFY_SEVERITY_VARIANT[finding.severity])}
      >
        {finding.severity}
      </span>
      <span className="min-w-0">
        <span className="font-medium">{finding.area}</span>
        <span className="text-muted-foreground"> — {finding.description}</span>
        <span className="block text-[11.5px] text-muted-foreground/80">{finding.evidence}</span>
      </span>
    </li>
  );
}
