'use client';
/**
 * The generated request body, with its copy action.
 */
import { Field } from '../../../../ui/field';
import { Skeleton } from '../../../../ui/skeleton';
import { CopyBlockHeader } from './CopyBlockHeader';

export interface WebhookPayloadBlockProps {
  payloadText: string;
  pending: boolean;
  copied: boolean;
  onCopy: () => void;
}

export function WebhookPayloadBlock({ payloadText, pending, copied, onCopy }: WebhookPayloadBlockProps) {
  return (
    <Field>
      <CopyBlockHeader label="Payload (request body)" copied={copied} onCopy={onCopy} />
      {pending ? (
        <Skeleton className="h-20 rounded-lg" />
      ) : (
        <pre className="max-h-44 overflow-auto rounded-lg bg-muted p-2 font-mono text-[12px] m-0 whitespace-pre-wrap break-all">
          {payloadText}
        </pre>
      )}
    </Field>
  );
}
