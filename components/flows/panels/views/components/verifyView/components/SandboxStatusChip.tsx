'use client';
import { SANDBOX_STATUS_VARIANT, type SandboxStatusValue } from '../constants/sandbox';

/** The sandbox row's status chip (the deployment card + logs section share
 *  it): the tone keys off the snapshot's status vocabulary, unlisted values
 *  render muted. Null status = no sandbox row yet. */
export function SandboxStatusChip({ status }: { status: string | null }) {
  if (status == null) {
    return <span className="text-[11px] px-1.5 py-px rounded bg-muted text-muted-foreground">not deployed</span>;
  }
  const variant = SANDBOX_STATUS_VARIANT[status as SandboxStatusValue];
  return (
    <span className={`text-[11px] px-1.5 py-px rounded ${variant ?? 'bg-muted text-muted-foreground'}`}>{status}</span>
  );
}
