import type { ReactNode } from "react";
import { CircleAlert, type LucideIcon } from "lucide-react";
import { cn } from "cn";
import {
  Alert,
  AlertAction,
  AlertDescription,
  AlertTitle,
} from "@/components/ui/alert";
import { Button } from "@/components/ui/button";

export type ErrorMessageAction = {
  label: string;
  onClick: () => void;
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
  title = "Something went wrong",
  message,
  action,
  icon: Icon = CircleAlert,
  className,
}: ErrorMessageProps) {
  return (
    <Alert
      className={cn(
        "gap-x-3 gap-y-1 rounded-xl border-destructive/25 bg-destructive/10 px-4 py-3.5 text-foreground",
        "pr-4 has-data-[slot=alert-action]:pr-4 sm:pr-4 sm:has-data-[slot=alert-action]:pr-20",
        className,
      )}
    >
      <Icon className="mt-0.5 size-4 shrink-0 text-destructive" />
      <div className="min-w-0 space-y-1">
        <AlertTitle className="text-sm font-semibold leading-snug text-foreground">
          {title}
        </AlertTitle>
        <AlertDescription className="text-[13px] leading-relaxed text-muted-foreground">
          {message}
        </AlertDescription>
      </div>
      {action && (
        <AlertAction className="static col-start-2 mt-2 sm:absolute sm:right-3 sm:top-3 sm:mt-0">
          <Button
            variant="destructive"
            size="sm"
            className="border border-destructive/30"
            onClick={action.onClick}
          >
            {action.label}
          </Button>
        </AlertAction>
      )}
    </Alert>
  );
}
