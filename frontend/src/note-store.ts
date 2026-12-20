/**
 * 草稿便条（Scratchpad）双后端存储层。
 *
 * - 登录用户：RemoteNoteStore → /api/notes（UserDBDO AES-256-GCM 加密存储，跨设备同步）
 * - 匿名用户：LocalNoteStore → localStorage（仅本机存储，不落库）
 *
 * 两种后端共用 src/note-schema.ts 的范围校验与长度限额。
 */

import {
  normalizeNoteContent,
  NOTE_GLOBAL_SCOPE,
  NOTE_MAX_LENGTH,
  parseNoteScope,
  type NoteValidationError,
} from '../../src/note-schema';

export interface NoteRecord {
  scope: string;
  content: string;
  updatedAt: number;
}

export type NoteStoreErrorCode = NoteValidationError | 'network' | 'forbidden' | 'notFound';

export class NoteStoreError extends Error {
  constructor(public readonly code: NoteStoreErrorCode) {
    super(`Note store error: ${code}`);
    this.name = 'NoteStoreError';
  }
}

export interface NoteSaveOptions {
  keepalive?: boolean;
}

export interface NoteStore {
  get(scope: string): Promise<NoteRecord>;
  save(scope: string, content: string, options?: NoteSaveOptions): Promise<NoteRecord>;
}

const LOCAL_KEY_PREFIX = 'cloudssh_scratchpad_v1:';

export function localNoteStorageKey(scope: string): string {
  return `${LOCAL_KEY_PREFIX}${scope}`;
}

export function isLocalNoteStorageKey(key: string | null): boolean {
  return typeof key === 'string' && key.startsWith(LOCAL_KEY_PREFIX);
}

interface RemoteNoteResponse {
  scope?: string;
  content?: string;
  updated_at?: number;
}

function toNoteStoreError(status: number, body?: { error?: unknown }): NoteStoreError {
  if (body && typeof body.error === 'string') {
    if (
      body.error === 'invalidScope' ||
      body.error === 'invalidContent' ||
      body.error === 'contentTooLong'
    ) {
      return new NoteStoreError(body.error);
    }
  }
  if (status === 403 || status === 401) return new NoteStoreError('forbidden');
  if (status === 404) return new NoteStoreError('notFound');
  return new NoteStoreError('network');
}

export class RemoteNoteStore implements NoteStore {
  async get(scope: string): Promise<NoteRecord> {
    const parsedScope = parseNoteScope(scope || NOTE_GLOBAL_SCOPE);
    if (!parsedScope.ok) throw new NoteStoreError(parsedScope.error);
    const response = await fetch(`/api/notes?scope=${encodeURIComponent(parsedScope.scope)}`);
    if (!response.ok) {
      let body: { error?: unknown } | undefined;
      try {
        body = (await response.json()) as { error?: unknown };
      } catch {
        // keep default code
      }
      throw toNoteStoreError(response.status, body);
    }
    const data = (await response.json()) as RemoteNoteResponse;
    return {
      scope: data.scope ?? parsedScope.scope,
      content: typeof data.content === 'string' ? data.content : '',
      updatedAt: Number(data.updated_at) || 0,
    };
  }

  async save(scope: string, content: string, options?: NoteSaveOptions): Promise<NoteRecord> {
    const parsedScope = parseNoteScope(scope || NOTE_GLOBAL_SCOPE);
    if (!parsedScope.ok) throw new NoteStoreError(parsedScope.error);
    const normalized = normalizeNoteContent(content);
    if (!normalized.ok) throw new NoteStoreError(normalized.error);

    const response = await fetch('/api/notes', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      keepalive: options?.keepalive === true,
      body: JSON.stringify({ scope: parsedScope.scope, content: normalized.content }),
    });
    if (!response.ok) {
      let body: { error?: unknown } | undefined;
      try {
        body = (await response.json()) as { error?: unknown };
      } catch {
        // keep default code
      }
      throw toNoteStoreError(response.status, body);
    }
    const data = (await response.json()) as RemoteNoteResponse;
    return {
      scope: data.scope ?? parsedScope.scope,
      content: typeof data.content === 'string' ? data.content : normalized.content,
      updatedAt: Number(data.updated_at) || 0,
    };
  }
}

export class LocalNoteStore implements NoteStore {
  async get(scope: string): Promise<NoteRecord> {
    const parsedScope = parseNoteScope(scope || NOTE_GLOBAL_SCOPE);
    if (!parsedScope.ok) throw new NoteStoreError(parsedScope.error);
    try {
      const raw = localStorage.getItem(localNoteStorageKey(parsedScope.scope));
      if (!raw) return { scope: parsedScope.scope, content: '', updatedAt: 0 };
      const parsed = JSON.parse(raw) as { content?: unknown; updatedAt?: unknown };
      return {
        scope: parsedScope.scope,
        content: typeof parsed.content === 'string' ? parsed.content : '',
        updatedAt: typeof parsed.updatedAt === 'number' ? parsed.updatedAt : 0,
      };
    } catch {
      return { scope: parsedScope.scope, content: '', updatedAt: 0 };
    }
  }

  async save(scope: string, content: string, _options?: NoteSaveOptions): Promise<NoteRecord> {
    const parsedScope = parseNoteScope(scope || NOTE_GLOBAL_SCOPE);
    if (!parsedScope.ok) throw new NoteStoreError(parsedScope.error);
    const normalized = normalizeNoteContent(content);
    if (!normalized.ok) throw new NoteStoreError(normalized.error);

    const key = localNoteStorageKey(parsedScope.scope);
    if (!normalized.content) {
      try {
        localStorage.removeItem(key);
      } catch {
        // ignore storage errors
      }
      return { scope: parsedScope.scope, content: '', updatedAt: 0 };
    }
    const record: NoteRecord = {
      scope: parsedScope.scope,
      content: normalized.content,
      updatedAt: Date.now(),
    };
    localStorage.setItem(key, JSON.stringify(record));
    return record;
  }
}

export { NOTE_GLOBAL_SCOPE, NOTE_MAX_LENGTH };
