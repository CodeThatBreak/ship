import { BUILD_MODAL_ACTION } from '../constants/buildModalActions';
import type { BuildModalAction } from '../types/buildModalActions';
import type { BuildModalDefaults, BuildModalState } from '../types/buildModal';
import { prefillStartContractValues } from '@/modules/startContract/utils';

export function createInitialBuildModalState(defaults: BuildModalDefaults): BuildModalState {
  return {
    repoId: '',
    executionMode: defaults.defaultMode,
    templateId: defaults.defaultTemplateId,
    startValuesByTemplate: {},
    startError: null,
  };
}

export function buildModalReducer(state: BuildModalState, action: BuildModalAction): BuildModalState {
  switch (action.type) {
    case BUILD_MODAL_ACTION.REPO_SELECTED:
      return { ...state, repoId: action.repoId };

    case BUILD_MODAL_ACTION.TEMPLATE_SELECTED:
      return {
        ...state,
        templateId: action.templateId,
        startError: null,
      };

    case BUILD_MODAL_ACTION.EXECUTION_MODE_SELECTED:
      return { ...state, executionMode: action.executionMode };

    case BUILD_MODAL_ACTION.START_VALUE_CHANGED: {
      const currentValues = state.startValuesByTemplate[action.templateId];
      const values = currentValues ?? prefillStartContractValues(action.fields);
      const startError =
        !state.startError || !state.startError.fieldKey || state.startError.fieldKey === action.fieldKey
          ? null
          : state.startError;

      return {
        ...state,
        startValuesByTemplate: {
          ...state.startValuesByTemplate,
          [action.templateId]: {
            ...values,
            [action.fieldKey]: action.value,
          },
        },
        startError,
      };
    }

    case BUILD_MODAL_ACTION.START_VALIDATION_FAILED:
      return { ...state, startError: action.failure };

    case BUILD_MODAL_ACTION.START_ERROR_CLEARED:
      return { ...state, startError: null };

    default:
      return state;
  }
}
