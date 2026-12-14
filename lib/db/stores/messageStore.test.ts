/**
 * MessageStore.listMessages (T24): bounded reads return the most recent
 * `limit` messages in chronological order.
 */
import { testRun } from '@/tests/helpers/rawTestDb';
import { beforeAll, describe, expect, it } from 'vitest';
import { assignTestDatabase, resetTestDatabase } from '../../../tests/helpers/testDatabase';

assignTestDatabase();

const { db } = await import('../app');

describe('MessageStore.listMessages bounds', () => {
  beforeAll(async () => {
    await resetTestDatabase();
    await testRun(
      `INSERT INTO tasks (id, type, key, summary, status, issue_type, priority)
       VALUES ('task_msg', 'generic', 'MSG-1', 'message bounds', 'open', 'task', 'P2')`
    );
    await testRun(
      `INSERT INTO flows (id, task_id, name, status, created_at, updated_at)
       VALUES ('flw_msg', 'task_msg', 'messages', 'active', now(), now())`
    );
    for (let i = 1; i <= 5; i++) {
      await testRun(
        `INSERT INTO messages (id, flow_id, role, content, created_at)
         VALUES ($1, 'flw_msg', 'user', $2, ('2099-01-0' || $3 || 'T00:00:00Z')::timestamptz)`,
        `msg_${i}`,
        `m${i}`,
        String(i)
      );
    }
  });

  it('returns every message in chronological order by default', async () => {
    const messages = await db.listMessages('flw_msg');
    expect(messages.map(m => m.content)).toEqual(['m1', 'm2', 'm3', 'm4', 'm5']);
  });

  it('an explicit limit keeps the most recent messages, still chronological', async () => {
    const messages = await db.listMessages('flw_msg', 3);
    expect(messages.map(m => m.content)).toEqual(['m3', 'm4', 'm5']);
  });
});
