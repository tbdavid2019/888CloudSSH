import { describe, expect, it } from 'vitest';
import { UserDBDO } from '../../src/worker/user-db';

class FakeSql {
  statements: Array<{ query: string; params: unknown[] }> = [];
  notes = new Map<string, { user_id: number; scope_key: string; content_enc: string; updated_at: number }>();
  servers = new Map<number, { user_id: number }>();

  exec(query: string, ...params: unknown[]): { toArray: () => unknown[] } {
    this.statements.push({ query, params });
    if (query.includes('PRAGMA table_info(')) {
      return { toArray: () => [{ name: 'tags' }, { name: 'os' }, { name: 'jump_server_id' }, { name: 'cf_access_client_id' }, { name: 'cf_access_client_secret' }, { name: 'audit_purged_at' }, { name: 'audit_purge_type' }, { name: 'category' }] };
    }
    if (query.includes('SELECT user_id FROM servers WHERE id = ?')) {
      const server = this.servers.get(params[0] as number);
      return { toArray: () => (server ? [server] : []) };
    }
    if (query.includes('SELECT content_enc, updated_at FROM user_notes WHERE user_id = ? AND scope_key = ?')) {
      const row = this.notes.get(`${params[0]}:${params[1]}`);
      return { toArray: () => (row ? [{ content_enc: row.content_enc, updated_at: row.updated_at }] : []) };
    }
    if (query.includes('INSERT INTO user_notes')) {
      const [userId, scopeKey, contentEnc, updatedAt] = params as [number, string, string, number];
      this.notes.set(`${userId}:${scopeKey}`, {
        user_id: userId,
        scope_key: scopeKey,
        content_enc: contentEnc,
        updated_at: updatedAt,
      });
      return { toArray: () => [] };
    }
    if (query.includes('DELETE FROM user_notes WHERE user_id = ? AND scope_key = ?')) {
      this.notes.delete(`${params[0]}:${params[1]}`);
      return { toArray: () => [] };
    }
    return { toArray: () => [] };
  }
}

function createUserDB(sql: FakeSql): UserDBDO {
  return new UserDBDO(
    { storage: { sql } } as unknown as DurableObjectState,
    { ENCRYPTION_KEY: '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef' } as never
  );
}

describe('UserDBDO user_notes', () => {
  it('creates user_notes table in initSchema', () => {
    const sql = new FakeSql();
    createUserDB(sql);
    expect(sql.statements.some((s) => s.query.includes('CREATE TABLE IF NOT EXISTS user_notes'))).toBe(
      true
    );
  });

  it('encrypts, reads, isolates by user, and clears notes on empty content', async () => {
    const sql = new FakeSql();
    const db = createUserDB(sql);

    const putRes = await db.fetch(
      new Request('http://internal/internal/notes', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ user_id: 7, scope: 'global', content: 'temp note 123' }),
      })
    );
    expect(putRes.status).toBe(200);
    const saved = (await putRes.json()) as { scope: string; content: string; updated_at: number };
    expect(saved.content).toBe('temp note 123');
    expect(saved.updated_at).toBeGreaterThan(0);

    // Stored value must be encrypted (not plaintext)
    const raw = sql.notes.get('7:global');
    expect(raw?.content_enc).toBeTruthy();
    expect(raw?.content_enc).not.toContain('temp note 123');

    // Same user reads decrypted content
    const getRes = await db.fetch(
      new Request('http://internal/internal/notes?user_id=7&scope=global', { method: 'GET' })
    );
    expect(getRes.status).toBe(200);
    expect((await getRes.json()) as { content: string }).toMatchObject({
      scope: 'global',
      content: 'temp note 123',
    });

    // Different user does not see user 7's note
    const otherRes = await db.fetch(
      new Request('http://internal/internal/notes?user_id=8&scope=global', { method: 'GET' })
    );
    expect(otherRes.status).toBe(200);
    expect((await otherRes.json()) as { content: string }).toMatchObject({
      scope: 'global',
      content: '',
      updated_at: 0,
    });

    // Empty content deletes row
    const clearRes = await db.fetch(
      new Request('http://internal/internal/notes', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ user_id: 7, scope: 'global', content: '' }),
      })
    );
    expect(clearRes.status).toBe(200);
    expect(sql.notes.size).toBe(0);
  });

  it('enforces server ownership on server-scoped notes', async () => {
    const sql = new FakeSql();
    sql.servers.set(10, { user_id: 7 });
    const db = createUserDB(sql);

    const forbiddenRes = await db.fetch(
      new Request('http://internal/internal/notes', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ user_id: 8, scope: 'server:10', content: 'hijack' }),
      })
    );
    expect(forbiddenRes.status).toBe(403);

    const notFoundRes = await db.fetch(
      new Request('http://internal/internal/notes?user_id=7&scope=server:999', { method: 'GET' })
    );
    expect(notFoundRes.status).toBe(404);

    const okRes = await db.fetch(
      new Request('http://internal/internal/notes', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ user_id: 7, scope: 'server:10', content: 'nginx reload note' }),
      })
    );
    expect(okRes.status).toBe(200);
  });
});
