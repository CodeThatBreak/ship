'use client';
import { cn } from 'cn';
import { SANDBOX_STATUS_VARIANT, type SandboxStatusValue } from '../constants/sandbox';

const MUTED_CLASS = 'bg-muted text-muted-foreground';
const CHIP_CLASS = 'text-[11px] px-1.5 py-px rounded';

/** The sandbox row's status chip (the deployment card + logs section share
 *  it): the tone keys off the snapshot's status vocabulary, unlisted values
 *  render muted. Null status = no sandbox row yet. */
export function SandboxStatusChip({ status }: { status: string | null }) {
  if (status == null) {
    return <span className={cn(CHIP_CLASS, MUTED_CLASS)}>not deployed</span>;
  }
  const variant = SANDBOX_STATUS_VARIANT[status as SandboxStatusValue];
  const tone = variant ?? MUTED_CLASS;
  return <span className={cn(CHIP_CLASS, tone)}>{status}</span>;
}
