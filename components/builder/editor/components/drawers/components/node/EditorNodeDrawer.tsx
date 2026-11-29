'use client';
/**
 * The node configurator drawer: identity header, shared configuration body,
 * and destructive action kept out of the editing flow.
 */
import {
  Sheet,
  SheetBody,
  SheetContent,
} from '@/components/ui/sheet';
import {
  NodeConfiguratorBody,
  type IncomingLink,
} from '@/components/templateEditor/components/configurator/NodeConfigurator';
import type {
  EditorNode,
  TaskProviderInfo,
  EditorNodePatch,
} from '@/components/templateEditor/types';
import type { TriggerField } from '../../../../hooks/useInstanceContracts';
import { EditorNodeDrawerFooter } from './components/EditorNodeDrawerFooter';
import { EditorNodeDrawerHeader } from './components/EditorNodeDrawerHeader';

export interface EditorNodeDrawerProps {
  open: boolean;
  node: EditorNode | null;
  /** The incoming edges drive the Inputs tab's upstream pickers. */
  incoming: IncomingLink[];
  /** An isolated node can't be configured yet. */
  locked: boolean;
  taskFields: TaskProviderInfo['contextFields'];
  triggerFields: TriggerField[];
  /** Refs underlined in the prompt editor by the linter. */
  invalidRefs?: Record<string, string>;
  /** The linter's problems for this node. */
  problems?: string[];
  templateId: string;
  readonly: boolean;
  /** Close the drawer through outside click or Escape. */
  onClose: () => void;
  /** Apply a node-field patch. */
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
  return (
    <Sheet
      open={open}
      onOpenChange={nextOpen => {
        if (!nextOpen) onClose();
      }}
    >
      {node && (
        <SheetContent
          className="w-full sm:w-[640px] sm:max-w-[calc(100vw-18rem)]"
          showCloseButton={false}
        >
          <EditorNodeDrawerHeader
            node={node}
            readonly={readonly}
            onPatch={onPatch}
          />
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
          <EditorNodeDrawerFooter
            node={node}
            readonly={readonly}
            onRemove={onRemove}
          />
        </SheetContent>
      )}
    </Sheet>
  );
}
