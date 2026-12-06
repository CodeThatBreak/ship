import type { ReactNode } from 'react';
import { TriangleAlert, type LucideIcon } from 'lucide-react';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

export type WarningMessageAction = {
  label: string;
  onClick: () => void;
  disabled?: boolean;
};

export type WarningMessageProps = {
  title?: ReactNode;
  message: ReactNode;
  action?: WarningMessageAction;
  icon?: LucideIcon;
  className?: string;
};

/** Shared warning treatment for non-blocking notices, with an optional action. */
export function WarningMessage({
  title,
  message,
  action,
  icon: Icon = TriangleAlert,
  className,
}: WarningMessageProps) {
  return (
    <Alert className={cn('bg-warning/10 text-warning border-none', className)}>
      <Icon />
      <div className="col-start-2 flex items-start justify-between gap-3">
        <div className="min-w-0">
          {title && <AlertTitle>{title}</AlertTitle>}
          <AlertDescription>{message}</AlertDescription>
        </div>
        {action && (
          <Button
            variant="outline"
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
