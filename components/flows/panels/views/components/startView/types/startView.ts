import type { StartContractField, StartContractValidationFailure } from "@/modules/startContract/types";
import type { FlowData, Node } from "@/types/flow";
import type { PanelContentVariant } from "@/components/flows/panels/components/shell/PanelShell";
import type { StartValuesDialogProps } from "../../StartValuesDialog";
import type { StartViewContentProps } from "./startViewComponents";

export interface StartViewDefaults {
  node: Node;
  fields: StartContractField[];
  flowStartValues?: Record<string, unknown>;
}

export interface StartViewState {
  values: Record<string, unknown>;
  dialogOpen: boolean;
  validationError: StartContractValidationFailure | null;
  submissionError: string | null;
}

export interface StartValuesDialogController {
  node: Node;
  flow: FlowData;
  fields: StartContractField[];
  actionPending: boolean;
  needsInput: boolean;
  missingRequiredCount: number;
  start: () => void;
  open: () => void;
}

export type StartValuesDialogStateProps = Omit<
  StartValuesDialogProps,
  "startLabel" | "title" | "description"
>;

export interface StartValuesDialogResult {
  controller: StartValuesDialogController;
  dialogProps: StartValuesDialogStateProps;
}

export interface StartViewModel {
  node: Node;
  flow: FlowData;
  contentVariant: PanelContentVariant;
  content: StartViewContentProps;
  dialogProps: StartValuesDialogProps;
}
