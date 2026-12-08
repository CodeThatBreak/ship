'use client';

import { Fragment } from 'react';
import type { ReactNode } from 'react';
import type { LucideIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

/** How a no-data action is presented: filled primary or bordered secondary. */
export const NO_DATA_ACTION_VARIANT = {
  PRIMARY: 'primary',
  SECONDARY: 'secondary',
} as const;

export type NoDataActionVariant = (typeof NO_DATA_ACTION_VARIANT)[keyof typeof NO_DATA_ACTION_VARIANT];

/** One action under the no-data copy. */
export type NoDataScreenAction = {
  id: string;
  label: string;
  variant?: NoDataActionVariant;
  /** Keycaps shown after the label; multiple keys render as `A then B`. */
  shortcut?: readonly string[];
  disabled?: boolean;
};

export type NoDataScreenProps = {
  icon?: LucideIcon;
  label: string;
  description?: ReactNode;
  actions?: readonly NoDataScreenAction[];
  /** Single seam for every action; receives the action's `id`. */
  onAction?: (actionId: string) => void;
  className?: string;
};

const ActionShortcut = ({ keys }: { keys: readonly string[] }) => (
  <span aria-hidden="true" className="ml-1 inline-flex items-center gap-1">
    {keys.map((key, index) => (
      <Fragment key={`${key}-${index}`}>
        {index > 0 && <span className="text-[10px] font-normal opacity-70">then</span>}
        <kbd className="rounded border border-foreground/20 bg-foreground/10 px-1.5 py-0.5 text-[10px] leading-none font-medium">
          {key}
        </kbd>
      </Fragment>
    ))}
  </span>
);

const NoDataActionButton = ({
  action,
  onAction,
}: {
  action: NoDataScreenAction;
  onAction?: (actionId: string) => void;
}) => (
  <Button
    variant={action.variant === NO_DATA_ACTION_VARIANT.SECONDARY ? 'outline' : 'default'}

    disabled={action.disabled}
    onClick={onAction ? () => onAction(action.id) : undefined}
  >
    {action.label}
    {action.shortcut && action.shortcut.length > 0 && <ActionShortcut keys={action.shortcut} />}
  </Button>
);

/**
 * Centered no-data state: a large muted icon, a label, a description and a row
 * of actions. Every part is optional except the label, so it serves both a
 * true empty screen and a filtered-to-nothing screen.
 */
export function NoDataScreen({ icon: Icon, label, description, actions, onAction, className }: NoDataScreenProps) {
  return (
    <div className={cn('flex min-h-full items-center justify-center px-6 py-16', className)}>
      <div className="max-w-xl">
        {Icon && <Icon size={50} strokeWidth={1} aria-hidden="true" className="mb-4 text-muted-foreground" />}
        <h3 className="text-base font-semibold text-foreground mb-1.5">{label}</h3>
        {description && <p className="text-sm  text-muted-foreground">{description}</p>}
        {actions && actions.length > 0 && (
          <div className="mt-2 flex flex-wrap items-center gap-2">
            {actions.map(action => (
              <NoDataActionButton key={action.id} action={action} onAction={onAction} />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
