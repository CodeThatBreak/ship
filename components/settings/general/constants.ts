// ── General settings feature constants (AGENTS.md §1.6) ─────────────────────

import { Cloud, Cpu, FolderGit2, type LucideIcon } from 'lucide-react';

import { RUN_MODE } from '@/constants/execution';

/** Per-mode icon. The cascade itself is data-driven from `settings.harnesses`
 *  — this only maps a mode value onto presentation. */
export const EXECUTION_MODE_META: Record<string, { icon: LucideIcon }> = {
  [RUN_MODE.CLOUD]: { icon: Cloud },
  [RUN_MODE.LOCAL]: { icon: FolderGit2 },
};

/** Icon for mode values without dedicated artwork (data-driven cascade). */
export const MODE_FALLBACK_ICON: LucideIcon = Cpu;

/** Fallback note shown when the model catalog is unreachable. */
export const MODEL_FALLBACK_NOTE = 'model catalog unavailable — showing built-in list';

/** Concrete secret name used to show the interpolation token in help text. */
export const SECRET_EXAMPLE_NAME = 'TOKEN_NAME';

/** Mask shown instead of a secret value (values are write-only). */
export const SECRET_MASK = '••••';

/** Fixed-length mask shown for a set secret in the secrets list. The length
 *  never varies — values are write-only, so it must not leak the real one. */
export const SECRET_VALUE_MASK = '••••••••••••••••';

/** Placeholders for the add/edit secret form. */
export const SECRET_PLACEHOLDER = {
  NAME: 'NAME (e.g. SLACK_WEBHOOK)',
} as const;

/** Modal titles for the add / edit secret forms. */
export const SECRET_MODAL_TITLE = {
  ADD: 'Add secret',
  EDIT: 'Edit secret',
} as const;

/** Titles for the error toasts raised when a secret save/delete fails. */
export const SECRET_ERROR_TOAST_TITLE = {
  SAVE: "Couldn't save secret",
  DELETE: "Couldn't delete secret",
} as const;

/** Title for the error toast raised when the HTTP allowlist save fails. */
export const ALLOWLIST_ERROR_TOAST_TITLE = "Couldn't save HTTP allowlist";

/** How long an error toast stays up before dismissing itself. */
export const ERROR_TOAST_TIMEOUT_MS = 8000;

/** HTTP allowlist textarea placeholder (one hostname per line). */
export const ALLOWLIST_PLACEHOLDER = 'hooks.slack.com\napi.github.com';

/** Section ids of the general settings page — nav targets for the overlay-form rail. */
export const GENERAL_FORM_SECTION_ID = {
  STATUS: 'status',
  EXECUTION: 'agent-execution',
  CUSTOM_NODES: 'custom-nodes',
} as const;

export type GeneralFormSectionId = (typeof GENERAL_FORM_SECTION_ID)[keyof typeof GENERAL_FORM_SECTION_ID];
