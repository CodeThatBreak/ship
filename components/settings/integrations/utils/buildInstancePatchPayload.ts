import type { InstanceRow } from '@/types/settings';
import { INSTANCE_SURFACE, type InstanceSurface } from '../constants/providers';
import { parseLabels } from './parseLabels';

/** Edit-modal draft: raw field text before PATCH normalization. */
export type InstanceEditDraft = {
  /** instance label (the `name` field shown as the card title) */
  name: string;
  baseUrl: string;
  /** blank = keep the stored token (backend contract) */
  token: string;
  /** task instances only */
  email?: string;
  /** git hosts only: comma-separated MR labels */
  labelsText?: string;
};

const normalizeBaseUrl = (value: string): string => value.trim().replace(/\/+$/, '');

/**
 * Build the PATCH body for editing one instance: the label always rides
 * along (a trimmed empty string clears it — the card falls back to the
 * URL), while URL/email are sent only when changed and a blank token is
 * omitted entirely so the stored credential is kept. Git-host edits
 * always send the parsed `labels` list (possibly empty = cleared).
 */
export function buildInstancePatchPayload(
  surface: InstanceSurface,
  instance: InstanceRow,
  draft: InstanceEditDraft
): Record<string, unknown> {
  const payload: Record<string, unknown> = { name: draft.name.trim() };

  const baseUrl = normalizeBaseUrl(draft.baseUrl);
  if (baseUrl !== normalizeBaseUrl(instance.baseUrl)) {
    payload.baseUrl = baseUrl;
  }

  const token = draft.token.trim();
  if (token) {
    payload.token = token;
  }

  if (surface === INSTANCE_SURFACE.TASK) {
    const email = (draft.email ?? '').trim();
    if (email && email !== (instance.email ?? '')) {
      payload.email = email;
    }
  } else {
    payload.labels = parseLabels(draft.labelsText);
  }

  return payload;
}

/** The instance's current MR labels, whichever field name the surface uses. */
export function instanceLabelsOf(instance: InstanceRow): string[] {
  if (instance.labels !== undefined) return instance.labels;
  return instance.defaultLabels ?? [];
}
