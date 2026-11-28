"use client";

import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import type { NodeAction } from "../types/nodeAction";

type NodeActionButtonProps = {
  action: NodeAction;
  onAction?: (actionId: string) => void;
};

/** One consistent action button inside a centered node state. */
export function NodeActionButton({ action, onAction }: NodeActionButtonProps) {
  const Icon = action.icon;

  return (
    <Button
      variant={action.variant ?? "default"}
      onClick={onAction ? () => onAction(action.id) : undefined}
      disabled={action.disabled || action.loading}
    >
      {action.loading ? (
        <Spinner className="size-3.5" aria-hidden="true" />
      ) : Icon ? (
        <Icon size={14} />
      ) : null}
      {action.label}
    </Button>
  );
}
