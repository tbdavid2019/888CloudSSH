import { describe, expect, it } from 'vitest';
import {
  formatServerNoteScope,
  normalizeNoteContent,
  NOTE_GLOBAL_SCOPE,
  NOTE_MAX_LENGTH,
  parseNoteScope,
} from '../src/note-schema';

describe('note-schema', () => {
  it('parses global scope and defaults empty input to global', () => {
    expect(parseNoteScope(undefined)).toEqual({ ok: true, scope: NOTE_GLOBAL_SCOPE });
    expect(parseNoteScope('')).toEqual({ ok: true, scope: NOTE_GLOBAL_SCOPE });
    expect(parseNoteScope('global')).toEqual({ ok: true, scope: NOTE_GLOBAL_SCOPE });
    expect(parseNoteScope('  global  ')).toEqual({ ok: true, scope: NOTE_GLOBAL_SCOPE });
  });

  it('parses valid server scopes and rejects invalid scopes', () => {
    expect(parseNoteScope(formatServerNoteScope(42))).toEqual({
      ok: true,
      scope: 'server:42',
      serverId: 42,
    });
    expect(parseNoteScope('server:0')).toEqual({ ok: false, error: 'invalidScope' });
    expect(parseNoteScope('server:-1')).toEqual({ ok: false, error: 'invalidScope' });
    expect(parseNoteScope('server:abc')).toEqual({ ok: false, error: 'invalidScope' });
    expect(parseNoteScope('other:1')).toEqual({ ok: false, error: 'invalidScope' });
    expect(parseNoteScope(123)).toEqual({ ok: false, error: 'invalidScope' });
  });

  it('validates content preserving whitespace and enforcing Unicode code-point limit', () => {
    expect(normalizeNoteContent('  line 1\nline 2  ')).toEqual({
      ok: true,
      content: '  line 1\nline 2  ',
    });
    expect(normalizeNoteContent('')).toEqual({ ok: true, content: '' });
    expect(normalizeNoteContent(123)).toEqual({ ok: false, error: 'invalidContent' });
    expect(normalizeNoteContent('中'.repeat(NOTE_MAX_LENGTH))).toEqual({
      ok: true,
      content: '中'.repeat(NOTE_MAX_LENGTH),
    });
    expect(normalizeNoteContent('a'.repeat(NOTE_MAX_LENGTH + 1))).toEqual({
      ok: false,
      error: 'contentTooLong',
    });
  });
});
