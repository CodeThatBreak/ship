'use client';
/**
 * An icon control in the canvas dock — a shadcn button with a tooltip.
 */
import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';
import { Button } from '../../../../ui/button';
import { Tooltip, TooltipContent, TooltipTrigger } from '../../../../ui/tooltip';

export interface DockButtonProps {
  label: string;
  onClick: () => void;
  disabled?: boolean;
  /** pressed state for toggles — the icon lights up while the feature is on */
  active?: boolean;
  children: ReactNode;
}

export function DockButton({ label, onClick, disabled, active, children }: DockButtonProps) {
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={label}
            disabled={disabled}
            aria-pressed={active === undefined ? undefined : active}
            onClick={onClick}
            className={cn('text-muted-foreground hover:text-foreground', active && 'bg-muted text-foreground')}
          />
        }
      >
        {children}
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}
