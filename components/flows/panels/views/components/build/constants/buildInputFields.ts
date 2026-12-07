import type { BuildInputField } from '../types/buildInputFormTypes';

/** The run-input dialog's field keys (§2.7) — the form values and the
 *  validation errors address fields by these, never by raw strings. */
export const BUILD_INPUT_FIELD_KEY = {
  PLAN: 'plan',
  BRANCH: 'branch',
} as const;

/** The plan field's inline validation copy — trim-empty fails here, before
 *  the engine's own `plan is required for a build` contract does. */
export const BUILD_PLAN_REQUIRED_MESSAGE = 'Describe what to build — the plan feeds the build run.';

/** Run-input contract for the build modal; add future build inputs here. */
export const BUILD_INPUT_FIELDS: readonly BuildInputField[] = [
  {
    key: BUILD_INPUT_FIELD_KEY.PLAN,
    label: 'Plan',
    type: 'textarea',
    description: 'What the build agent should implement — this plan feeds the build run.',
    placeholder: 'Describe the change to implement.',
    required: true,
  },
  {
    key: BUILD_INPUT_FIELD_KEY.BRANCH,
    label: 'Branch fact name',
    type: 'text',
    description:
      'Optional — build on a named branch fact instead of a computed branch; its existing merge request is reused.',
    placeholder: 'external-branch',
  },
];
