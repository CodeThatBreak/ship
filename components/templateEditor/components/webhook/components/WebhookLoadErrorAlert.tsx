'use client';
/**
 * The payload inputs' load failure with a retry action.
 */
import { RefreshCw } from 'lucide-react';
import { Alert } from '../../../../ui/alert';
import { Button } from '../../../../ui/button';

export interface WebhookLoadErrorAlertProps {
  onRetry: () => void;
}

export function WebhookLoadErrorAlert({ onRetry }: WebhookLoadErrorAlertProps) {
  return (
    <Alert variant="destructive" className="flex items-center gap-2">
      <span>Couldn&apos;t load the payload inputs.</span>
      <Button variant="outline" size="sm" onClick={onRetry}>
        <RefreshCw size={12} /> Retry
      </Button>
    </Alert>
  );
}
