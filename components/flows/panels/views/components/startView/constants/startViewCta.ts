export const START_VIEW_CTA_ACTION = {
  START: "start",
  EDIT_VALUES: "editValues",
  APPROVE: "approve",
} as const;

export type StartViewCtaAction =
  (typeof START_VIEW_CTA_ACTION)[keyof typeof START_VIEW_CTA_ACTION];
