"use client";

import type { ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";

export type ControlledTab<T extends string> = {
  value: T;
  label: string;
  icon?: LucideIcon;
  iconClassName?: string;
  disabled?: boolean;
};

/**
 * Domain-neutral controlled tabs. The caller owns selection and supplies the
 * matching TabsContent panels so every trigger has a real tabpanel.
 */
export function ControlledTabs<T extends string>({
  items,
  value,
  onValueChange,
  ariaLabel,
  variant = "default",
  className,
  listClassName,
  triggerClassName,
  hideList = false,
  actions,
  listContainerClassName,
  children,
}: {
  items: readonly ControlledTab<T>[];
  value: T;
  onValueChange: (value: T) => void;
  ariaLabel: string;
  variant?: "default" | "line";
  className?: string;
  listClassName?: string;
  triggerClassName?: string;
  hideList?: boolean;
  actions?: ReactNode;
  listContainerClassName?: string;
  children?: ReactNode;
}) {
  const selectTab = (nextValue: string) => {
    const nextTab = items.find((item) => item.value === nextValue);
    if (nextTab) onValueChange(nextTab.value);
  };

  const tabList = (
    <TabsList variant={variant} aria-label={ariaLabel} className={listClassName}>
      {items.map((item) => {
        const Icon = item.icon;
        return (
          <TabsTrigger
            key={item.value}
            value={item.value}
            disabled={item.disabled}
            className={triggerClassName}
          >
            {Icon && <Icon className={item.iconClassName} />}
            {item.label}
          </TabsTrigger>
        );
      })}
    </TabsList>
  );

  return (
    <Tabs value={value} onValueChange={selectTab} className={className}>
      {!hideList && (
        actions ? (
          <div className={listContainerClassName}>
            {tabList}
            {actions}
          </div>
        ) : tabList
      )}
      {children}
    </Tabs>
  );
}
