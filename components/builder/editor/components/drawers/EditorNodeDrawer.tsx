'use client';
/**
 * The node configurator drawer: a compact identity header, the shared
 * NodeConfiguratorBody, and the destructive action kept out of the editing flow.
 */
import { Trash2, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { InputGroup, InputGroupInput } from '@/components/ui/input-group';
import {
  Sheet,
  SheetBody,
  SheetClose,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';
import {
  NodeConfiguratorBody,
  type IncomingLink,
} from '@/components/templateEditor/components/configurator/NodeConfigurator';
import {
  describeTrigger,
  nodeLabel,
  type EditorNode,
  type TaskProviderInfo,
  type EditorNodePatch,
} from '@/components/templateEditor/types';
import { iconForIconName } from '@/components/templateEditor/icons';
import { EDITOR_NODE_KIND } from '../../constants/editorGraph';
import { NODE_TYPE_LABELS } from '../../constants/editorLabels';
import type { TriggerField } from '../../hooks/useInstanceContracts';

function nodeTypeLabel(node: EditorNode): string {
  const kind = node.kind ?? EDITOR_NODE_KIND.BUILTIN;
  return NODE_TYPE_LABELS[kind] ?? kind;
}

export interface EditorNodeDrawerProps {
  open: boolean;
  node: EditorNode | null;
  /** the incoming edges (the Inputs tab's upstream pickers) */
  incoming: IncomingLink[];
  /** an isolated node can't be configured yet */
  locked: boolean;
  taskFields: TaskProviderInfo['contextFields'];
  triggerFields: TriggerField[];
  /** refs underlined in the prompt editor (the linter's problems) */
  invalidRefs?: Record<string, string>;
  /** the linter's problems for this node (the Problems list block) */
  problems?: string[];
  templateId: string;
  readonly: boolean;
  /** close the drawer (a click on the sheet's outside / Esc) */
  onClose: () => void;
  /** a node-field patch (name, config knobs, trigger, input remaps…) */
  onPatch: (patch: EditorNodePatch) => void;
  onRemove: (node: EditorNode) => void;
  registerPendingFlush?: (flush: () => void) => () => void;
}

export function EditorNodeDrawer({
  open,
  node,
  incoming,
  locked,
  taskFields,
  triggerFields,
  invalidRefs,
  problems,
  templateId,
  readonly,
  onClose,
  onPatch,
  onRemove,
  registerPendingFlush,
}: EditorNodeDrawerProps) {
  const NodeIcon = iconForIconName(node?.icon, node?.kind, node?.catalogName);
  return (
    <Sheet
      open={open}
      onOpenChange={(value) => {
        if (!value) onClose();
      }}
    >
      {node && (
        <SheetContent
          className="w-full sm:w-[640px] sm:max-w-[calc(100vw-18rem)]"
          showCloseButton={false}
        >
          <SheetHeader className="pr-12 pb-4">
            <SheetTitle className="sr-only">Node settings</SheetTitle>
            <SheetDescription className="sr-only">
              Configure how and when this node runs.
            </SheetDescription>
            <div className="flex min-w-0 items-center gap-2">
              <span className="inline-grid size-8 shrink-0 place-items-center rounded-lg border border-border bg-muted/40 text-muted-foreground">
                <NodeIcon className="size-4" />
              </span>
              {readonly ? (
                <span className="truncate text-[15px] font-semibold">{nodeLabel(node)}</span>
              ) : (
                <InputGroup className="h-9 min-w-0 flex-1 border-transparent bg-transparent shadow-none hover:border-border focus-within:border-ring">
                  <InputGroupInput
                    aria-label="Display name"
                    value={node.overrideLabel ?? ''}
                    placeholder={node.catalogName ?? node.key}
                    onChange={(event) =>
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
                    className="absolute top-4 right-4 text-muted-foreground"
                  />
                }
              >
                <X className="size-4" />
                <span className="sr-only">Close node settings</span>
              </SheetClose>
            </div>
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 pl-10 text-[11.5px] text-muted-foreground">
              <span>{nodeTypeLabel(node)}</span>
              <span aria-hidden="true">·</span>
              <span className="capitalize">{describeTrigger(node.trigger)}</span>
              {readonly && <span>Read-only</span>}
              {node.joinMode === EDITOR_NODE_KIND.ANY_JOIN && (
                <span className="text-warning">Any-join</span>
              )}
            </div>
          </SheetHeader>
          <SheetBody>
            <NodeConfiguratorBody
              node={node}
              incoming={incoming}
              locked={locked}
              taskFields={taskFields}
              triggerFields={triggerFields}
              invalidRefs={invalidRefs}
              templateId={templateId}
              problems={problems}
              readOnly={readonly}
              onChange={onPatch}
              registerPendingFlush={registerPendingFlush}
            />
          </SheetBody>
          {!readonly && (
            <SheetFooter className="justify-end">
              <Button
                variant="ghost"
                className="text-destructive hover:bg-destructive/10 hover:text-destructive"
                onClick={() => onRemove(node)}
              >
                <Trash2 size={13} /> Remove node
              </Button>
            </SheetFooter>
          )}
        </SheetContent>
      )}
    </Sheet>
  );
}
