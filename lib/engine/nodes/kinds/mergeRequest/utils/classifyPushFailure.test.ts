import { describe, expect, it } from 'vitest';

import { PUSH_FAILURE_CLASSES, classifyPushFailure } from './classifyPushFailure';

/**
 * The push-failure classifier, pinned against captured real git output samples
 * (the resolve-external-branch testing matrix's "Push taxonomy" rows). The
 * ordering pins are the misclassification fix: non-FF and denied output both
 * contain `error: failed to push some refs` (a HOOK_PATTERNS signature), so
 * neither may ever route to the hook class.
 */

// Captured `git push` output samples
const NON_FF = [
  'To https://gitlab.example/g/p.git',
  ' ! [rejected]        feature/x -> feature/x (fetch first)',
  "error: failed to push some refs to 'https://gitlab.example/g/p.git'",
  'hint: Updates were rejected because the tip of your current branch is behind its remote counterpart',
].join('\n');

const DENIED_GITLAB = [
  "remote: GitLab: You are not allowed to push code to protected branch 'main' on this project",
  'To https://gitlab.example/g/p.git',
  ' ! [remote rejected] main -> main (protected branch hook error)',
  "error: failed to push some refs to 'https://gitlab.example/g/p.git'",
].join('\n');

const DENIED_GITHUB = [
  'remote: error: GH006: Protected branch update failed for refs/heads/main.',
  "error: failed to push some refs to 'github.com:g/p.git'",
].join('\n');

const HOOK = [
  'To https://gitlab.example/g/p.git',
  ' ! [remote rejected] feature/x -> feature/x (pre-receive hook declined)',
  "error: failed to push some refs to 'https://gitlab.example/g/p.git'",
].join('\n');

const INFRA_NETWORK = 'ssh: connect to host gitlab.example port 22: No route to host';

describe('classifyPushFailure', () => {
  it('classifies captured non-fast-forward output as rebase — never hook (the misclassification pin)', () => {
    expect(classifyPushFailure(NON_FF)).toBe(PUSH_FAILURE_CLASSES.REBASE);
    expect(classifyPushFailure(NON_FF)).not.toBe(PUSH_FAILURE_CLASSES.HOOK);
  });

  it('classifies GitLab protected-branch output as denied', () => {
    expect(classifyPushFailure(DENIED_GITLAB)).toBe(PUSH_FAILURE_CLASSES.DENIED);
  });

  it('classifies GitHub protected-branch output (GH006) as denied', () => {
    expect(classifyPushFailure(DENIED_GITHUB)).toBe(PUSH_FAILURE_CLASSES.DENIED);
  });

  it('classifies a pre-receive hook decline as hook', () => {
    expect(classifyPushFailure(HOOK)).toBe(PUSH_FAILURE_CLASSES.HOOK);
  });

  it('the bare `failed to push some refs` line alone is infra — never hook (T19)', () => {
    expect(classifyPushFailure("error: failed to push some refs to 'https://gitlab.example/g/p.git'")).toBe(
      PUSH_FAILURE_CLASSES.INFRA
    );
  });

  it('degrades network failures and unrecognized text to infra (the safe bucket)', () => {
    expect(classifyPushFailure(INFRA_NETWORK)).toBe(PUSH_FAILURE_CLASSES.INFRA);
    expect(classifyPushFailure('gibberish server said something unexpected')).toBe(PUSH_FAILURE_CLASSES.INFRA);
  });

  it('SSH credential-env failures stay infra — denied means server-side rights', () => {
    expect(classifyPushFailure('Permission denied (publickey). fatal: Could not read from remote repository.')).toBe(
      PUSH_FAILURE_CLASSES.INFRA
    );
  });

  it('tests the denied/rebase groups before the hook patterns (the ordering pin)', () => {
    // contains BOTH `failed to push some refs` (hook group) and `non-fast-forward` (rebase group)
    expect(
      classifyPushFailure(
        'error: failed to push some refs. Updates were rejected because the tip of your current branch is behind (non-fast-forward)'
      )
    ).toBe(PUSH_FAILURE_CLASSES.REBASE);
    // contains BOTH `failed to push some refs` (hook group) and a denied signature
    expect(classifyPushFailure(`${HOOK}\nremote: You are not allowed to push code`)).toBe(PUSH_FAILURE_CLASSES.DENIED);
  });
});
