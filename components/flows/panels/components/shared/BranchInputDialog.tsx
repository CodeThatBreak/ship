"use client";
/**
 * The panels' shared run-input dialog for the single optional branch lever
 * (review-standalone-flows.md H1, resolve C-R1 — both features attach an
 * external MR by naming its branch). The footer stays action-only (the
 * pipeline modal convention) and every run affordance opens this dialog
 * instead of embedding an input. Copy is feature-provided; the shell, the
 * pending/error handling, and the submit contract are shared.
 */
import { useEffect, useState } from "react";
import type { LucideIcon } from "lucide-react";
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
import { Input } from "@/components/ui/input";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Spinner } from "@/components/ui/spinner";
import { formErrorMessage } from "@/hooks/useFormState";

export interface BranchInputDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description: string;
  /** The submit button's label while idle. */
  submitLabel: string;
  /** The submit button's label while the submission is in flight. */
  submittingLabel: string;
  /** The branch input's accessible name. */
  branchAriaLabel: string;
  /** The branch input's visible placeholder. */
  branchPlaceholder: string;
  /** The inline error alert's title (the message is the thrown error's). */
  errorTitle: string;
  /** External pending signal (the node's run or the context action) — disables the dialog. */
  pending: boolean;
  icon?: LucideIcon;
  /** Dispatches the feature's action. Resolve → the parent closes the dialog. */
  onSubmit: (branch: string) => Promise<void>;
}

export function BranchInputDialog({
  open,
  onOpenChange,
  title,
  description,
  submitLabel,
  submittingLabel,
  branchAriaLabel,
  branchPlaceholder,
  errorTitle,
  pending,
  icon: Icon = Play,
  onSubmit,
}: BranchInputDialogProps) {
  const [branch, setBranch] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submissionError, setSubmissionError] = useState<string | null>(null);

  // a closed dialog forgets its draft — the next open starts from the
  // flow's current truth, not the previous attempt's input
  useEffect(() => {
    if (!open) {
      setBranch("");
      setSubmissionError(null);
    }
  }, [open]);

  const disabled = pending || isSubmitting;

  const submit = async (): Promise<void> => {
    if (disabled) return;
    setIsSubmitting(true);
    setSubmissionError(null);
    try {
      await onSubmit(branch);
    } catch (error) {
      setSubmissionError(formErrorMessage(error));
    } finally {
      setIsSubmitting(false);
    }
  };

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
            void submit();
          }}
        >
          <DialogHeader className="border-b border-border pr-12 pt-5 pb-3 px-5">
            <DialogTitle>{title}</DialogTitle>
            <DialogDescription>{description}</DialogDescription>
          </DialogHeader>

          <ScrollArea className="min-h-0">
            <div className="grid gap-5 px-5 py-4">
              {submissionError && (
                <ErrorMessage title={errorTitle} message={submissionError} />
              )}
              <Input
                aria-label={branchAriaLabel}
                placeholder={branchPlaceholder}
                className="h-9 font-mono text-xs"
                value={branch}
                onChange={(e) => setBranch(e.target.value)}
                disabled={disabled}
              />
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
            <Button type="submit" disabled={disabled} aria-label={submitLabel}>
              {disabled ? <Spinner className="size-3.5" /> : <Icon size={14} />}
              {disabled ? submittingLabel : submitLabel}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
