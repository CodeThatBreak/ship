import { describe, expect, it } from 'vitest';
import { createContainer, engineParts } from './container';
import { prisma } from '../db/prismaClient';
import { EventStore } from '../db/stores/eventStore';
import { GitLabInstanceStore } from '../db/stores/gitlabInstanceStore';
import { JiraInstanceStore } from '../db/stores/jiraInstanceStore';
import { MessageStore } from '../db/stores/messageStore';
import { RepoStore } from '../db/stores/repoStore';
import { SettingsStore } from '../db/stores/settingsStore';

describe('createContainer (T23)', () => {
  it('constructs store instances (not classes) wired to the given prisma client', () => {
    const container = createContainer(prisma);
    expect(container.prisma).toBe(prisma);
    expect(container.stores.events).toBeInstanceOf(EventStore);
    expect(container.stores.messages).toBeInstanceOf(MessageStore);
    expect(container.stores.repos).toBeInstanceOf(RepoStore);
    expect(container.stores.settings).toBeInstanceOf(SettingsStore);
    expect(container.stores.gitlabInstances).toBeInstanceOf(GitLabInstanceStore);
    expect(container.stores.jiraInstances).toBeInstanceOf(JiraInstanceStore);
    expect(container.database.gitlabInstances).toBe(container.stores.gitlabInstances);
    expect(container.engine).toBe(engineParts);
  });
});
