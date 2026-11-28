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
import { StartFieldInput } from "@/modules/startContract/components/StartFieldInput";
import type {
  StartContractField,
  StartContractValidationFailure,
} from "@/modules/startContract/types";

export type StartValuesDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  fields: StartContractField[];
  values: Record<string, unknown>;
  onChange: (key: string, value: unknown) => void;
  validationError: StartContractValidationFailure | null;
  submissionError: string | null;
  submitting: boolean;
  startLabel: string;
  title: string;
  description: string;
  onSubmit: () => void;
};

/** The focused start form, opened explicitly or when validation needs attention. */
export function StartValuesDialog({
  open,
  onOpenChange,
  fields,
  values,
  onChange,
  validationError,
  submissionError,
  submitting,
  startLabel,
  title,
  description,
  onSubmit,
}: StartValuesDialogProps) {
  const formError =
    submissionError ??
    (validationError?.fieldKey ? null : (validationError?.error ?? null));

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="max-h-[calc(100dvh-2rem)] gap-0 overflow-hidden p-0 sm:max-w-[560px]"
        showCloseButton={!submitting}
      >
        <form
          className="grid max-h-[calc(100dvh-2rem)] min-h-0 grid-rows-[auto_minmax(0,1fr)_auto] overflow-hidden"
          onSubmit={(event) => {
            event.preventDefault();
            onSubmit();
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
                  value={values[field.key]}
                  onChange={onChange}
                  error={
                    validationError?.fieldKey === field.key
                      ? validationError.error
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
              disabled={submitting}
              onClick={() => onOpenChange(false)}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={submitting}>
              {submitting ? <Spinner className="size-3.5" /> : <Play size={14} />}
              {startLabel}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
