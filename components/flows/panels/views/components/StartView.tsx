"use client";

import { useMemo, useState } from "react";
import { AlertTriangle, Braces, Play } from "lucide-react";
import { parseStartContract, validateAgainstContract } from "@/modules/startContract/utils";
import type { StartContractValidationFailure } from "@/modules/startContract/types";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { errorMessageOf } from "@/hooks/fetchJson";
import {
  FLOW_ACTION,
  FLOW_STATUS,
  isTerminalFlowStatus,
} from "@/constants/flow";
import { PanelShell } from "../../components/shell/PanelShell";
import { useNodePanel } from "../../context";
import { prefillStartValues } from "../utils/startValues";
import { StartPublishedVariables } from "./StartPublishedVariables";
import { StartValuesDialog } from "./StartValuesDialog";

/**
 * The flow entry panel (start node): a quiet status summary, a focused form
 * only when a contract value needs attention, and the published variables
 * once the node is done. Recorded values and authored defaults start directly;
 * manual/approval flows ask here only when validation fails.
 */
export default function StartView() {
  const { flow, node, actionAsync, actionPending, resetAction } = useNodePanel();
  const fields = useMemo(() => parseStartContract(node.config ?? {}), [node.config]);
  const [values, setValues] = useState<Record<string, unknown>>(() =>
    prefillStartValues(node, fields, flow.startValues),
  );
  const [dialogOpen, setDialogOpen] = useState(false);
  const [validationError, setValidationError] =
    useState<StartContractValidationFailure | null>(null);
  const [submissionError, setSubmissionError] = useState<string | null>(null);

  const pending = node.status === FLOW_STATUS.PENDING;
  const failed = node.status === FLOW_STATUS.FAILED;
  const done = isTerminalFlowStatus(node.status);
  const output = node.output ?? {};
  const validation = useMemo(() => validateAgainstContract(fields, values), [fields, values]);
  const needsInput = !validation.ok;
  const canStart = (pending || failed) && !actionPending;
  const requiredCount = fields.filter((field) => field.required).length;
  const missingRequiredCount = fields.filter(
    (field) =>
      field.required &&
      (values[field.key] === undefined ||
        values[field.key] === null ||
        values[field.key] === ""),
  ).length;

  const runStart = async (input: Record<string, unknown>) => {
    setSubmissionError(null);
    resetAction();
    try {
      await actionAsync(FLOW_ACTION.RUN_NODE, {
        nodeKey: node.nodeKey,
        input: fields.length ? input : undefined,
      });
      setDialogOpen(false);
      setValidationError(null);
    } catch (error) {
      setSubmissionError(
        errorMessageOf(error) ?? "The flow could not be started. Try again.",
      );
    }
  };

  const handleStart = () => {
    if (!canStart) return;
    if (!validation.ok) {
      setSubmissionError(null);
      setValidationError(validation);
      setDialogOpen(true);
      return;
    }
    void runStart(validation.values);
  };

  const setValue = (key: string, value: unknown) => {
    setValues((current) => ({ ...current, [key]: value }));
    setValidationError(null);
    setSubmissionError(null);
  };

  const handleDialogOpenChange = (open: boolean) => {
    if (actionPending) return;
    setDialogOpen(open);
    if (!open) {
      setValidationError(null);
      setSubmissionError(null);
    }
  };

  const startLabel = failed
    ? "Start again"
    : needsInput
      ? missingRequiredCount > 0
        ? "Provide values & start"
        : "Review values & start"
      : "Start flow";

  const helperText =
    fields.length === 0
      ? "No contract declared — starting publishes nothing."
      : needsInput
        ? missingRequiredCount > 0
          ? `${missingRequiredCount} required ${missingRequiredCount === 1 ? "value needs" : "values need"} your input.`
          : "A contract value needs review before the flow can start."
        : failed
          ? "Contract values are ready — start again when you are ready."
          : "Contract values are ready — no form is needed.";

  const footer = (pending || failed) && (
    <>
      <span className="hidden text-xs text-muted-foreground sm:block">{helperText}</span>
      <div className="hidden flex-1 sm:block" />
      <Button className="ml-auto" onClick={handleStart} disabled={!canStart}>
        <Play size={14} /> {startLabel}
      </Button>
    </>
  );

  return (
    <>
      <PanelShell
        node={node}
        flow={flow}
        hideFailed
        runningLabel="Starting the flow…"
        footer={footer}
      >
        {failed && (
          <Alert variant="destructive" className="mb-3.5">
            <AlertTriangle size={16} className="shrink-0" />
            <span className="flex-1">
              The start contract wasn&apos;t satisfied. Review any requested values and start again.
            </span>
          </Alert>
        )}

        {fields.length === 0 && !done && (
          <p className="text-muted-foreground text-[13px] m-0">
            This flow&apos;s start node declares no contract — it finishes immediately and the branch
            trigger on it decides when the rest begins.
          </p>
        )}

        {(pending || failed) && fields.length > 0 && (
          <section className="grid gap-2">
            <h3 className="text-[13px] font-semibold m-0 flex items-center gap-1.5">
              <Braces size={13} /> Start contract
            </h3>
            <p className="text-muted-foreground text-[13px] m-0">
              {fields.length} {fields.length === 1 ? "field" : "fields"} · {requiredCount} required
            </p>
            <p className="text-muted-foreground text-[12.5px] m-0">
              {needsInput
                ? "Start will ask only for the values that need attention."
                : failed
                  ? "Saved values and defaults are ready for another start."
                  : "Saved values and defaults are ready — no form is needed."}
            </p>
          </section>
        )}

        {done && <StartPublishedVariables output={output} nodeKey={node.nodeKey} />}
      </PanelShell>

      <StartValuesDialog
        open={dialogOpen}
        onOpenChange={handleDialogOpenChange}
        fields={fields}
        values={values}
        onChange={setValue}
        validationError={validationError}
        submissionError={submissionError}
        submitting={actionPending}
        startLabel={failed ? "Start again" : "Start flow"}
        title={missingRequiredCount > 0 ? "Provide start values" : "Review start values"}
        onSubmit={handleStart}
      />
    </>
  );
}
