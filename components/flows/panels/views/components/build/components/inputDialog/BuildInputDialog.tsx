"use client";

import { Play } from "lucide-react";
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
import { BUILD_DIALOG_COPY } from "../../constants/buildDialogCopy";
import type { BuildInputFormState } from "../../types/buildInputForm";
import { BuildPlanFields } from "./components/BuildPlanFields";

export interface BuildInputDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  form: BuildInputFormState;
}

export function BuildInputDialog({
  open,
  onOpenChange,
  form,
}: BuildInputDialogProps) {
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
            <DialogTitle>{BUILD_DIALOG_COPY.title}</DialogTitle>
            <DialogDescription>
              {BUILD_DIALOG_COPY.description}
            </DialogDescription>
          </DialogHeader>

          <ScrollArea className="min-h-0">
            <div className="grid gap-5 px-5 py-4">
              {form.submissionError && (
                <ErrorMessage
                  title={BUILD_DIALOG_COPY.errorTitle}
                  message={form.submissionError}
                />
              )}
              <BuildPlanFields form={form} />
            </div>
          </ScrollArea>

          <DialogFooter className="border-t border-border px-5 py-4">
            <Button
              type="button"
              variant="outline"
              disabled={disabled}
              onClick={() => onOpenChange(false)}
            >
              {BUILD_DIALOG_COPY.cancel}
            </Button>
            <Button
              type="submit"
              disabled={disabled}
              aria-label={BUILD_DIALOG_COPY.submit}
            >
              {disabled ? <Spinner className="size-3.5" /> : <Play size={14} />}
              {disabled ? BUILD_DIALOG_COPY.submitting : BUILD_DIALOG_COPY.submit}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
