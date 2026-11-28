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

/** The focused start form, mounted only when a value needs attention. */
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
  onSubmit,
}: {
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
  onSubmit: () => void;
}) {
  const requiredFields = fields.filter((field) => field.required);
  const optionalFields = fields.filter((field) => !field.required);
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
          <DialogHeader className="pr-12 pt-5 pb-3 px-5">
            <DialogTitle>{title}</DialogTitle>
            <DialogDescription>
              Required values are checked before the flow starts. Defaults and saved values are
              already filled in.
            </DialogDescription>
          </DialogHeader>

          <ScrollArea className="min-h-0">
            <div className="grid gap-5 px-5 py-4">
              {formError && (
                <Alert variant="destructive">
                  <AlertTriangle size={16} className="shrink-0" />
                  <span className="flex-1">{formError}</span>
                </Alert>
              )}

              {requiredFields.length > 0 && (
                <section className="grid gap-3">
                  <h3 className="text-xs font-medium text-muted-foreground m-0">Required</h3>
                  {requiredFields.map((field) => (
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
                </section>
              )}

              {optionalFields.length > 0 && (
                <section className="grid gap-3 border-t border-border pt-4">
                  <h3 className="text-xs font-medium text-muted-foreground m-0">Optional</h3>
                  {optionalFields.map((field) => (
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
                </section>
              )}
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
