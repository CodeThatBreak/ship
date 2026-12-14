'use client';
/**
 * The node's Configure dialog (task 05): edits THIS flow's config snapshot
 * (`nodes.config`) for a not-yet-started node — the engine accepts the edit
 * only while the node is `pending`/`failed` (everything else rejects with a
 * 409) and the next run re-reads the edited snapshot. The draft is the
 * snapshot's JSON: the def's typed knobs are validated server-side by
 * `parseRunConfig`, so a bad value surfaces as the server's message next to
 * the draft instead of being guessed at here.
 */
import { useState } from 'react';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Spinner } from '@/components/ui/spinner';
import { Textarea } from '@/components/ui/textarea';
import { errorMessageOf } from '@/hooks/fetchJson';
import { FLOW_ACTION } from '@/constants/flow';
import type { Node } from '@/types/flow';
import { useFlowMutation } from '../../../hooks/useFlowMutation';
import { panelTitle } from '../../utils/panelTitle';

export const ConfigureNodeDialog = ({ flowId, node, onClose }: { flowId: string; node: Node; onClose: () => void }) => {
  const [draft, setDraft] = useState(() => JSON.stringify(node.config ?? {}, null, 2));
  const [draftError, setDraftError] = useState<string | null>(null);
  const mutation = useFlowMutation({ flowId });

  const save = async () => {
    let config: unknown;
    try {
      config = JSON.parse(draft);
    } catch {
      setDraftError('config is not valid JSON');
      return;
    }
    if (config == null || typeof config !== 'object' || Array.isArray(config)) {
      setDraftError('config must be a JSON object');
      return;
    }
    setDraftError(null);
    try {
      await mutation.mutateAsync({ action: FLOW_ACTION.SET_NODE_CONFIG, nodeKey: node.nodeKey, config });
      onClose();
    } catch {
      // the failure surfaces on `mutation.error` below, next to the draft
    }
  };

  const serverError = errorMessageOf(mutation.error);

  return (
    <Dialog
      open
      onOpenChange={open => {
        if (!open) onClose();
      }}
    >
      <DialogContent className="max-h-[calc(100dvh-2rem)] gap-0 overflow-hidden p-0 sm:max-w-[560px]">
        <div className="grid max-h-[calc(100dvh-2rem)] min-h-0 grid-rows-[auto_minmax(0,1fr)_auto] overflow-hidden">
          <DialogHeader className="border-b border-border pr-12 pt-5 pb-3 px-5">
            <DialogTitle>Configure {panelTitle(node)}</DialogTitle>
          </DialogHeader>
          <ScrollArea className="min-h-0">
            <div className="grid gap-3 px-5 py-4">
              <p className="text-[12.5px] text-muted-foreground m-0">
                Edits this flow&apos;s config snapshot. The node picks the change up on its next run.
              </p>
              {(draftError || serverError) && <Alert variant="destructive">{draftError ?? serverError}</Alert>}
              <Textarea
                aria-label="Node config snapshot"
                rows={12}
                className="max-h-[55dvh] min-h-[240px] font-mono text-[12.5px]"
                value={draft}
                onChange={e => setDraft(e.target.value)}
              />
            </div>
          </ScrollArea>
          <DialogFooter className="border-t border-border px-5 py-4">
            <Button variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button onClick={() => void save()} disabled={mutation.isPending}>
              {mutation.isPending ? <Spinner /> : null}
              Save config
            </Button>
          </DialogFooter>
        </div>
      </DialogContent>
    </Dialog>
  );
};
