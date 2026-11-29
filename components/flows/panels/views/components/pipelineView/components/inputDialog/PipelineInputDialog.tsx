"use client";

import { Eye } from "lucide-react";
import { ErrorMessage } from "@/components/shared/ErrorMessage";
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
import type { PipelineInputFormState } from "../../types/pipelineInput";
import { PipelineInputFields } from "./PipelineInputFields";

export interface PipelineInputDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  form: PipelineInputFormState;
  done: boolean;
}

function formError(form: PipelineInputFormState): string | null {
  if (form.submissionError) return form.submissionError;
  if (form.validationError?.field === "form") {
    return form.validationError.message;
  }
  return null;
}

function submitLabel(form: PipelineInputFormState, done: boolean): string {
  if (form.isSubmitting) return "Checking…";
  const branch = form.values.branch;
  if (typeof branch === "string" && branch.trim()) return "Watch branch";
  return done ? "Re-check pipeline" : "Check pipeline";
}

export function PipelineInputDialog({
  open,
  onOpenChange,
  form,
  done,
}: PipelineInputDialogProps) {
  const error = formError(form);
  const disabled = form.isSubmitting;

  return (
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => {
        if (!disabled) onOpenChange(nextOpen);
      }}
    >
      <DialogContent
        className="max-h-[calc(100dvh-2rem)] gap-0 overflow-hidden p-0 sm:max-w-[560px]"
        showCloseButton={!disabled}
      >
        <form
          noValidate
          className="grid max-h-[calc(100dvh-2rem)] min-h-0 grid-rows-[auto_minmax(0,1fr)_auto] overflow-hidden"
          aria-busy={disabled}
          onSubmit={(event) => {
            event.preventDefault();
            void form.submit();
          }}
        >
          <DialogHeader className="border-b border-border pr-12 pt-5 pb-3 px-5">
            <DialogTitle>{done ? "Re-check pipeline" : "Check pipeline"}</DialogTitle>
            <DialogDescription>
              Choose the merge request and add optional guidance for automatic fix runs.
            </DialogDescription>
          </DialogHeader>

          <ScrollArea className="min-h-0">
            <div className="grid gap-5 px-5 py-4">
              {error && (
                <ErrorMessage
                  title="Unable to check the pipeline"
                  message={error}
                />
              )}
              <PipelineInputFields form={form} />
            </div>
          </ScrollArea>

          <DialogFooter className="border-t border-border px-5 py-4">
            <Button
              type="button"
              variant="outline"
              disabled={disabled}
              onClick={() => onOpenChange(false)}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={disabled}>
              {disabled ? <Spinner className="size-3.5" /> : <Eye size={14} />}
              {submitLabel(form, done)}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
