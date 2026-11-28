import { BUILD_MODAL_ACTION } from "../constants/buildModalActions";
import type { ExecutionMode } from "@/constants/execution";
import type {
  StartContractField,
  StartContractValidationFailure,
} from "@/modules/startContract/types";

export type BuildModalAction =
  | {
      type: typeof BUILD_MODAL_ACTION.REPO_SELECTED;
      repoId: string;
    }
  | {
      type: typeof BUILD_MODAL_ACTION.TEMPLATE_SELECTED;
      templateId: string;
    }
  | {
      type: typeof BUILD_MODAL_ACTION.EXECUTION_MODE_SELECTED;
      executionMode: ExecutionMode;
    }
  | {
      type: typeof BUILD_MODAL_ACTION.START_VALUE_CHANGED;
      templateId: string;
      fields: StartContractField[];
      fieldKey: string;
      value: unknown;
    }
  | {
      type: typeof BUILD_MODAL_ACTION.START_VALIDATION_FAILED;
      failure: StartContractValidationFailure;
    }
  | {
      type: typeof BUILD_MODAL_ACTION.START_ERROR_CLEARED;
    };
