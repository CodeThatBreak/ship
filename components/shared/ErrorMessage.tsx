import type { ReactNode } from 'react';
import { CircleAlert, type LucideIcon } from 'lucide-react';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

export type ErrorMessageAction = {
  label: string;
  onClick: () => void;
  disabled?: boolean;
};

export type ErrorMessageProps = {
  title?: ReactNode;
  message: ReactNode;
  action?: ErrorMessageAction;
  icon?: LucideIcon;
  className?: string;
};

/** Shared error treatment with a clear title, recovery detail, and optional action. */
export function ErrorMessage({
  title = 'Something went wrong',
  message,
  action,
  icon: Icon = CircleAlert,
  className,
}: ErrorMessageProps) {
  return (
    <Alert className={cn('bg-destructive/10 text-destructive border-none', className)}>
      <Icon />
      <div className="col-start-2 flex items-start justify-between gap-3">
        <div className="min-w-0">
          <AlertTitle>{title}</AlertTitle>
          <AlertDescription>{message}</AlertDescription>
        </div>
        {action && (
          <Button
            variant="destructive"
            size="xs"
            className="shrink-0"
            onClick={action.onClick}
            disabled={action.disabled}
          >
            {action.label}
          </Button>
        )}
      </div>
    </Alert>
  );
}
