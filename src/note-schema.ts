/**
 * 极简非模态草稿便条（Scratchpad）共享校验模式。
 *
 * Worker（/api/notes → UserDBDO）与前端（匿名用户 localStorage 降级存储）
 * 共用同一套范围与长度限额，确保云端与本地后端行为一致。
 */

export const NOTE_GLOBAL_SCOPE = 'global';
export const NOTE_MAX_LENGTH = 8000;

export type NoteValidationError = 'invalidScope' | 'invalidContent' | 'contentTooLong';

export type NoteScopeResult =
  | { ok: true; scope: string; serverId?: number }
  | { ok: false; error: 'invalidScope' };

export type NoteContentResult =
  | { ok: true; content: string }
  | { ok: false; error: 'invalidContent' | 'contentTooLong' };

export function formatServerNoteScope(serverId: number): string {
  return `server:${serverId}`;
}

export function parseNoteScope(raw: unknown): NoteScopeResult {
  if (raw === undefined || raw === null || raw === '') {
    return { ok: true, scope: NOTE_GLOBAL_SCOPE };
  }
  if (typeof raw !== 'string') {
    return { ok: false, error: 'invalidScope' };
  }
  const trimmed = raw.trim();
  if (trimmed === NOTE_GLOBAL_SCOPE) {
    return { ok: true, scope: NOTE_GLOBAL_SCOPE };
  }
  const match = trimmed.match(/^server:([1-9]\d*)$/);
  if (!match) {
    return { ok: false, error: 'invalidScope' };
  }
  const serverId = Number(match[1]);
  if (!Number.isSafeInteger(serverId) || serverId <= 0) {
    return { ok: false, error: 'invalidScope' };
  }
  return { ok: true, scope: `server:${serverId}`, serverId };
}

/**
 * 校验便条正文：保留用户换行、缩进与空字符串（空字符串表示清空便条）。
 * 长度按 Unicode 码点计算，避免多字节字符误判。
 */
export function normalizeNoteContent(content: unknown): NoteContentResult {
  if (typeof content !== 'string') {
    return { ok: false, error: 'invalidContent' };
  }
  if ([...content].length > NOTE_MAX_LENGTH) {
    return { ok: false, error: 'contentTooLong' };
  }
  return { ok: true, content };
}
