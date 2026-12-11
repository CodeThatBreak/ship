import type { ReactElement } from 'react';

type MeterBarsProps = {
  /** total number of bars (the meter's full scale) */
  total: number;
  /** how many leading bars are lit — clamped to [0, total] */
  active: number;
  /** fill for lit bars (a hex color, e.g. `#b91c1c`) */
  activeFill: string;
  /** fill for unlit bars */
  inactiveFill: string;
  /** accessible name + tooltip describing what the meter encodes */
  title?: string;
};

/** Bar geometry from the soft-pills design: 2px-wide rounded bars rising 3→11px on a 1px step grid. */
const BAR_WIDTH = 2;
const BAR_PITCH = 3;
const BAR_MIN_HEIGHT = 3;
const BAR_HEIGHT_STEP = 2;
const BAR_BASELINE = 12;

/**
 * MeterBars — the signal-bar meter from the soft-pills design: an SVG of
 * `total` rising rounded bars, the first `active` lit in `activeFill`.
 * Purely presentational; the caller owns what the count means.
 */
export const MeterBars = ({ total, active, activeFill, inactiveFill, title }: MeterBarsProps): ReactElement => {
  const lit = Math.min(Math.max(active, 0), total);
  return (
    <span role={title ? 'img' : undefined} aria-label={title} title={title} className="inline-flex shrink-0">
      <svg width="14" height="14" viewBox="0 0 14 14" className="shrink-0" aria-hidden="true">
        <g transform="translate(0,1)">
        {Array.from({ length: total }, (_, index) => {
          const height = BAR_MIN_HEIGHT + index * BAR_HEIGHT_STEP;
          return (
            <rect
              key={index}
              x={index * BAR_PITCH}
              y={BAR_BASELINE - height}
              width={BAR_WIDTH}
              height={height}
              rx="1"
              fill={index < lit ? activeFill : inactiveFill}
            />
          );
          })}
        </g>
      </svg>
    </span>
  );
};
