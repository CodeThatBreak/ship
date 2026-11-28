"use client";

import { cn } from "@/lib/utils";
import { NodeActionButton } from "./NodeActionButton";
import type { NodeActionStateProps, NodeActionTone } from "../types/nodeAction";

const NODE_ACTION_TONE_CLASSES: Record<NodeActionTone, string> = {
  default: "border-info/20 bg-info/10 text-info",
  success: "border-success/30 bg-success/10 text-success",
  error: "border-destructive/30 bg-destructive/10 text-destructive",
};

/** Centered icon, message, and actions for a node state. */
export function NodeActionState({
  icon: Icon,
  tone = "default",
  heading,
  description,
  actions = [],
  onAction,
}: NodeActionStateProps) {
  return (
    <section
      className="flex flex-1 flex-col items-center justify-center px-5 py-10 text-center"
      role={tone === "error" ? "alert" : undefined}
      aria-busy={actions.some((action) => action.loading) || undefined}
    >
      <div
        className={cn(
          "mb-4 flex size-11 items-center justify-center rounded-full border",
          NODE_ACTION_TONE_CLASSES[tone],
        )}
      >
        <Icon size={20} />
      </div>
      <h3 className="m-0 text-[15px] font-semibold text-foreground">{heading}</h3>
      <p className="m-0 mt-2 max-w-[380px] text-[13px] leading-relaxed text-muted-foreground">
        {description}
      </p>
      {actions.length > 0 ? (
        <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
          {actions.map((action) => (
            <NodeActionButton key={action.id} action={action} onAction={onAction} />
          ))}
        </div>
      ) : null}
    </section>
  );
}
