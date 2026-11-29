"use client";

import { AlertTriangle, Play } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Spinner } from "@/components/ui/spinner";
import type { UseFormStateResult } from "@/hooks/useFormState";
import { StartFieldInput } from "@/modules/startContract/components/StartFieldInput";
import type {
  StartContractField,
  StartContractValidationFailure,
} from "@/modules/startContract/types";

type StartValuesForm = UseFormStateResult<
  Record<string, unknown>,
  StartContractValidationFailure
>;

export type StartValuesDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  fields: StartContractField[];
  form: StartValuesForm;
  failed: boolean;
  approvalStart: boolean;
  missingRequiredCount: number;
};

function getStartLabel(failed: boolean, approvalStart: boolean): string {
  if (failed) return "Start again";
  if (approvalStart) return "Approve & start";
  return "Start with values";
}

function getFormError(form: StartValuesForm): string | null {
  if (form.submissionError) return form.submissionError;
  if (!form.validationError || form.validationError.fieldKey) return null;
  return form.validationError.error;
}

/** The focused start form, opened explicitly or when validation needs attention. */
export function StartValuesDialog({
  open,
  onOpenChange,
  fields,
  form,
  failed,
  approvalStart,
  missingRequiredCount,
}: StartValuesDialogProps) {
  const formError = getFormError(form);
  const title = missingRequiredCount > 0 ? "Provide start values" : "Review start values";
  const description = approvalStart
    ? "Review or edit the values published when you approve this start. Required values are checked before approval."
    : "Review or edit the values published when the flow starts. Required values are checked before starting.";

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="max-h-[calc(100dvh-2rem)] gap-0 overflow-hidden p-0 sm:max-w-[560px]"
        showCloseButton={!form.isSubmitting}
      >
        <form
          className="grid max-h-[calc(100dvh-2rem)] min-h-0 grid-rows-[auto_minmax(0,1fr)_auto] overflow-hidden"
          aria-busy={form.isSubmitting}
          onSubmit={(event) => {
            event.preventDefault();
            void form.submit();
          }}
        >
          <DialogHeader className="border-b border-border pr-12 pt-5 pb-3 px-5">
            <DialogTitle>{title}</DialogTitle>
            <DialogDescription>{description}</DialogDescription>
          </DialogHeader>

          <ScrollArea className="min-h-0">
            <div className="grid gap-5 px-5 py-4">
              {formError && (
                <Alert variant="destructive">
                  <AlertTriangle size={16} className="shrink-0" />
                  <span className="flex-1">{formError}</span>
                </Alert>
              )}

              {fields.map((field) => (
                <StartFieldInput
                  key={field.key}
                  field={field}
                  value={form.values[field.key]}
                  onChange={form.setValue}
                  disabled={form.isSubmitting}
                  error={
                    form.validationError?.fieldKey === field.key
                      ? form.validationError.error
                      : undefined
                  }
                />
              ))}
            </div>
          </ScrollArea>

          <DialogFooter className="border-t border-border px-5 py-4">
            <Button
              type="button"
              variant="outline"
              disabled={form.isSubmitting}
              onClick={() => onOpenChange(false)}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={form.isSubmitting}>
              {form.isSubmitting ? <Spinner className="size-3.5" /> : <Play size={14} />}
              {getStartLabel(failed, approvalStart)}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
