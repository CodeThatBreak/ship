import { describe, expect, it } from 'vitest';
import { GITLAB_TELEMETRY_MR_LABELS, mergeGitlabMrLabels } from './gitlab';

describe('mergeGitlabMrLabels', () => {
  it('always includes telemetry labels and dedupes instance and request labels', () => {
    expect(mergeGitlabMrLabels([], [])).toEqual([...GITLAB_TELEMETRY_MR_LABELS]);
    expect(mergeGitlabMrLabels(['auto'], ['needs-review'])).toEqual(['devflow', 'auto', 'needs-review']);
    expect(mergeGitlabMrLabels(['devflow', 'auto'], ['auto', 'needs-review'])).toEqual([
      'devflow',
      'auto',
      'needs-review',
    ]);
  });
});