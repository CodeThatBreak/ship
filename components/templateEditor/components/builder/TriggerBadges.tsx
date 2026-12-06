'use client';
/**
 * The builder node card's trigger badges (node-trigger-approval-split plan
 * §6.4): start mode and approval render as SEPARATE badges —
 * `[auto] [approval]`, `[manual] [approval]`, `[debounced]` — beside the
 * wait-for, any-join, and decision markers. Labels come from the editor
 * constants (§2.7), never inline.
 */
import { cn } from '@/lib/utils';
import { TRIGGER_APPROVAL_LABEL, TRIGGER_BADGE_LABEL } from '../../constants/editorCopy';
import type { EditorNode } from '../../types';

type TriggerBadgeNode = Pick<EditorNode, 'trigger' | 'joinMode'>;

export function TriggerBadges({ node, isDecision }: { node: TriggerBadgeNode; isDecision: boolean }) {
  const approvalOn = node.trigger.wait_for_approval === true;
  return (
    <div className="flex items-center gap-1 mt-1 flex-wrap">
      <span
        className={cn(
          'rounded-lg px-1 py-px text-[9.5px] font-medium',
          TRIGGER_BADGE_STYLE[node.trigger.type] ?? TRIGGER_BADGE_STYLE.auto
        )}
      >
        {TRIGGER_BADGE_LABEL[node.trigger.type] ?? node.trigger.type}
      </span>
      {approvalOn && (
        <span
          className={cn('rounded-lg px-1 py-px text-[9.5px] font-medium', TRIGGER_BADGE_STYLE.approval)}
          title="Wait for approval before continuing"
        >
          {TRIGGER_APPROVAL_LABEL.BADGE}
        </span>
      )}
      {node.trigger.wait_for && (
        <span
          className="rounded-lg px-1 py-px text-[9.5px] font-medium bg-muted text-muted-foreground"
          title="wait_for event source"
        >
          ⧗ {(node.trigger.wait_for ?? '').slice(0, 14)}
        </span>
      )}
      {node.joinMode === 'any' && (
        <span className="rounded-lg px-1 py-px text-[9.5px] font-medium bg-warning/10 text-warning">any-join</span>
      )}
      {isDecision && (
        <span className="rounded-lg px-1 py-px text-[9.5px] font-medium bg-violet-500/10 text-violet-300">branch</span>
      )}
    </div>
  );
}

/** Badge color per start mode + the approval gate (the removed `approval`
 *  START MODE has no entry — approval is the separate gate badge). */
const TRIGGER_BADGE_STYLE: Record<string, string> = {
  manual: 'bg-info/10 text-info',
  debounced: 'bg-violet-500/10 text-violet-400',
  auto: 'bg-muted text-muted-foreground',
  approval: 'bg-warning/10 text-warning',
};
