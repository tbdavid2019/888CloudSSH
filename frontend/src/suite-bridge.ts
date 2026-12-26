/**
 * 888 Suite Bridge for 888CloudSSH
 *
 * 1. 接收來自 888wiki Runbook 的 #888snippet=<base64url-json> 並寫入命令片段庫（雲端或本地）。
 * 2. 一鍵將目前終端或維運紀錄封裝為 Markdown 報告並傳送至 888wiki (#888handoff=...)。
 * 3. 提供統一的 888 套件九宮格切換器（App Switcher）。
 */

import { isImeComposing } from './ime';
import { LocalSnippetStore, RemoteSnippetStore } from './snippet-store';
import { notify } from './ui-feedback';

export const SNIPPET_HASH_PREFIX = '#888snippet=';
export const DEFAULT_WIKI_BASE_URL = 'https://wiki.david888.com';

export interface IncomingSnippetPayload {
  source: string;
  name: string;
  command: string;
  description: string;
}

export interface OpsReportInput {
  title?: string;
  host?: string;
  output?: string;
  notes?: string;
  wikiBaseUrl?: string;
}

export const SUITE_APPS = [
  { id: 'wiki', name: '888wiki', url: 'https://wiki.david888.com', badge: 'W' },
  { id: 'keep', name: '888keep', url: 'https://keep.david888.com', badge: 'K' },
  { id: 'ssh', name: '888CloudSSH', url: 'https://ssh.david888.com', badge: 'S' },
  { id: 'tools', name: '888tools', url: 'https://tool.david888.com', badge: 'T' },
  { id: '2fa', name: '8882fa', url: 'https://2fa.david888.com', badge: '2' },
  { id: 'passwd', name: '888PassWD', url: 'https://passwd.david888.com', badge: 'P' },
  { id: 'box', name: '888box', url: 'https://box.david888.com', badge: 'B' },
] as const;

export const SUITE_SERVICES = [
  { id: '2md', name: '2MD', url: 'https://2md.david888.com', badge: '2M' },
  { id: 'news', name: '888news', url: 'https://news2.david888.com', badge: 'AI' },
  { id: 'stockbot', name: 'StockBot', url: 'https://bot.david888.com', badge: 'ST' },
  { id: 'stockquant', name: 'StockQuant', url: 'https://stockdata.david888.com', badge: 'SQ' },
  { id: 'storepulse', name: 'Store Pulse', url: 'https://storepulse.david888.com', badge: 'SP' },
  { id: 'font', name: 'Font Workbench', url: 'https://font.david888.com', badge: 'FN' },
  { id: 'webtalk', name: 'WebTalk 333', url: 'https://webtalk.david888.com', badge: 'WT' },
  { id: 'a2a', name: '888a2a-lite', url: 'https://a2a.david888.com', badge: 'A2' },
  { id: 'podcast', name: 'Daily Podcast', url: 'https://podcast.david888.com', badge: 'PC' },
  { id: 'qimen', name: '奇門遁甲', url: 'https://qi.david888.com', badge: 'QI' },
  { id: 'ip', name: '888ip', url: 'https://ip.david888.com', badge: 'IP' },
] as const;

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  const b64 =
    typeof btoa === 'function' ? btoa(binary) : Buffer.from(bytes).toString('base64');
  return b64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function base64UrlToBytes(input: string): Uint8Array {
  const normalized = input.replace(/-/g, '+').replace(/_/g, '/');
  const pad = normalized.length % 4 === 0 ? '' : '='.repeat(4 - (normalized.length % 4));
  const b64 = normalized + pad;
  if (typeof atob === 'function') {
    const binary = atob(b64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }
    return bytes;
  }
  return new Uint8Array(Buffer.from(b64, 'base64'));
}

export function decodeIncomingSnippetHash(hashStr: string): IncomingSnippetPayload | null {
  if (!hashStr.startsWith(SNIPPET_HASH_PREFIX)) return null;
  const encoded = hashStr.slice(SNIPPET_HASH_PREFIX.length).trim();
  if (!encoded || encoded.length > 32_768) return null;
  try {
    const parsed = JSON.parse(new TextDecoder().decode(base64UrlToBytes(encoded)));
    if (!parsed || typeof parsed !== 'object') return null;
    const command = typeof parsed.command === 'string' ? parsed.command.trim() : '';
    if (!command) return null;
    const rawName = typeof parsed.name === 'string' ? parsed.name.trim() : '';
    return {
      source: typeof parsed.source === 'string' ? parsed.source.slice(0, 48) : '888wiki',
      name: (rawName || command.split('\n')[0]).slice(0, 60),
      command,
      description: typeof parsed.description === 'string' ? parsed.description.slice(0, 240) : '',
    };
  } catch {
    return null;
  }
}

export function buildWikiOpsReportUrl(input: OpsReportInput): string {
  const host = (input.host || 'SSH Session').trim();
  const timestamp = new Date().toISOString().slice(0, 16).replace('T', ' ') + ' UTC';
  const title = (input.title || `維運紀錄：${host}`).trim();
  const sections: string[] = [`- **主機 / Session**: \`${host}\``, `- **時間**: ${timestamp}`];
  if (input.notes?.trim()) {
    sections.push(`## 摘要\n\n${input.notes.trim()}`);
  }
  if (input.output?.trim()) {
    const trimmedOutput = input.output.trim().slice(0, 18_000);
    const longestBackticks = (trimmedOutput.match(/`+/g) ?? []).reduce(
      (max, run) => Math.max(max, run.length),
      2
    );
    const fence = '`'.repeat(longestBackticks + 1);
    sections.push(`## 終端紀錄\n\n${fence}text\n${trimmedOutput}\n${fence}`);
  }
  const payload = {
    source: '888CloudSSH',
    title,
    content: sections.join('\n\n'),
    tags: ['ops', 'ssh'],
    format: 'md',
  };
  const encoded = bytesToBase64Url(new TextEncoder().encode(JSON.stringify(payload)));
  const base = (input.wikiBaseUrl || DEFAULT_WIKI_BASE_URL).replace(/\/+$/, '');
  return `${base}/#888handoff=${encoded}`;
}

export interface SuiteBridgeDeps {
  isAuthenticated: () => boolean;
  isSharedSession: () => boolean;
  getActiveTabInfo: () => { label: string; selectionOrOutput: string } | null;
}

export async function consumeIncomingSnippet(deps: SuiteBridgeDeps): Promise<boolean> {
  if (typeof window === 'undefined' || deps.isSharedSession()) return false;
  const payload = decodeIncomingSnippetHash(window.location.hash);
  if (!payload) return false;

  const store = deps.isAuthenticated() ? new RemoteSnippetStore() : new LocalSnippetStore();
  try {
    await store.create(payload.name, payload.command, payload.source);
    try {
      window.history.replaceState(null, '', window.location.pathname + window.location.search);
    } catch {
      // ignore history restrictions
    }
    notify(`已從 ${payload.source} 匯入命令片段：「${payload.name}」`, { variant: 'success' });
    return true;
  } catch (error) {
    notify(
      `無法自動儲存來自 ${payload.source} 的命令片段：${error instanceof Error ? error.message : String(error)}`,
      { variant: 'danger' }
    );
    return false;
  }
}

export function mountCloudSshSuiteSwitcher(deps: SuiteBridgeDeps): void {
  if (typeof document === 'undefined' || document.getElementById('suite-switcher-root')) return;

  const root = document.createElement('div');
  root.id = 'suite-switcher-root';
  Object.assign(root.style, {
    position: 'fixed',
    bottom: '16px',
    left: '16px',
    zIndex: '9990',
  });

  const trigger = document.createElement('button');
  trigger.type = 'button';
  trigger.textContent = '⊞ 888';
  trigger.title = '888 生產力套件 / 發布至 888wiki';
  Object.assign(trigger.style, {
    cursor: 'pointer',
    padding: '6px 11px',
    borderRadius: '999px',
    fontSize: '12px',
    fontWeight: '600',
    border: '1px solid var(--border-subtle, rgba(148,163,184,0.35))',
    background: 'var(--bg-surface, rgba(24,24,27,0.88))',
    color: 'var(--text-primary, #f4f4f5)',
    backdropFilter: 'blur(10px)',
    boxShadow: '0 4px 14px rgba(0,0,0,0.2)',
  });

  const menu = document.createElement('div');
  menu.setAttribute('role', 'menu');
  Object.assign(menu.style, {
    display: 'none',
    position: 'absolute',
    bottom: '40px',
    left: '0',
    width: '256px',
    maxHeight: 'min(62vh, 420px)',
    overflowY: 'auto',
    padding: '8px',
    borderRadius: '14px',
    border: '1px solid var(--border-subtle, rgba(148,163,184,0.32))',
    background: 'var(--bg-surface, rgba(24,24,27,0.96))',
    color: 'var(--text-primary, #f4f4f5)',
    backdropFilter: 'blur(14px)',
    boxShadow: '0 14px 36px rgba(0,0,0,0.32)',
  });

  const publishBtn = document.createElement('button');
  publishBtn.type = 'button';
  publishBtn.textContent = '📝 發布維運紀錄至 888wiki';
  Object.assign(publishBtn.style, {
    width: '100%',
    textAlign: 'left',
    cursor: 'pointer',
    padding: '8px 10px',
    marginBottom: '6px',
    borderRadius: '10px',
    fontSize: '12px',
    fontWeight: '600',
    border: '1px solid var(--border-subtle, rgba(148,163,184,0.28))',
    background: 'rgba(99,102,241,0.18)',
    color: 'inherit',
  });
  publishBtn.addEventListener('click', () => {
    menu.style.display = 'none';
    trigger.setAttribute('aria-expanded', 'false');
    const tabInfo = deps.getActiveTabInfo();
    const url = buildWikiOpsReportUrl({
      host: tabInfo?.label || '888CloudSSH',
      output: tabInfo?.selectionOrOutput || '',
    });
    const opened = window.open(url, '_blank', 'noopener,noreferrer');
    if (opened) {
      notify('已將維運報告草稿傳送至 888wiki', { variant: 'success' });
    } else {
      notify('瀏覽器阻擋了新分頁，請允許彈出視窗後再試一次', { variant: 'warning' });
    }
  });
  menu.appendChild(publishBtn);

  const appendSectionLabel = (text: string, hasDivider = false): void => {
    const heading = document.createElement('div');
    heading.textContent = text;
    Object.assign(heading.style, {
      padding: hasDivider ? '8px 8px 4px' : '4px 8px 6px',
      marginTop: hasDivider ? '6px' : '0',
      borderTop: hasDivider ? '1px solid var(--border-subtle, rgba(148,163,184,0.22))' : 'none',
      fontSize: '10px',
      fontWeight: '700',
      letterSpacing: '0.06em',
      textTransform: 'uppercase',
      color: '#a1a1aa',
    });
    menu.appendChild(heading);
  };

  const appendAppLinks = (
    items: ReadonlyArray<{ id: string; name: string; url: string; badge: string }>,
  ): void => {
    for (const app of items) {
      const link = document.createElement('a');
      link.href = app.url;
      link.target = app.id === 'ssh' ? '_self' : '_blank';
      link.rel = 'noopener noreferrer';
      link.setAttribute('role', 'menuitem');
      Object.assign(link.style, {
        display: 'flex',
        alignItems: 'center',
        gap: '9px',
        padding: '6px 9px',
        borderRadius: '8px',
        textDecoration: 'none',
        color: 'inherit',
        fontSize: '13px',
        opacity: app.id === 'ssh' ? '0.68' : '1',
      });

      const badge = document.createElement('span');
      badge.textContent = app.badge;
      Object.assign(badge.style, {
        width: '24px',
        height: '22px',
        borderRadius: '6px',
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        fontSize: '10px',
        fontWeight: '700',
        background: 'rgba(148,163,184,0.2)',
        flexShrink: '0',
      });

      const label = document.createElement('span');
      label.textContent = app.name;
      label.style.fontWeight = '600';
      link.append(badge, label);
      menu.appendChild(link);
    }
  };

  appendSectionLabel('888 生產力套件', false);
  appendAppLinks(SUITE_APPS);
  appendSectionLabel('其他線上服務', true);
  appendAppLinks(SUITE_SERVICES);

  trigger.setAttribute('aria-haspopup', 'menu');
  trigger.setAttribute('aria-expanded', 'false');
  const setOpen = (next: boolean): void => {
    menu.style.display = next ? 'block' : 'none';
    trigger.setAttribute('aria-expanded', String(next));
  };

  trigger.addEventListener('click', (event) => {
    event.stopPropagation();
    setOpen(menu.style.display !== 'block');
  });
  document.addEventListener('click', (event) => {
    if (!root.contains(event.target as Node)) {
      setOpen(false);
    }
  });
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && !isImeComposing(event)) {
      setOpen(false);
    }
  });

  root.append(menu, trigger);
  document.body.appendChild(root);
}
