import { START_VIEW_ACTION } from "../constants/startViewActions";
import type { StartViewAction } from "../types/startViewActions";
import type { StartViewDefaults, StartViewState } from "../types/startView";
import { prefillStartValues } from "../../../utils/startValues";

export function createInitialStartViewState(defaults: StartViewDefaults): StartViewState {
  return {
    values: prefillStartValues(defaults.node, defaults.fields, defaults.flowStartValues),
    dialogOpen: false,
    validationError: null,
    submissionError: null,
  };
}

export function startViewReducer(state: StartViewState, action: StartViewAction): StartViewState {
  switch (action.type) {
    case START_VIEW_ACTION.START_VALUE_CHANGED:
      return {
        ...state,
        values: { ...state.values, [action.key]: action.value },
        validationError: null,
        submissionError: null,
      };

    case START_VIEW_ACTION.VALUES_DIALOG_OPENED:
      return {
        ...state,
        dialogOpen: true,
        validationError: action.failure,
        submissionError: null,
      };

    case START_VIEW_ACTION.VALUES_DIALOG_OPEN_CHANGED:
      if (!action.open) {
        return {
          ...state,
          dialogOpen: false,
          validationError: null,
          submissionError: null,
        };
      }
      return { ...state, dialogOpen: true };

    case START_VIEW_ACTION.SUBMISSION_STARTED:
      return { ...state, submissionError: null };

    case START_VIEW_ACTION.SUBMISSION_SUCCEEDED:
      return { ...state, dialogOpen: false, validationError: null };

    case START_VIEW_ACTION.SUBMISSION_FAILED:
      return { ...state, submissionError: action.message };

    default:
      return state;
  }
}
