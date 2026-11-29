'use client';
import { useState } from 'react';
import { Check, Copy, X } from 'lucide-react';
import { ErrorMessage } from '@/components/shared/ErrorMessage';
import { Button } from '@/components/ui/button';
import { useCopy } from '@/hooks/useCopy';

export type PanelErrorDetails = {
  /** short caption above the log, e.g. "Failed at git push, 2 min ago" */
  label: string;
  /** the raw, copyable transcript — rendered monospaced inside the details box */
  content: string;
};

/** Shared error treatment plus optional raw diagnostics and dismiss action. */
export function PanelErrorAlert({
  title,
  description,
  details,
  onRetry,
  onDismiss,
  retryPending = false,
}: {
  title: string;
  description: string;
  details?: PanelErrorDetails;
  onRetry?: () => void;
  onDismiss?: () => void;
  retryPending?: boolean;
}) {
  const [showDetails, setShowDetails] = useState(true);
  const { copied, copy } = useCopy();

  return (
    <ErrorMessage
      title={title}
      message={
        <>
          <span>{description}</span>
          {details && (
            <div className="mt-2">
              <button
                type="button"
                aria-expanded={showDetails}
                className="p-0 text-xs text-destructive underline-offset-4 hover:underline"
                onClick={() => setShowDetails(open => !open)}
              >
                {showDetails ? 'Hide details' : 'Show details'}
              </button>
              {showDetails && (
                <div className="mt-2 overflow-hidden rounded-lg border border-destructive/30 bg-background/40">
                  <div className="flex items-center gap-2 px-3 py-1.5 text-xs text-destructive">
                    <span className="min-w-0 flex-1 truncate">{details.label}</span>
                    <Button
                      type="button"
                      size="xs"
                      variant="ghost"
                      className="-mr-1.5 text-destructive"
                      onClick={() => void copy(details.content)}
                    >
                      {copied ? <Check size={12} /> : <Copy size={12} />}
                      {copied ? 'Copied' : 'Copy'}
                    </Button>
                  </div>
                  <pre className="max-h-64 overflow-auto whitespace-pre-wrap break-words border-t border-destructive/30 px-3 py-2.5 font-mono text-xs leading-relaxed text-destructive">
                    {details.content}
                  </pre>
                </div>
              )}
            </div>
          )}
          {onDismiss && (
            <Button
              type="button"
              size="xs"
              variant="ghost"
              className="mt-2 text-destructive"
              onClick={onDismiss}
            >
              <X size={12} /> Dismiss
            </Button>
          )}
        </>
      }
      action={onRetry ? {
        label: 'Retry',
        onClick: onRetry,
        disabled: retryPending,
      } : undefined}
      className="mb-6"
    />
  );
}
