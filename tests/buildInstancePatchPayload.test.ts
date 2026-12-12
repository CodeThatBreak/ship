import { describe, expect, it } from 'vitest';
import type { InstanceRow } from '@/types/settings';
import { INSTANCE_SURFACE } from '@/components/settings/integrations/constants/providers';
import {
  buildInstancePatchPayload,
  instanceLabelsOf,
} from '@/components/settings/integrations/utils/buildInstancePatchPayload';

const gitInstance: InstanceRow = {
  id: 'gli_1',
  name: 'Corp GitLab',
  baseUrl: 'https://gitlab.company.com',
  tokenMasked: '••••',
  defaultLabels: ['devflow'],
};

const taskInstance: InstanceRow = {
  id: 'jri_1',
  name: 'Corp Jira',
  baseUrl: 'https://jira.company.com',
  email: 'a@company.com',
  tokenMasked: '••••',
};

describe('buildInstancePatchPayload', () => {
  it('sends the trimmed label and parsed MR labels for a git host', () => {
    const payload = buildInstancePatchPayload(INSTANCE_SURFACE.HOST, gitInstance, {
      name: '  New label ',
      baseUrl: gitInstance.baseUrl,
      token: '',
      labelsText: 'devflow, needs-review',
    });
    expect(payload).toEqual({ name: 'New label', labels: ['devflow', 'needs-review'] });
  });

  it('clears the label and MR labels with empty values', () => {
    const payload = buildInstancePatchPayload(INSTANCE_SURFACE.HOST, gitInstance, {
      name: ' ',
      baseUrl: gitInstance.baseUrl,
      token: '',
      labelsText: '',
    });
    expect(payload).toEqual({ name: '', labels: [] });
  });

  it('omits an unchanged baseUrl and a blank token, sends a changed URL with its token', () => {
    const unchanged = buildInstancePatchPayload(INSTANCE_SURFACE.HOST, gitInstance, {
      name: 'Corp GitLab',
      baseUrl: `${gitInstance.baseUrl}/`,
      token: '  ',
      labelsText: 'devflow',
    });
    expect(unchanged).not.toHaveProperty('baseUrl');
    expect(unchanged).not.toHaveProperty('token');

    const changed = buildInstancePatchPayload(INSTANCE_SURFACE.HOST, gitInstance, {
      name: 'Corp GitLab',
      baseUrl: 'https://gitlab.example.com/',
      token: 'new-token',
      labelsText: 'devflow',
    });
    expect(changed).toMatchObject({ baseUrl: 'https://gitlab.example.com', token: 'new-token' });
  });

  it('sends a changed task email and never sends labels for task instances', () => {
    const payload = buildInstancePatchPayload(INSTANCE_SURFACE.TASK, taskInstance, {
      name: 'Corp Jira',
      baseUrl: taskInstance.baseUrl,
      token: '',
      email: ' b@company.com ',
      labelsText: 'ignored',
    });
    expect(payload).toEqual({ name: 'Corp Jira', email: 'b@company.com' });
  });
});

describe('instanceLabelsOf', () => {
  it('prefers `labels` and falls back to the host API `defaultLabels`', () => {
    expect(instanceLabelsOf({ ...gitInstance, labels: ['a'] })).toEqual(['a']);
    expect(instanceLabelsOf(gitInstance)).toEqual(['devflow']);
    expect(instanceLabelsOf(taskInstance)).toEqual([]);
  });
});
