import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";

export type NodeActionTone = "default" | "success" | "error";

export type NodeAction = {
  id: string;
  label: string;
  icon?: LucideIcon;
  disabled?: boolean;
  loading?: boolean;
  variant?: "default" | "outline" | "secondary";
};

export type NodeActionStateProps = {
  icon: LucideIcon;
  tone?: NodeActionTone;
  heading: string;
  description: ReactNode;
  actions?: NodeAction[];
  onAction?: (actionId: string) => void;
};
