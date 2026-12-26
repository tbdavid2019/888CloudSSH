/**
 * 极简非模态草稿便条（Scratchpad）浮层面板。
 *
 * 设计要点：
 * - 无遮罩（Non-modal）：可边看便条边在 xterm.js 中输入命令。
 * - 两个简洁页签：全域（global）+ 目前主机（server:<id>，仅当连入已保存服务器时启用）。
 * - 复用既有工具：isSensitiveKeyOrValue 被动敏感信息提醒、copyTextToClipboard、confirmAction、notify。
 * - 分享会话隔离：sharedSessionMode 时拒绝开启、不拉取拥有者便条。
 * - 绝不自动注入 AI Agent prompt。
 */

import { formatServerNoteScope, NOTE_GLOBAL_SCOPE, NOTE_MAX_LENGTH } from '../../src/note-schema';
import { isSensitiveKeyOrValue } from '../../src/server-memory-schema';
import { copyTextToClipboard } from './clipboard';
import { onLocaleChange, t, translateDocument } from './i18n';
import { createImeGuard, isImeComposing } from './ime';
import {
  LocalNoteStore,
  localNoteStorageKey,
  NoteStoreError,
  RemoteNoteStore,
  type NoteStore,
} from './note-store';
import { confirmAction, notify } from './ui-feedback';

export interface ScratchpadDeps {
  isAuthenticated: () => boolean;
  isAllowed: () => boolean;
  onStateChange?: (open: boolean) => void;
}

type NoteTabMode = 'global' | 'server';
type SaveStatus = 'idle' | 'loading' | 'saving' | 'saved' | 'error';

const AUTO_SAVE_DELAY_MS = 500;

export class ScratchpadPanel {
  private readonly deps: ScratchpadDeps;
  private panelEl: HTMLElement | null = null;
  private textareaEl: HTMLTextAreaElement | null = null;
  private globalTabBtn: HTMLButtonElement | null = null;
  private serverTabBtn: HTMLButtonElement | null = null;
  private storageBadgeEl: HTMLElement | null = null;
  private sensitiveBannerEl: HTMLElement | null = null;
  private statusTextEl: HTMLElement | null = null;
  private statusDotEl: HTMLElement | null = null;
  private countEl: HTMLElement | null = null;

  private visible = false;
  private activeTab: NoteTabMode = 'global';
  private serverId: number | undefined;
  private serverName: string | undefined;
  private loadSequence = 0;
  private saveTimer: ReturnType<typeof setTimeout> | null = null;
  private dirty = false;
  private loadedScope: string = NOTE_GLOBAL_SCOPE;
  private lastSavedContent = '';
  private status: SaveStatus = 'idle';
  private localeCleanup: (() => void) | null = null;
  private readonly imeGuard = createImeGuard();
  private imeGuardCleanup: (() => void) | null = null;
  private readonly storageHandler = (event: StorageEvent): void => {
    if (!this.visible || this.deps.isAuthenticated() || this.dirty) return;
    if (event.key === localNoteStorageKey(this.currentScope())) {
      void this.loadActiveScope();
    }
  };
  private readonly unloadHandler = (): void => {
    if (this.dirty) {
      void this.flushSave({ keepalive: true });
    }
  };

  constructor(deps: ScratchpadDeps) {
    this.deps = deps;
    this.localeCleanup = onLocaleChange(() => this.refreshLocale());
    window.addEventListener('storage', this.storageHandler);
    window.addEventListener('pagehide', this.unloadHandler);
  }

  private get store(): NoteStore {
    return this.deps.isAuthenticated() ? new RemoteNoteStore() : new LocalNoteStore();
  }

  isOpen(): boolean {
    return this.visible;
  }

  private currentScope(): string {
    if (this.activeTab === 'server' && this.serverId !== undefined) {
      return formatServerNoteScope(this.serverId);
    }
    return NOTE_GLOBAL_SCOPE;
  }

  open(): void {
    if (!this.deps.isAllowed()) return;
    this.ensureElement();
    if (!this.panelEl) return;

    this.visible = true;
    this.panelEl.classList.remove('hidden');
    this.syncHeaderAndTabs();
    this.deps.onStateChange?.(true);
    void this.loadActiveScope({ focusOnReady: true });
  }

  close(): void {
    if (!this.panelEl) return;
    if (this.dirty) {
      void this.flushSave();
    }
    this.imeGuard.reset();
    this.visible = false;
    this.panelEl.classList.add('hidden');
    this.deps.onStateChange?.(false);
  }

  toggle(): void {
    if (!this.deps.isAllowed()) return;
    if (this.visible) {
      this.close();
    } else {
      this.open();
    }
  }

  setServerContext(serverId?: number, serverName?: string): void {
    const prevServerId = this.serverId;
    const prevName = this.serverName;
    this.serverId = serverId && serverId > 0 ? serverId : undefined;
    this.serverName = serverName;

    if (prevServerId === this.serverId && prevName === this.serverName) {
      return;
    }

    if (this.activeTab === 'server') {
      if (this.dirty) {
        void this.flushSave();
      }
      if (this.serverId === undefined) {
        this.activeTab = 'global';
      }
      this.syncHeaderAndTabs();
      if (this.visible) {
        void this.loadActiveScope();
      }
    } else {
      this.syncHeaderAndTabs();
    }
  }

  resetForAuthChange(): void {
    this.cancelPendingSave();
    this.loadSequence++;
    this.dirty = false;
    this.activeTab = 'global';
    this.serverId = undefined;
    this.serverName = undefined;
    this.close();
    if (this.textareaEl) {
      this.textareaEl.value = '';
    }
    this.lastSavedContent = '';
    this.updateSensitiveNotice();
    this.updateCharCount();
    this.syncHeaderAndTabs();
  }

  dispose(): void {
    this.cancelPendingSave();
    window.removeEventListener('storage', this.storageHandler);
    window.removeEventListener('pagehide', this.unloadHandler);
    this.localeCleanup?.();
    this.localeCleanup = null;
    this.imeGuardCleanup?.();
    this.imeGuardCleanup = null;
    this.imeGuard.reset();
    this.panelEl?.remove();
    this.panelEl = null;
  }

  private ensureElement(): void {
    if (this.panelEl) return;

    const panel = document.createElement('aside');
    panel.id = 'scratchpad-panel';
    panel.className = 'scratchpad-panel hidden';
    panel.setAttribute('role', 'region');
    panel.setAttribute('data-i18n-aria-label', 'scratchpad.title');
    panel.setAttribute('aria-label', t('scratchpad.title'));

    // pi-lens-ignore: no-inner-html, ts-xss-dom-sink
    panel.innerHTML = `
      <div class="scratchpad-header">
        <div class="flex items-center gap-2 min-w-0">
          <span class="material-symbols-outlined text-[var(--accent)]" style="font-size: 16px;" aria-hidden="true">sticky_note_2</span>
          <span class="text-xs font-bold tracking-[0.08em] text-on-surface truncate" data-i18n="scratchpad.title">${t('scratchpad.title')}</span>
          <span id="scratchpad-storage-badge" class="scratchpad-badge"></span>
        </div>
        <button id="scratchpad-close-btn" type="button" class="panel-close-btn" data-i18n-title="common.close" data-i18n-aria-label="common.close" title="${t('common.close')}" aria-label="${t('common.close')}">
          <span class="material-symbols-outlined" aria-hidden="true">close</span>
        </button>
      </div>
      <div class="scratchpad-tabs" role="group" data-i18n-aria-label="scratchpad.scopeSwitch" aria-label="${t('scratchpad.scopeSwitch')}">
        <button id="scratchpad-tab-global" type="button" aria-pressed="true" class="scratchpad-tab active" data-i18n="scratchpad.scopeGlobal">${t('scratchpad.scopeGlobal')}</button>
        <button id="scratchpad-tab-server" type="button" aria-pressed="false" class="scratchpad-tab hidden"></button>
      </div>
      <div id="scratchpad-sensitive-banner" class="scratchpad-sensitive-banner hidden" role="status">
        <span class="material-symbols-outlined" style="font-size: 14px;" aria-hidden="true">warning</span>
        <span data-i18n="scratchpad.sensitiveHint">${t('scratchpad.sensitiveHint')}</span>
      </div>
      <textarea
        id="scratchpad-textarea"
        class="scratchpad-textarea font-code"
        data-i18n-placeholder="scratchpad.placeholder"
        placeholder="${t('scratchpad.placeholder')}"
        maxlength="${NOTE_MAX_LENGTH}"
        spellcheck="false"
        data-i18n-aria-label="scratchpad.title"
        aria-label="${t('scratchpad.title')}"
      ></textarea>
      <div class="scratchpad-footer">
        <div class="flex items-center gap-1.5 min-w-0">
          <span id="scratchpad-status-dot" class="scratchpad-status-dot"></span>
          <span id="scratchpad-status-text" class="truncate"></span>
          <span id="scratchpad-char-count" class="scratchpad-char-count"></span>
        </div>
        <div class="flex items-center gap-1 shrink-0">
          <button id="scratchpad-copy-btn" type="button" class="scratchpad-action-btn" data-i18n-title="scratchpad.copy" data-i18n-aria-label="scratchpad.copy" title="${t('scratchpad.copy')}" aria-label="${t('scratchpad.copy')}">
            <span class="material-symbols-outlined" style="font-size: 15px;" aria-hidden="true">content_copy</span>
          </button>
          <button id="scratchpad-export-btn" type="button" class="scratchpad-action-btn" data-i18n-title="scratchpad.export" data-i18n-aria-label="scratchpad.export" title="${t('scratchpad.export')}" aria-label="${t('scratchpad.export')}">
            <span class="material-symbols-outlined" style="font-size: 15px;" aria-hidden="true">download</span>
          </button>
          <button id="scratchpad-clear-btn" type="button" class="scratchpad-action-btn scratchpad-action-danger" data-i18n-title="scratchpad.clear" data-i18n-aria-label="scratchpad.clear" title="${t('scratchpad.clear')}" aria-label="${t('scratchpad.clear')}">
            <span class="material-symbols-outlined" style="font-size: 15px;" aria-hidden="true">delete</span>
          </button>
        </div>
      </div>
    `;

    document.body.appendChild(panel);
    this.panelEl = panel;
    this.textareaEl = panel.querySelector('#scratchpad-textarea');
    this.globalTabBtn = panel.querySelector('#scratchpad-tab-global');
    this.serverTabBtn = panel.querySelector('#scratchpad-tab-server');
    this.storageBadgeEl = panel.querySelector('#scratchpad-storage-badge');
    this.sensitiveBannerEl = panel.querySelector('#scratchpad-sensitive-banner');
    this.statusTextEl = panel.querySelector('#scratchpad-status-text');
    this.statusDotEl = panel.querySelector('#scratchpad-status-dot');
    this.countEl = panel.querySelector('#scratchpad-char-count');

    panel.querySelector('#scratchpad-close-btn')?.addEventListener('click', () => this.close());
    this.globalTabBtn?.addEventListener('click', () => this.switchTab('global'));
    this.serverTabBtn?.addEventListener('click', () => this.switchTab('server'));
    panel.querySelector('#scratchpad-copy-btn')?.addEventListener('click', () => void this.copyNote());
    panel.querySelector('#scratchpad-export-btn')?.addEventListener('click', () => this.exportNote());
    panel.querySelector('#scratchpad-clear-btn')?.addEventListener('click', () => void this.clearNote());

    this.textareaEl?.addEventListener('input', () => {
      this.dirty = true;
      this.updateSensitiveNotice();
      this.updateCharCount();
      this.scheduleSave();
    });

    this.imeGuardCleanup = this.imeGuard.attach(panel);
    panel.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') {
        if (isImeComposing(event, this.imeGuard)) {
          event.stopPropagation();
          return;
        }
        event.preventDefault();
        event.stopPropagation();
        this.close();
      }
    });

    this.syncHeaderAndTabs();
    this.updateCharCount();
    this.setStatus('idle');
  }

  private switchTab(tab: NoteTabMode): void {
    if (tab === 'server' && this.serverId === undefined) return;
    if (this.activeTab === tab) return;
    if (this.dirty) {
      void this.flushSave();
    }
    this.activeTab = tab;
    this.syncHeaderAndTabs();
    void this.loadActiveScope({ focusOnReady: true });
  }

  private syncHeaderAndTabs(): void {
    if (!this.panelEl) return;

    if (this.storageBadgeEl) {
      this.storageBadgeEl.textContent = this.deps.isAuthenticated()
        ? t('scratchpad.storageCloud')
        : t('scratchpad.storageLocal');
    }

    const hasServer = this.serverId !== undefined;
    if (this.globalTabBtn) {
      const active = this.activeTab === 'global';
      this.globalTabBtn.classList.toggle('active', active);
      this.globalTabBtn.setAttribute('aria-pressed', String(active));
    }
    if (this.serverTabBtn) {
      this.serverTabBtn.classList.toggle('hidden', !hasServer);
      const active = hasServer && this.activeTab === 'server';
      this.serverTabBtn.classList.toggle('active', active);
      this.serverTabBtn.setAttribute('aria-pressed', String(active));
      const label = this.serverName
        ? `${t('scratchpad.scopeServer')} · ${this.serverName}`
        : t('scratchpad.scopeServer');
      this.serverTabBtn.textContent = label;
      this.serverTabBtn.title = label;
    }
  }

  private refreshLocale(): void {
    if (!this.panelEl) return;
    translateDocument(this.panelEl);
    this.syncHeaderAndTabs();
    this.setStatus(this.status);
  }

  private async loadActiveScope(options?: { focusOnReady?: boolean }): Promise<void> {
    if (!this.textareaEl || !this.deps.isAllowed()) return;
    const scope = this.currentScope();
    // loadSequence guards display state while loadedScope binds saves to the active scope
    const seq = ++this.loadSequence;
    this.loadedScope = scope;
    this.dirty = false;
    this.lastSavedContent = '';
    this.textareaEl.value = '';
    this.textareaEl.disabled = true;
    this.updateSensitiveNotice();
    this.updateCharCount();
    this.setStatus('loading');

    try {
      const record = await this.store.get(scope);
      if (seq !== this.loadSequence || this.loadedScope !== scope) return;
      this.textareaEl.value = record.content;
      this.textareaEl.disabled = false;
      this.lastSavedContent = record.content;
      this.updateSensitiveNotice();
      this.updateCharCount();
      this.setStatus(record.content ? 'saved' : 'idle');
      if (options?.focusOnReady && this.visible) {
        this.textareaEl.focus();
      }
    } catch {
      if (seq !== this.loadSequence) return;
      this.textareaEl.disabled = true;
      this.setStatus('error');
    }
  }

  private scheduleSave(): void {
    this.cancelPendingSave();
    this.setStatus('saving');
    this.saveTimer = setTimeout(() => {
      this.saveTimer = null;
      void this.flushSave();
    }, AUTO_SAVE_DELAY_MS);
  }

  private cancelPendingSave(): void {
    if (this.saveTimer !== null) {
      clearTimeout(this.saveTimer);
      this.saveTimer = null;
    }
  }

  private async flushSave(options?: { keepalive?: boolean }): Promise<void> {
    this.cancelPendingSave();
    if (!this.textareaEl || !this.deps.isAllowed()) return;
    const scope = this.loadedScope;
    const content = this.textareaEl.value;
    if (!this.dirty && content === this.lastSavedContent) return;

    this.dirty = false;
    this.setStatus('saving');
    try {
      await this.store.save(scope, content, options);
      if (this.loadedScope === scope && this.textareaEl.value === content) {
        this.lastSavedContent = content;
        this.setStatus(content ? 'saved' : 'idle');
      }
    } catch (error) {
      if (this.loadedScope === scope) {
        this.dirty = true;
        this.setStatus('error');
      }
      if (error instanceof NoteStoreError && error.code === 'contentTooLong') {
        notify(t('scratchpad.tooLong', { max: NOTE_MAX_LENGTH }), { variant: 'warning' });
      }
    }
  }

  private updateSensitiveNotice(): void {
    if (!this.sensitiveBannerEl || !this.textareaEl) return;
    const content = this.textareaEl.value;
    const looksSensitive = Boolean(content) && isSensitiveKeyOrValue('', content);
    this.sensitiveBannerEl.classList.toggle('hidden', !looksSensitive);
  }

  private updateCharCount(): void {
    if (!this.countEl || !this.textareaEl) return;
    const len = [...this.textareaEl.value].length;
    this.countEl.textContent = `${len}/${NOTE_MAX_LENGTH}`;
  }

  private setStatus(status: SaveStatus): void {
    this.status = status;
    if (this.statusDotEl) {
      this.statusDotEl.className = `scratchpad-status-dot scratchpad-status-${status}`;
    }
    if (!this.statusTextEl) return;
    switch (status) {
      case 'loading':
        this.statusTextEl.textContent = t('common.loading');
        break;
      case 'saving':
        this.statusTextEl.textContent = t('scratchpad.saving');
        break;
      case 'saved':
        this.statusTextEl.textContent = t('scratchpad.saved');
        break;
      case 'error':
        this.statusTextEl.textContent = t('scratchpad.saveFailed');
        break;
      default:
        this.statusTextEl.textContent = t('scratchpad.ready');
        break;
    }
  }

  private async copyNote(): Promise<void> {
    const text = this.textareaEl?.value ?? '';
    if (!text) {
      notify(t('scratchpad.empty'));
      return;
    }
    const ok = await copyTextToClipboard(text);
    notify(ok ? t('scratchpad.copied') : t('scratchpad.copyFailed'), {
      variant: ok ? 'success' : 'danger',
    });
  }

  private exportNote(): void {
    const text = this.textareaEl?.value ?? '';
    if (!text) {
      notify(t('scratchpad.empty'));
      return;
    }
    const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    const scopeLabel =
      this.activeTab === 'server' && this.serverId
        ? `server-${this.serverId}`
        : 'global';
    const dateStr = new Date().toISOString().replace(/[:.]/g, '-');
    a.download = `scratchpad_${scopeLabel}_${dateStr}.txt`;
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }

  private async clearNote(): Promise<void> {
    if (!this.textareaEl || !this.textareaEl.value) return;
    const confirmed = await confirmAction({
      title: t('scratchpad.clear'),
      message: t('scratchpad.clearConfirm'),
      confirmText: t('common.confirm'),
      cancelText: t('common.cancel'),
      variant: 'danger',
    });
    if (!confirmed) return;
    this.textareaEl.value = '';
    this.dirty = true;
    this.updateSensitiveNotice();
    this.updateCharCount();
    await this.flushSave();
    this.textareaEl.focus();
  }
}
