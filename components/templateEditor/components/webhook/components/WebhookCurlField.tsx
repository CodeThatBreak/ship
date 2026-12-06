'use client';
/**
 * The full curl command with the secret masked, plus its copy action.
 */
import { Field } from '../../../../ui/field';
import { CopyBlockHeader } from './CopyBlockHeader';

export interface WebhookCurlFieldProps {
  curlBefore: string;
  curlAfter: string;
  /** the hook exists and the context loaded without error */
  canShowCurl: boolean;
  contextError: boolean;
  copied: boolean;
  onCopy: () => void;
}

export function WebhookCurlField({
  curlBefore,
  curlAfter,
  canShowCurl,
  contextError,
  copied,
  onCopy,
}: WebhookCurlFieldProps) {
  return (
    <Field>
      <CopyBlockHeader label="Curl — send this body to the hook" copied={copied} onCopy={onCopy} />
      {canShowCurl ? (
        <pre className="max-h-44 overflow-auto rounded-lg bg-muted p-2 font-mono text-[12px] m-0 whitespace-pre-wrap break-all">
          {curlBefore}
          <span className="text-muted-foreground/70">••••</span>
          {curlAfter}
        </pre>
      ) : contextError ? (
        <p className="text-[11px] text-destructive m-0">Couldn&apos;t load the hook endpoint — use Retry above.</p>
      ) : (
        <p className="text-[11px] text-muted-foreground m-0">
          The curl appears once the hook endpoint is provisioned (see Inbound hook above).
        </p>
      )}
    </Field>
  );
}
