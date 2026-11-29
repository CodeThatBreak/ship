"use client";

import { AlertTriangle } from "lucide-react";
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
import type { PipelineConfigFormState } from "../../types/pipelineConfigDialog";
import { PipelineConfigFields } from "./PipelineConfigFields";

export interface PipelineConfigDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  form: PipelineConfigFormState;
}

function formError(form: PipelineConfigFormState): string | null {
  if (form.submissionError) return form.submissionError;
  if (form.validationError?.field === "form") {
    return form.validationError.message;
  }
  return null;
}

export function PipelineConfigDialog({
  open,
  onOpenChange,
  form,
}: PipelineConfigDialogProps) {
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
            <DialogTitle>Configure CI pipeline</DialogTitle>
            <DialogDescription>
              Changes apply to this flow&apos;s next pipeline run. The template is not changed.
            </DialogDescription>
          </DialogHeader>

          <ScrollArea className="min-h-0">
            <div className="grid gap-6 px-5 py-4">
              {error && (
                <Alert variant="destructive">
                  <AlertTriangle size={16} className="shrink-0" />
                  <span className="flex-1">{error}</span>
                </Alert>
              )}
              <PipelineConfigFields form={form} />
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
              {disabled ? <Spinner className="size-3.5" /> : null}
              Save config
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
