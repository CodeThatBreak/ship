import { describe, expect, it } from 'vitest';

import { GitCredentialHygiene } from './credentialHygiene';

describe('GitCredentialHygiene.redactUrlUserinfo', () => {
  it('masks URL userinfo in free text (CR-023)', () => {
    const raw = 'fatal: https://oauth2:super-secret@gitlab.example.com/group/repo.git denied';
    expect(GitCredentialHygiene.redactUrlUserinfo(raw)).toBe(
      'fatal: https://***@gitlab.example.com/group/repo.git denied'
    );
  });

  it('masks every URL in the text and leaves clean text untouched', () => {
    const raw = 'clone https://u1:p1@a.example/r.git then https://u2:p2@b.example/r.git';
    expect(GitCredentialHygiene.redactUrlUserinfo(raw)).toBe(
      'clone https://***@a.example/r.git then https://***@b.example/r.git'
    );
    expect(GitCredentialHygiene.redactUrlUserinfo('no credentials here')).toBe('no credentials here');
  });
});

describe('GitCredentialHygiene.redactSecrets', () => {
  it('masks URL userinfo and known token values (CR-023)', () => {
    const raw = 'fatal: https://oauth2:super-secret@gitlab.example.com/group/repo.git denied';
    expect(GitCredentialHygiene.redactSecrets(raw, ['super-secret'])).toBe(
      'fatal: https://***@gitlab.example.com/group/repo.git denied'
    );
  });

  it('replaces secret values outside URLs and skips secrets shorter than 4 characters', () => {
    expect(GitCredentialHygiene.redactSecrets('denied for oauth2:TOKEN', ['TOKEN'])).toBe(
      'denied for oauth2:••••'
    );
    expect(GitCredentialHygiene.redactSecrets('abc abc', ['abc'])).toBe('abc abc');
  });
});

describe('GitCredentialHygiene.stripCredentialsFromRemoteUrl', () => {
  it('removes embedded userinfo, leaving a usable remote URL', () => {
    expect(
      GitCredentialHygiene.stripCredentialsFromRemoteUrl(
        'https://oauth2:super-secret@gitlab.example.com/group/repo.git'
      )
    ).toBe('https://gitlab.example.com/group/repo.git');
  });

  it('leaves credential-free, scp-like, and empty inputs unchanged', () => {
    expect(GitCredentialHygiene.stripCredentialsFromRemoteUrl('https://gitlab.example.com/g/r.git')).toBe(
      'https://gitlab.example.com/g/r.git'
    );
    expect(GitCredentialHygiene.stripCredentialsFromRemoteUrl('git@gitlab.example.com:g/r.git')).toBe(
      'git@gitlab.example.com:g/r.git'
    );
    expect(GitCredentialHygiene.stripCredentialsFromRemoteUrl('  ')).toBe('');
  });

  it('falls back to textual removal when the URL cannot be parsed', () => {
    expect(GitCredentialHygiene.stripCredentialsFromRemoteUrl('https://u:p@not a url')).toBe(
      'https://not a url'
    );
  });
});
