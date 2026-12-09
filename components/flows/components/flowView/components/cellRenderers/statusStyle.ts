import { FLOW_STATUS } from '@/constants/flow';

/**
 * Flow status pill style, keyed by the closed flow-status vocabulary
 * (`FLOW_STATUS`: active/done/failed/skipped). Colors come only from the
 * shadcn theme tokens (`--info`, `--success`, `--destructive`) and the
 * neutral `muted`/`border` tokens — never raw palette classes.
 */
const STATUS_STYLE: Readonly<Record<string, { className: string; label: string }>> = {
  [FLOW_STATUS.ACTIVE]: { className: 'border-info/30 bg-info/10 text-info', label: 'active' },
  [FLOW_STATUS.DONE]: { className: 'border-success/30 bg-success/10 text-success', label: 'done' },
  [FLOW_STATUS.FAILED]: { className: 'border-destructive/30 bg-destructive/10 text-destructive', label: 'failed' },
  [FLOW_STATUS.SKIPPED]: { className: 'border-border bg-muted/50 text-muted-foreground', label: 'skipped' },
};

const MUTED_STYLE = 'border-border bg-muted/50 text-muted-foreground';

export const statusStyle = (status: string): { className: string; label: string } => {
  const s = (status ?? '').toLowerCase();
  const known = STATUS_STYLE[s];
  if (known) return known;
  return { className: MUTED_STYLE, label: s };
};
