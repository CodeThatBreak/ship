'use client';

import type { Node } from '@/types/flow';
import type { GraphDef } from '../hooks/useGraphDef';
import { cn } from '@/lib/utils';
import { FLOW_STATUS } from '@/constants/flow';
import { iconFor } from './icons';
import type { NodePosition } from './GraphEdges';
import { H, STATUS, W, statusLabel } from './graphLayout';
import { waitingStatusCopy } from '../utils/nodeWaitState';
import { stepDurationLabel } from './nodeDuration';

/** One compact, status-aware node card on the original DAG canvas. */
export function WorkflowNodeCard({
  node,
  meta,
  position,
  selected,
  running,
  onSelect,
}: {
  node: Node;
  meta: GraphDef['meta'];
  position: NodePosition;
  selected: boolean;
  running: boolean;
  onSelect: (key: string) => void;
}) {
  const label = node.label ?? node.templateName ?? meta[node.nodeKey]?.label ?? node.nodeKey;
  const Icon = iconFor(node.nodeKey, meta);
  const outputs = meta[node.nodeKey]?.outputs ?? [];
  const isRunning = running || node.status === FLOW_STATUS.RUNNING;
  const cardColor = STATUS[isRunning ? FLOW_STATUS.RUNNING : node.status] ?? STATUS.pending;
  const latestVersion =
    node.artifacts.length > 0 ? Math.max(...node.artifacts.map(artifact => artifact.version)) : undefined;
  const stepDuration = stepDurationLabel(node);

  return (
    <button
      type="button"
      aria-pressed={selected}
      aria-label={`Select node ${label}`}
      onClick={() => onSelect(node.nodeKey)}
      title={outputs.length ? `Publishes: ${outputs.join(', ')}` : undefined}
      className={cn(
        'absolute flex cursor-pointer select-none items-center gap-2 overflow-hidden rounded-xl border bg-card/75 px-2.5 text-left shadow-sm transition-[background-color,border-color,box-shadow,transform] duration-150 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40',
        cardColor.border,
        selected && 'bg-accent/60 shadow-panel ring-1 ring-foreground/15',
        isRunning && 'hover:border-info/70'
      )}
      style={{ left: position.x - W / 2, top: position.y - H / 2, width: W, height: H }}
    >
      <span
        className={cn(
          'flex size-7 shrink-0 items-center justify-center rounded-lg transition-colors',
          cardColor.icon,
          isRunning || node.status !== FLOW_STATUS.PENDING ? cardColor.text : 'text-muted-foreground'
        )}
      >
        <Icon size={15} strokeWidth={2} />
      </span>

      <span className="min-w-0 flex-1">
        <span className="block truncate text-[11.5px] font-semibold leading-4 text-foreground">{label}</span>
        <span
          className={cn(
            'mt-0.5 flex items-center gap-1 text-[9.5px] leading-3',
            isRunning ? 'text-info' : node.status === FLOW_STATUS.PENDING ? 'text-muted-foreground' : cardColor.text
          )}
        >
          <span
            aria-hidden="true"
            className={cn('size-1 shrink-0 rounded-full', cardColor.bar, isRunning && 'motion-safe:animate-pulse')}
          />
          <span className="truncate">
            {node.status === FLOW_STATUS.WAITING && !isRunning ? waitingStatusCopy(node) : statusLabel(node.status, isRunning)}
            {latestVersion !== undefined ? ` · v${latestVersion}` : ''}
            {stepDuration ? ` · ${stepDuration}` : ''}
          </span>
        </span>
        {outputs.length > 0 && (
          <span
            className="mt-0.5 block truncate text-[8.5px] leading-3 text-muted-foreground"
            title={`Publishes: ${outputs.join(', ')}`}
          >
            Outputs: {outputs.join(', ')}
          </span>
        )}
      </span>
    </button>
  );
}
