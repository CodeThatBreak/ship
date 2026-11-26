/**
 * The plan review layer: whole-plan diff machinery in
 * `components/flows/components/plan/utils/branchDiff.ts` — `pickWholeSteps`,
 * `computeWholePlanDiff`, the version-tab caption builder, and the comparator.
 *
 * Pure modules — no DB, no React; only the `@` alias (vitest.config.mts).
 */
import { describe, expect, it } from 'vitest';
import type { Artifact } from '@/types/flow';
import {
  diffPlanSteps,
  pickWholeSteps,
  computeWholePlanDiff,
  planTabCaption,
  type DiffStep,
} from '@/components/flows/components/plan/utils/branchDiff';
import { PLAN_TAB_CAPTION_MAX } from '@/components/flows/components/plan/constants/planConstants';

const art = (version: number, meta: unknown): Artifact => ({
  id: `art_${version}`,
  kind: 'plan',
  version,
  status: 'awaiting_approval',
  createdAt: '2026-10-29T00:00:00Z',
  meta: meta as Record<string, unknown>,
});

const step = (id: string, title: string): DiffStep => ({
  id,
  title,
  detail: 'd',
});

const V1 = [step('s0', 'Overview')];
const V2 = [step('s1', 'Auth setup'), step('s0', 'Overview'), step('s3', 'Billing page')];
const V3 = [
  step('s0', 'Overview'),
  step('s1', 'Auth setup with OAuth'),
  step('s4', 'Invoices export'),
];

const planSet = (latestMeta: unknown): Artifact[] => [art(1, { steps: V1 }), art(2, { steps: V2 }), art(3, latestMeta)];

describe('pickWholeSteps', () => {
  it('maps every whole-plan step', () => {
    expect(pickWholeSteps({ steps: V2 })).toMatchObject([
      { id: 's1', title: 'Auth setup' },
      { id: 's0', title: 'Overview' },
      { id: 's3', title: 'Billing page' },
    ]);
  });

  it('returns empty on non-array or missing steps', () => {
    expect(pickWholeSteps(undefined)).toEqual([]);
    expect(pickWholeSteps({ steps: 'nope' })).toEqual([]);
  });
});

describe('diffPlanSteps', () => {
  it('diffs by id across added, removed and changed', () => {
    const diff = diffPlanSteps(V2, V3);
    expect(diff).toEqual({
      added: [{ id: 's4', title: 'Invoices export', detail: 'd' }],
      removed: [{ id: 's3', title: 'Billing page', detail: 'd' }],
      changed: [
        {
          id: 's1',
          before: { id: 's1', title: 'Auth setup', detail: 'd' },
          after: { id: 's1', title: 'Auth setup with OAuth', detail: 'd' },
        },
      ],
    });
  });

  it('returns empty on identical input', () => {
    const diff = diffPlanSteps(V2, [...V2]);
    expect(diff.added).toHaveLength(0);
    expect(diff.removed).toHaveLength(0);
    expect(diff.changed).toHaveLength(0);
  });
});

describe('computeWholePlanDiff', () => {
  it('returns the exact v2→v3 change-set when the latest version carries refinedFrom', () => {
    const info = computeWholePlanDiff(planSet({ steps: V3, refinedFrom: { version: 2, source: 'chat' } }));
    expect(info).toEqual({
      fromVersion: 2,
      toVersion: 3,
      diff: {
        added: [{ id: 's4', title: 'Invoices export', detail: 'd', files: undefined }],
        removed: [{ id: 's3', title: 'Billing page', detail: 'd', files: undefined }],
        changed: [
          {
            id: 's1',
            before: { id: 's1', title: 'Auth setup', detail: 'd', files: undefined },
            after: { id: 's1', title: 'Auth setup with OAuth', detail: 'd', files: undefined },
          },
        ],
      },
    });
  });

  it('handles toggle-era versions: meta.feedback alone is a provenance mark', () => {
    const info = computeWholePlanDiff(planSet({ steps: V3, feedback: 'add OAuth' }));
    expect(info).not.toBeNull();
    expect(info?.fromVersion).toBe(2);
    expect(info?.diff.changed).toHaveLength(1);
  });

  it('returns null for a plain-start latest version (no refinedFrom, no feedback)', () => {
    expect(computeWholePlanDiff(planSet({ steps: V3 }))).toBeNull();
  });

  it('returns null when the from-version artifact is absent', () => {
    const plans = [art(1, { steps: V1 }), art(4, { steps: V3, refinedFrom: { version: 3, source: 'chat' } })];
    expect(computeWholePlanDiff(plans)).toBeNull();
  });

  it('returns null when the versions produced no change', () => {
    const info = computeWholePlanDiff(planSet({ steps: V2, refinedFrom: { version: 2, source: 'start' } }));
    expect(info).toBeNull();
  });

  it('returns null on an empty plan set', () => {
    expect(computeWholePlanDiff([])).toBeNull();
  });
});

describe('planTabCaption', () => {
  it('prefers feedback and truncates it', () => {
    const feedback = 'x'.repeat(PLAN_TAB_CAPTION_MAX + 10);
    expect(planTabCaption({ feedback })).toBe(`“${'x'.repeat(PLAN_TAB_CAPTION_MAX)}…”`);
  });

  it('falls back to chat provenance', () => {
    expect(planTabCaption({ refinedFrom: { source: 'chat' } })).toBeDefined();
  });
});
