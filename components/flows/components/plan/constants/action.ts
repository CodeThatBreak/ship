export const ACTION_TYPES = {
  /** the generic node approval — dispatched with the plan node's key */
  APPROVE: 'approve_node',
  RETRY_AGENT: 'retry',
  CANCEL_AGENT: 'cancel',

  SET_PLAN_STEP: 'set_plan_step',
  UPDATE_PLAN_STEPS: 'update_plan_steps',

  SELECT_VERSION: 'select_version',
} as const;
