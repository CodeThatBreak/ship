'use client';
import { cn } from '@/lib/utils';

type MeterBarsProps = {
  /** total number of bars (the meter's full scale) */
  total: number;
  /** how many leading bars are lit — clamped to [0, total] */
  active: number;
  /** class for lit bars (e.g. a tone like `bg-info`) */
  activeClassName: string;
  /** class for unlit bars */
  inactiveClassName?: string;
  /** accessible name + tooltip describing what the meter encodes */
  title?: string;
  className?: string;
};

const METER_BAR_INACTIVE_DEFAULT = 'bg-zinc-300';

/**
 * MeterBars — the shared signal-bar meter: `total` tiny rounded bars with the
 * first `active` lit. Purely presentational; the caller owns what the bar
 * count means (a rank, a level, a priority) and supplies the tone classes.
 */
export const MeterBars = ({
  total,
  active,
  activeClassName,
  inactiveClassName = METER_BAR_INACTIVE_DEFAULT,
  title,
  className,
}: MeterBarsProps) => {
  const lit = Math.min(Math.max(active, 0), total);
  return (
    <span role="img" aria-label={title} title={title} className={cn('inline-flex shrink-0 items-center gap-0.5', className)}>
      {Array.from({ length: total }, (_, index) => (
        <span
          key={index}
          aria-hidden="true"
          className={cn('h-3 w-0.5 rounded-full', index < lit ? activeClassName : inactiveClassName)}
        />
      ))}
    </span>
  );
};