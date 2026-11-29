'use client';
import { X } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { InputGroup, InputGroupInput } from '@/components/ui/input-group';
import {
  SheetClose,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';
import {
  nodeLabel,
  type EditorNode,
  type EditorNodePatch,
} from '@/components/templateEditor/types';
import { TRIGGER_TYPES } from '@/components/templateEditor/constants';
import { iconForIconName } from '@/components/templateEditor/icons';
import { EDITOR_NODE_KIND } from '../../../../../constants/editorGraph';
import { nodeTypeLabel } from '../../../../../utils/nodeTypeLabel';

export function EditorNodeDrawerHeader({
  node,
  readonly,
  onPatch,
}: {
  node: EditorNode;
  readonly: boolean;
  onPatch: (patch: EditorNodePatch) => void;
}) {
  const NodeIcon = iconForIconName(node.icon, node.kind, node.catalogName);
  const triggerLabel = TRIGGER_TYPES[node.trigger.type]?.label ?? node.trigger.type;

  return (
    <SheetHeader className="p-3">
      <SheetTitle className="sr-only">Node settings</SheetTitle>
      <SheetDescription className="sr-only">
        Configure how and when this node runs.
      </SheetDescription>
      <div className="flex min-w-0 items-center gap-3">
        <span className="inline-grid size-8 shrink-0 place-items-center rounded-sm border border-border bg-muted/40 text-muted-foreground">
          <NodeIcon className="size-4" />
        </span>
        {readonly ? (
          <span className="min-w-0 flex-1 truncate text-[18px] font-semibold">
            {nodeLabel(node)}
          </span>
        ) : (
          <InputGroup>
            <InputGroupInput
              aria-label="Display name"
              className="h-full px-3 font-semibold"
              value={node.overrideLabel ?? ''}
              placeholder={node.catalogName ?? node.key}
              onChange={event =>
                onPatch({ overrideLabel: event.target.value || null })
              }
            />
          </InputGroup>
        )}
        <SheetClose
          render={
            <Button
              variant="ghost"
              size="icon-sm"
              className="shrink-0 text-muted-foreground"
            />
          }
        >
          <X className="size-4" />
          <span className="sr-only">Close node settings</span>
        </SheetClose>
      </div>
      <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 pl-11 text-xs text-muted-foreground">
        <Badge variant="secondary" className="h-5 rounded-md px-2 text-[11px]">
          {nodeTypeLabel(node)}
        </Badge>
        <span>{triggerLabel}</span>
        {readonly && <span>Read-only</span>}
        {node.joinMode === EDITOR_NODE_KIND.ANY_JOIN && (
          <span className="text-warning">Any-join</span>
        )}
      </div>
    </SheetHeader>
  );
}
