import type { FlowRunStatsProps } from '../types/flowHeader';
import { buildRunStats, formatCents, formatTokenStat } from '../../../cockpit/utils/runOverview';

export default function FlowRunStats({ flow }: FlowRunStatsProps) {
  const stats = buildRunStats(flow);
  const tokenLabel = formatTokenStat(stats.tokens).replace(' tok', '');
  const costLabel = formatCents(stats.spendCents);
  const modelSummary = flow.usage?.models
    .map(model => {
      const tokens = model.inputTokens + model.outputTokens + model.cacheTokens;
      return `${model.model}: ${formatTokenStat(tokens)} · ${formatCents(model.costCents)}`;
    })
    .join('\n');
  const runLabel = `${stats.runCount} run${stats.runCount === 1 ? '' : 's'}`;
  const summary = `${tokenLabel} tokens · ${costLabel}`;

  return (
    <dl
      aria-label="Run usage and cost"
      title={modelSummary || `${runLabel} · ${summary}`}
      className="shrink-0 text-left"
    >
      <dt className="text-[10px] leading-4 text-muted-foreground">Usage</dt>
      <dd className="mt-0.5 whitespace-nowrap text-[13px] leading-4 tabular-nums text-foreground">
        <span className="font-semibold">{tokenLabel}</span>
        <span className="text-muted-foreground"> tokens</span>
        <span className="ml-2 font-semibold">{costLabel}</span>
      </dd>
    </dl>
  );
}
