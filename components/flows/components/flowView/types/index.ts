import type { FlowSummary } from '@/types/flows';
import { FLOWS_DIALOG_KIND } from '../constants';

/** The single confirm dialog currently open (`null` = none). Renders via `FlowsOverlay`. */
export type FlowsDialogState =
  | {
      kind: typeof FLOWS_DIALOG_KIND.DELETE;
      flow: FlowSummary;
      busy: boolean;
      errorMessage: string | null;
    }
  | {
      kind: typeof FLOWS_DIALOG_KIND.FINISH;
      flow: FlowSummary;
      busy: boolean;
      errorMessage: string | null;
    }
  | null;
