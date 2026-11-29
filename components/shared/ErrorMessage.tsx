import type { ReactNode } from 'react';
import { CircleAlert, type LucideIcon } from 'lucide-react';
import { Alert, AlertAction, AlertDescription, AlertTitle } from '@/components/ui/alert';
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
      <AlertTitle>{title}</AlertTitle>
      <AlertDescription>{message}</AlertDescription>
      {action && (
        <AlertAction className="static col-start-2 mt-2 sm:absolute sm:right-3 sm:top-3 sm:mt-0">
          <Button variant="destructive" size="sm" className="border border-destructive/30" onClick={action.onClick} disabled={action.disabled}>
            {action.label}
          </Button>
        </AlertAction>
      )}
    </Alert>
  );
}
