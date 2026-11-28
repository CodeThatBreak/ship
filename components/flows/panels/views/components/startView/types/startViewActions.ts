import { START_VIEW_ACTION } from '../constants/startViewActions';
import type { StartContractValidationFailure } from '@/modules/startContract/types';

export type StartViewAction =
  | {
      type: typeof START_VIEW_ACTION.START_VALUE_CHANGED;
      key: string;
      value: unknown;
    }
  | {
      type: typeof START_VIEW_ACTION.VALUES_DIALOG_OPENED;
      failure: StartContractValidationFailure | null;
    }
  | {
      type: typeof START_VIEW_ACTION.VALUES_DIALOG_OPEN_CHANGED;
      open: boolean;
    }
  | {
      type: typeof START_VIEW_ACTION.SUBMISSION_STARTED;
    }
  | {
      type: typeof START_VIEW_ACTION.SUBMISSION_SUCCEEDED;
    }
  | {
      type: typeof START_VIEW_ACTION.SUBMISSION_FAILED;
      message: string;
    };
