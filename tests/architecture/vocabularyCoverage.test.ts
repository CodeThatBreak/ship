/**
 * Architecture (T36): status/event vocabulary coverage.
 *
 * Single source of truth (server side) is `lib/db/constants/rowStatuses.ts`:
 * its arrays mirror the PG enums in `prisma/schema.prisma`, and the engine
 * const objects (`RUN_STATUS`, `ARTIFACT_STATUS`, `COMMENT_STATUS`,
 * `PLAN_STEP_STATUS`, `BRANCH_STATUS`, `NODE_STATUS`, `JOB_KIND`,
 * `JOB_STATUS`, `SANDBOX_STATUS`) are DERIVED from those arrays via
 * `upperKeyedStatus` — this test fails if a PG enum gains/loses a value
 * without the rowStatuses array following (and vice versa), or if a derived
 * set drifts from its array.
 *
 * The client mirrors (`FLOW_STATUS` in `constants/flow.ts`,
 * `FLOW_EVENT_TYPE` in `constants/events.ts`) cannot import `lib/`
 * (server-only), so they are kept as separate declarations whose value sets
 * this test asserts equal/subset of the server sets.
 *
 * PG enums whose TS source is the Prisma-generated client types
 * (`MessageRole`, `NodeTemplateKind`, `EdgeKind` — no hand-written status
 * const) are asserted against their exact current values so a silent PG
 * change still trips this test.
 */
import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  ARTIFACT_STATUSES,
  BRANCH_STATUSES,
  COMMENT_STATUSES,
  FLOW_KINDS,
  FLOW_STATUSES,
  JOB_KINDS,
  JOB_STATUSES,
  NODE_STATUSES,
  PLAN_STEP_STATUSES,
  RUN_STATUSES,
  SANDBOX_STATUSES,
} from '../../lib/db/constants/rowStatuses';
import {
  ARTIFACT_STATUS,
  BRANCH_STATUS,
  COMMENT_STATUS,
  EVENT_KIND,
  PIPELINE_STATUS,
  PLAN_STEP_STATUS,
  RUN_STATUS,
} from '../../lib/engine/constants/vocabulary';
import { NODE_STATUS } from '../../lib/engine/constants/nodeStatus';
import { JOB_KIND, JOB_STATUS } from '../../lib/engine/runtime/jobs/constants/jobVocabulary';
import { SANDBOX_STATUS } from '../../lib/engine/runtime/sandboxes/constants/sandboxVocabulary';
import { FLOW_STATUS } from '../../constants/flow';
import { FLOW_EVENT_TYPE } from '../../constants/events';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const schemaText = fs.readFileSync(path.join(repoRoot, 'prisma/schema.prisma'), 'utf8');

const parseEnums = (text: string): Map<string, string[]> => {
  const enums = new Map<string, string[]>();
  const re = /^enum\s+(\w+)\s*\{([\s\S]*?)^\}/gm;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    const members = m[2]
      .split('\n')
      .map(line => line.trim().split(/\s+/)[0])
      .filter(member => member && !member.startsWith('//') && !member.startsWith('@@'));
    enums.set(m[1], members);
  }
  return enums;
};

const pgEnums = parseEnums(schemaText);
const sorted = (values: readonly string[]): string[] => [...values].sort();

/** PG enum → the TS values that must mirror it exactly. */
const PG_TO_TS: Record<string, readonly string[]> = {
  FlowStatus: FLOW_STATUSES,
  FlowKind: FLOW_KINDS,
  NodeStatus: NODE_STATUSES,
  ArtifactStatus: ARTIFACT_STATUSES,
  CommentStatus: COMMENT_STATUSES,
  PlanStepStatus: PLAN_STEP_STATUSES,
  BranchStatus: BRANCH_STATUSES,
  RunStatus: RUN_STATUSES,
  JobKind: JOB_KINDS,
  JobStatus: JOB_STATUSES,
  SandboxStatus: SANDBOX_STATUSES,
};

/** PG enums sourced from Prisma-generated types (no hand-written const). */
const PG_PRISMA_TYPED: Record<string, readonly string[]> = {
  MessageRole: ['user', 'assistant'],
  NodeTemplateKind: ['builtin', 'agent', 'http', 'script', 'decision', 'verify'],
  EdgeKind: ['next', 'loop'],
};

describe('vocabularyCoverage (T36)', () => {
  it('every PG enum is accounted for (mapped to rowStatuses or Prisma-typed)', () => {
    expect(sorted([...pgEnums.keys()])).toEqual(sorted([...Object.keys(PG_TO_TS), ...Object.keys(PG_PRISMA_TYPED)]));
  });

  it('rowStatuses arrays exactly mirror their PG enums (and vice versa)', () => {
    for (const [enumName, tsValues] of Object.entries(PG_TO_TS)) {
      expect(pgEnums.get(enumName), `${enumName} must exist in schema.prisma`).toBeDefined();
      expect(sorted(tsValues), `${enumName}: rowStatuses vs PG`).toEqual(sorted(pgEnums.get(enumName) ?? []));
    }
    for (const [enumName, expected] of Object.entries(PG_PRISMA_TYPED)) {
      expect(sorted(pgEnums.get(enumName) ?? []), `${enumName}: PG values changed`).toEqual(sorted(expected));
    }
  });

  it('engine const objects are derived from rowStatuses (no second declaration)', () => {
    expect(sorted(Object.values(RUN_STATUS))).toEqual(sorted(RUN_STATUSES));
    expect(sorted(Object.values(ARTIFACT_STATUS))).toEqual(sorted(ARTIFACT_STATUSES));
    expect(sorted(Object.values(COMMENT_STATUS))).toEqual(sorted(COMMENT_STATUSES));
    expect(sorted(Object.values(PLAN_STEP_STATUS))).toEqual(sorted(PLAN_STEP_STATUSES));
    expect(sorted(Object.values(BRANCH_STATUS))).toEqual(sorted(BRANCH_STATUSES));
    expect(sorted(Object.values(NODE_STATUS))).toEqual(sorted(NODE_STATUSES));
    expect(sorted(Object.values(JOB_KIND))).toEqual(sorted(JOB_KINDS));
    expect(sorted(Object.values(JOB_STATUS))).toEqual(sorted(JOB_STATUSES));
    expect(sorted(Object.values(SANDBOX_STATUS))).toEqual(sorted(SANDBOX_STATUSES));
  });

  it('COMMENT_STATUS covers the full comment vocabulary (incl. resolving/wontfix)', () => {
    expect(COMMENT_STATUS.RESOLVING).toBe('resolving');
    expect(COMMENT_STATUS.WONTFIX).toBe('wontfix');
  });

  it('client FLOW_STATUS mirror covers the flow/node/branch row sets', () => {
    const flowValues = Object.values(FLOW_STATUS);
    // flow family: the UI's flow-status subset equals FLOW_STATUSES exactly
    for (const v of FLOW_STATUSES) expect(flowValues).toContain(v);
    expect(flowValues.filter(v => v === FLOW_STATUS.ACTIVE)).toHaveLength(1);
    // node family: every NODE_STATUSES value is declarable via FLOW_STATUS …
    for (const v of NODE_STATUSES) expect(flowValues).toContain(v);
    // … and FLOW_STATUS carries no node-only extras beyond node ∪ {building, active}
    const allowed = new Set<string>([...NODE_STATUSES, FLOW_STATUS.BUILDING, FLOW_STATUS.ACTIVE]);
    for (const v of flowValues) expect(allowed.has(v), `FLOW_STATUS value ${v} outside node/flow/branch sets`).toBe(true);
    // branch family: every BRANCH_STATUSES value is present (building is branch-only)
    for (const v of BRANCH_STATUSES) expect(flowValues).toContain(v);
  });

  it('EVENT_KIND includes THINKING and the FLOW_EVENT_TYPE mirror matches it exactly', () => {
    expect(EVENT_KIND.THINKING).toBe('thinking');
    expect(EVENT_KIND.LOOP_CAP_EXCEEDED).toBe('loop_cap_exceeded');
    expect(sorted(Object.values(FLOW_EVENT_TYPE))).toEqual(sorted(Object.values(EVENT_KIND)));
  });

  it('PIPELINE_STATUS declares the full observed GitLab pipeline/job set', () => {
    expect(sorted(Object.values(PIPELINE_STATUS))).toEqual(
      sorted([
        'created',
        'waiting_for_resource',
        'preparing',
        'pending',
        'running',
        'success',
        'failed',
        'canceled',
        'skipped',
        'manual',
        'blocked',
      ])
    );
    expect(new Set(Object.values(PIPELINE_STATUS)).size).toBe(Object.values(PIPELINE_STATUS).length);
  });
});
