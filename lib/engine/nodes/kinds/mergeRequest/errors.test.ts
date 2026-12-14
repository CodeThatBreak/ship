import { describe, expect, it } from 'vitest';
import { CommitError, MrCreationFailed } from './errors';
import { PUSH_FAILURE_CLASSES, classifyPushFailure } from './utils/classifyPushFailure';
import { isHookRejection } from './utils/isHookRejection';
import { toMrCreationFailure } from './utils/toMrCreationFailure';

describe('merge-request errors', () => {
  it('isHookRejection matches pre-receive hook failures', () => {
    expect(isHookRejection('remote: error: hook declined to update refs/heads/main')).toBe(true);
    expect(isHookRejection('network timeout')).toBe(false);
    // T19: the generic line every rejected push prints is not, alone, a hook rejection
    expect(isHookRejection("error: failed to push some refs to 'https://gitlab.example/g/p.git'")).toBe(false);
  });

  it('classifyPushFailure distinguishes hook / non-fast-forward / permission-denied / network (T19)', () => {
    expect(
      classifyPushFailure(
        ' ! [remote rejected] feature/x -> feature/x (pre-receive hook declined)\nerror: failed to push some refs'
      )
    ).toBe(PUSH_FAILURE_CLASSES.HOOK);
    expect(
      classifyPushFailure(
        ' ! [rejected] feature/x -> feature/x (fetch first)\nerror: failed to push some refs\nhint: tip of your current branch is behind (non-fast-forward)'
      )
    ).toBe(PUSH_FAILURE_CLASSES.REBASE);
    expect(
      classifyPushFailure(
        "remote: GitLab: You are not allowed to push code to protected branch 'main'\nerror: failed to push some refs"
      )
    ).toBe(PUSH_FAILURE_CLASSES.DENIED);
    expect(classifyPushFailure('ssh: connect to host gitlab.example port 22: No route to host')).toBe(
      PUSH_FAILURE_CLASSES.INFRA
    );
    expect(classifyPushFailure("error: failed to push some refs to 'https://gitlab.example/g/p.git'")).toBe(
      PUSH_FAILURE_CLASSES.INFRA
    );
  });

  it('toMrCreationFailure wraps CommitError only', () => {
    const commitErr = new CommitError('push rejected', 'detail');
    const wrapped = toMrCreationFailure(commitErr);
    expect(wrapped).toBeInstanceOf(MrCreationFailed);
    expect((wrapped as MrCreationFailed).cause).toBe(commitErr);
    const plain = toMrCreationFailure(new Error('vpn down'));
    expect(plain).toBeInstanceOf(Error);
    expect(plain).not.toBeInstanceOf(MrCreationFailed);
  });
});
