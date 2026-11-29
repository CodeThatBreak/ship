'use client';

import { useCallback } from 'react';
import { NODE_TRIGGER_TYPE } from '@/constants/flow';
import { PanelShell } from '@/components/flows/panels/components/shell/PanelShell';
import { StartViewContent } from './components/StartViewContent';
import { StartValuesDialog } from './components/startViewDialog/StartValuesDialog';
import { useStartValuesDialog } from './components/startViewDialog/hooks/useStartValuesDialog';
import {
  START_VIEW_CTA_ACTION,
  type StartViewCtaAction,
} from './constants/startViewCta';
import { START_VIEW_CONTENT_VARIANT, START_VIEW_PHASE } from './constants/startViewPhases';
import { buildStartViewActions } from './utils/getStartActions';
import { getStartViewPhase } from './utils/startViewPhase';

function assertNeverAction(action: never): never {
  throw new Error(`Unhandled Start view action: ${String(action)}`);
}

/** Thin composition for the Start node's shell, state content, and values dialog. */
export default function StartViewPanel() {
  const {
    node,
    flow,
    fields,
    actionPending,
    needsInput,
    missingRequiredCount,
    start,
    open,
    dialogOpen,
    onDialogOpenChange,
    formState,
  } = useStartValuesDialog();

  const output = node.output ?? {};
  const phase = getStartViewPhase(
    node.status,
    Object.keys(output).length > 0,
    node.trigger?.type,
  );
  const approvalStart = node.trigger?.type === NODE_TRIGGER_TYPE.APPROVAL;

  const actions = buildStartViewActions({
    phase,
    actionPending,
    needsInput,
    missingRequiredCount,
    approvalStart,
    hasFields: fields.length > 0,
  });

  const handleStartViewAction = useCallback(
    (actionId: StartViewCtaAction) => {
      switch (actionId) {
        case START_VIEW_CTA_ACTION.START:
          start();
          return;
        case START_VIEW_CTA_ACTION.EDIT_VALUES:
          open();
          return;
        default:
          return assertNeverAction(actionId);
      }
    },
    [start, open]
  );

  return (
    <>
      <PanelShell
        node={node}
        flow={flow}
        hideFailed
        runningLabel="Starting the flow…"
        contentVariant={START_VIEW_CONTENT_VARIANT[phase]}
      >
        <StartViewContent
          phase={phase}
          approvalStart={approvalStart}
          needsInput={needsInput}
          missingRequiredCount={missingRequiredCount}
          fieldCount={fields.length}
          actions={actions}
          onAction={handleStartViewAction}
          output={output}
          nodeKey={node.nodeKey}
        />
      </PanelShell>
      <StartValuesDialog
        open={dialogOpen}
        onOpenChange={onDialogOpenChange}
        fields={fields}
        form={formState}
        failed={phase === START_VIEW_PHASE.FAILED}
        approvalStart={approvalStart}
        missingRequiredCount={missingRequiredCount}
      />
    </>
  );
}
