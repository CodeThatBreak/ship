'use client';
/** Compact connection, validation, and contract-loading notices for the node drawer. */
import { AlertTriangle, Unplug } from 'lucide-react';
import { ErrorMessage } from '@/components/shared/ErrorMessage';
import { WarningMessage } from '@/components/shared/WarningMessage';

const LOCKED_NOTICE = 'Connect this node on the canvas to receive upstream outputs. You can edit it now.';

export function ConfiguratorNotices({
  locked,
  problems,
  contractError,
  onRetryContract,
}: {
  locked: boolean;
  problems?: string[];
  contractError: boolean;
  onRetryContract: () => void;
}) {
  return (
    <div className="px-4 pt-2 gap-1.5">
      {locked && <WarningMessage message={LOCKED_NOTICE} icon={Unplug} />}
      {problems && problems.length > 0 && (
        <ErrorMessage
          title={`${problems.length} configuration ${problems.length === 1 ? 'issue' : 'issues'}`}
          icon={AlertTriangle}
          message={
            <ul className="grid gap-1 list-disc pl-4 marker:text-destructive/60 text-[12px]">
              {problems.map((problem, index) => (
                <li key={`${index}:${problem}`}>{problem}</li>
              ))}
            </ul>
          }
        />
      )}
      {contractError && (
        <ErrorMessage
          title="Contract couldn't load"
          message="This node's contract couldn't load. Retry to edit its settings and outputs."
          action={{ label: 'Retry', onClick: onRetryContract }}
        />
      )}
    </div>
  );
}
