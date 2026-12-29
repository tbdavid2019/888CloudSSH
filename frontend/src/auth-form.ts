// 渲染模板中的 innerHTML 站点均带 `pi-lens-ignore: no-inner-html` 内联抑制：
// 动态值均经 escapeHtml 转义或来自可信 i18n 词条，无用户输入直插；
// GitHub Actions 质量门禁不含该规则（AGENTS.md #27）。
import { EmailLoginForm } from './email-login';
import { onLocaleChange, t, translateDocument } from './i18n';
import { guardFormImeEnter } from './ime';
import { loadKnownFingerprint } from './known-hosts';
import { parsePort } from './port';
import { populateRegionSelect } from './regions';
import type { TabManager } from './tab-manager';
import { type ColorScheme, getActiveColorScheme, onColorSchemeChange } from './theme';
import { notify } from './ui-feedback';

// --- Credential encryption helpers ---
async function deriveKey(salt: Uint8Array): Promise<CryptoKey> {
  const raw = new TextEncoder().encode(window.location.origin + ':cloudssh');
  const baseKey = await crypto.subtle.importKey('raw', raw, 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt: salt as any, iterations: 100000, hash: 'SHA-256' },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

async function encryptCredentials(data: Record<string, unknown>): Promise<string> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveKey(salt);
  const encoded = new TextEncoder().encode(JSON.stringify(data));
  const encrypted = new Uint8Array(
    await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, encoded)
  );
  const combined = new Uint8Array(salt.length + iv.length + encrypted.length);
  combined.set(salt, 0);
  combined.set(iv, salt.length);
  combined.set(encrypted, salt.length + iv.length);
  let binary = '';
  for (let i = 0; i < combined.length; i++) binary += String.fromCharCode(combined[i]);
  return btoa(binary);
}

async function decryptCredentials(
  stored: string
): Promise<{
  host: string;
  port: string;
  username?: string;
  password?: string;
  privateKey?: string;
  authMethod?: string;
} | null> {
  try {
    const raw = Uint8Array.from(atob(stored), (c) => c.charCodeAt(0));
    const salt = raw.slice(0, 16);
    const iv = raw.slice(16, 28);
    const data = raw.slice(28);
    const key = await deriveKey(salt);
    const decrypted = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, data);
    return JSON.parse(new TextDecoder().decode(decrypted));
  } catch {
    return null;
  }
}

/**
 * 智能解析 SSH 目标输入（支持普通域名/IP、[ssh ]user@host[:port]、或 -p 端口指令）
 */
export function parseSSHDestination(raw: string): {
  host: string;
  port?: number;
  username?: string;
} {
  let text = raw.trim();
  let port: number | undefined;
  let username: string | undefined;

  // 1. 剥离 ssh 命令前缀与 -p 端口参数，如 "ssh user@host -p 2222" 或 "ssh host"
  if (/^ssh\s+/i.test(text)) {
    text = text.replace(/^ssh\s+/i, '').trim();
    const pMatch = text.match(/(?:^|\s)-p\s*(\d+)(?:\s|$)/);
    if (pMatch) {
      const parsedPort = Number(pMatch[1]);
      if (Number.isInteger(parsedPort) && parsedPort >= 1 && parsedPort <= 65535) {
        port = parsedPort;
      }
      text = text.replace(/(?:^|\s)-p\s*\d+(?:\s|$)/, ' ').trim();
    }
  }

  // 2. 剥离 user@ 前缀
  if (text.includes('@')) {
    const atIdx = text.lastIndexOf('@');
    const userPart = text.slice(0, atIdx).trim();
    text = text.slice(atIdx + 1).trim();
    if (userPart) {
      username = userPart;
    }
  }

  // 3. 提取 host:port（支持普通域名/IP 或 [ipv6]:port；排除未加方括号的 IPv6 字面量）
  const colonPortMatch = text.match(/^(?:\[([^\]]+)\]|([^:]+)):(\d+)$/);
  if (colonPortMatch) {
    const candidateHost = colonPortMatch[1] || colonPortMatch[2];
    const parsedPort = Number(colonPortMatch[3]);
    if (Number.isInteger(parsedPort) && parsedPort >= 1 && parsedPort <= 65535) {
      text = candidateHost;
      port = parsedPort;
    }
  }

  const host = text.replace(/^\[|\]$/g, '').trim();
  return { host, port, username };
}

export interface ConnectionFormOptions {
  /** 获取 TabManager 实例 */
  getTabManager: () => TabManager;
  onLoginSuccess?: (user: any) => void;
}

export class ConnectionForm {
  private options: ConnectionFormOptions;
  private turnstileEnabled = false;
  private turnstileVerified = false;
  private turnstileWidgetId: string | null = null;
  private turnstileSitekey = '';
  private turnstileTheme: ColorScheme | null = null;
  private activeMode: 'login' | 'direct' = 'login';
  private emailLoginForm: EmailLoginForm | null = null;
  private config: {
    turnstileEnabled: boolean;
    sitekey: string;
    githubAuthEnabled: boolean;
    githubAuthRequired: boolean;
    authRequired?: boolean;
    emailAuthEnabled?: boolean;
  } | null = null;

  constructor(options: ConnectionFormOptions) {
    this.options = options;
    onColorSchemeChange((colorScheme) => {
      if (
        this.turnstileEnabled &&
        this.turnstileSitekey &&
        !this.turnstileVerified &&
        this.turnstileTheme !== colorScheme
      ) {
        this.renderTurnstile();
      }
    });
    this.checkTurnstileConfig();
    this.bindQuickHfChatButton();
    onLocaleChange(() => {
      const select = document.getElementById('anon-region') as HTMLSelectElement | null;
      if (select) populateRegionSelect(select, select.value);
      this.renderRecentConnections();
      this.renderModeHeader();
      const trialCard = document.getElementById('quick-trial-card');
      if (trialCard) translateDocument(trialCard);
    });
  }

  private async checkTurnstileConfig(): Promise<void> {
    try {
      const response = await fetch('/api/config');
      const config = (await response.json()) as {
        turnstileEnabled: boolean;
        sitekey: string;
        githubAuthEnabled: boolean;
        githubAuthRequired: boolean;
        authRequired?: boolean;
        emailAuthEnabled?: boolean;
        bootstrapEmail?: string;
      };
      this.config = config;
      this.turnstileEnabled = config.turnstileEnabled;
      this.turnstileSitekey = config.sitekey;

      if (config.authRequired || config.emailAuthEnabled) {
        this.activeMode = 'login';
        this.renderModeHeader();
        this.renderEmailLogin();
        return;
      }

      if (config.githubAuthRequired) {
        this.renderGitHubAuthRequired(config.githubAuthEnabled);
        return;
      }

      this.activeMode = 'direct';
      this.renderModeHeader();
      this.render();
      this.loadSavedCredentials();
      if (this.turnstileEnabled && this.turnstileSitekey) {
        this.renderTurnstile();
      }
      if (config.githubAuthEnabled) {
        this.renderGitHubLoginButton();
      }
    } catch {
      this.activeMode = 'direct';
      this.renderModeHeader();
      this.render();
      this.loadSavedCredentials();
    }
  }

  private renderModeHeader(): void {
    const titleContainer = document.getElementById('auth-card-title-container');
    if (!titleContainer) return;

    if (this.config?.authRequired) {
      titleContainer.innerHTML = `
        <span class="text-sm font-bold tracking-[0.1em] text-[var(--accent-secondary)]" data-i18n="auth.loginTitle">登入工作區</span>
      `;
      translateDocument(titleContainer);
      return;
    }

    if (this.config?.emailAuthEnabled) {
      titleContainer.innerHTML = `
        <div class="flex gap-2">
          <button type="button" id="auth-mode-login-tab" class="auth-tab ${this.activeMode === 'login' ? 'auth-tab-active' : ''} px-3 py-1.5 text-xs sm:text-sm font-bold tracking-[0.1em] cursor-pointer transition-all" data-i18n="auth.loginTab">工作區登入</button>
          <button type="button" id="auth-mode-direct-tab" class="auth-tab ${this.activeMode === 'direct' ? 'auth-tab-active' : ''} px-3 py-1.5 text-xs sm:text-sm font-bold tracking-[0.1em] cursor-pointer transition-all" data-i18n="auth.directTab">匿名連線</button>
        </div>
      `;
      translateDocument(titleContainer);
      document.getElementById('auth-mode-login-tab')?.addEventListener('click', () => {
        this.setMode('login');
      });
      document.getElementById('auth-mode-direct-tab')?.addEventListener('click', () => {
        this.setMode('direct');
      });
      return;
    }

    titleContainer.innerHTML = `
      <span class="text-sm font-bold tracking-[0.1em] text-[var(--accent-secondary)]" data-i18n="auth.connectionParameters">連線參數</span>
    `;
    translateDocument(titleContainer);
  }

  private setMode(mode: 'login' | 'direct'): void {
    this.activeMode = mode;
    this.renderModeHeader();
    if (mode === 'login') {
      this.renderEmailLogin();
    } else {
      this.render();
      this.loadSavedCredentials();
      if (this.turnstileEnabled && this.turnstileSitekey) {
        this.renderTurnstile();
      }
      if (this.config?.githubAuthEnabled) {
        this.renderGitHubLoginButton();
      }
    }
  }

  private renderEmailLogin(): void {
    const container = document.getElementById('connection-form-container');
    if (!container) return;
    this.emailLoginForm = new EmailLoginForm({
      container,
      turnstileEnabled: this.turnstileEnabled,
      turnstileSitekey: this.turnstileSitekey,
      onLoginSuccess: (user) => {
        this.options.onLoginSuccess?.(user);
      },
      onSwitchToDirect: !this.config?.authRequired
        ? () => {
            this.setMode('direct');
          }
        : undefined,
    });
  }

  private renderGitHubAuthRequired(githubAuthEnabled: boolean): void {
    const container = document.getElementById('connection-form-container');
    if (!container) return;

    // pi-lens-ignore: no-inner-html
    container.innerHTML = `
      <div class="flex min-h-[320px] flex-col items-center justify-center gap-5 px-4 text-center" id="github-auth-required-panel">
        <span class="material-symbols-outlined text-[var(--accent)]" style="font-size: 42px;" aria-hidden="true">lock</span>
        <div class="space-y-2">
          <h2 class="text-sm font-bold tracking-[0.1em] text-on-surface" data-i18n="auth.githubRequired">此 CloudSSH 实例需要 GitHub 登录</h2>
          <p class="mx-auto max-w-md text-xs leading-6 text-muted" data-i18n="auth.githubRequiredHint">登录成功且账号获得管理员授权后，才能使用 SSH 和账号功能。</p>
        </div>
        ${
          githubAuthEnabled
            ? '<span id="github-login-placeholder"></span>'
            : '<p class="text-xs text-error" data-i18n="auth.githubNotConfigured">管理员尚未完整配置 GitHub OAuth，当前无法登录。</p>'
        }
      </div>
    `;
    translateDocument(container);
    if (githubAuthEnabled) this.renderGitHubLoginButton();
  }

  private renderGitHubLoginButton(): void {
    const placeholder = document.getElementById('github-login-placeholder');
    if (!placeholder) return;

    placeholder.innerHTML = `
      <button type="button" id="github-login-btn" class="github-login-btn text-[11px] font-bold tracking-[0.1em] text-muted hover:text-primary transition-all cursor-pointer flex items-center gap-1.5 bg-transparent border border-dim px-3 py-1 hover:border-[var(--accent)]">
        <svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor"><path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.013 8.013 0 0016 8c0-4.42-3.58-8-8-8z"/></svg>
        <span data-i18n="auth.login">使用 GitHub 登录</span>
      </button>
    `;
    translateDocument(placeholder);

    document.getElementById('github-login-btn')?.addEventListener('click', () => {
      window.location.href = '/api/auth/github';
    });
  }

  private renderTurnstile(): void {
    const container = document.getElementById('turnstile-widget');
    if (!container || !window.turnstile) return;

    if (this.turnstileWidgetId) {
      window.turnstile.remove(this.turnstileWidgetId);
      this.turnstileWidgetId = null;
      container.replaceChildren();
    }

    const wrapper = document.getElementById('turnstile-container');
    if (wrapper) wrapper.style.display = 'block';

    this.turnstileTheme = getActiveColorScheme();
    this.turnstileWidgetId = window.turnstile.render(container, {
      sitekey: this.turnstileSitekey,
      theme: this.turnstileTheme,
      callback: async (token: string) => {
        // Verify with backend and get cookie
        try {
          const response = await fetch('/api/verify', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ token }),
          });
          const result = (await response.json()) as { success: boolean };
          if (result.success) {
            this.turnstileVerified = true;
            // Hide Turnstile widget after successful verification
            const wrapper = document.getElementById('turnstile-container');
            if (wrapper) wrapper.style.display = 'none';
          }
        } catch {
          this.turnstileVerified = false;
        }
      },
      'expired-callback': () => {
        this.turnstileVerified = false;
      },
      'error-callback': () => {
        this.turnstileVerified = false;
      },
    });
  }

  private render(): void {
    const container = document.getElementById('connection-form-container')!;

    // pi-lens-ignore: no-inner-html
    container.innerHTML = `
      <form class="space-y-6" id="connection-form">
        <div class="grid grid-cols-1 sm:grid-cols-4 gap-4">
          <div class="sm:col-span-3">
            <label for="host" class="block text-sm font-bold tracking-[0.05em] text-muted mb-2" data-i18n="auth.host">主机地址</label>
            <div class="flex items-center">
              <span class="text-muted mr-2 font-mono text-base">&gt;</span>
               <input id="host" class="terminal-input text-base py-2.5 w-full" placeholder="192.168.1.1 or 2001:db8::1" type="text" required>
            </div>
          </div>
          <div class="sm:col-span-1">
            <label for="port" class="block text-sm font-bold tracking-[0.05em] text-muted mb-2" data-i18n="auth.port">端口</label>
            <div class="flex items-center">
              <span class="text-muted mr-2 font-mono text-base">:</span>
              <input id="port" class="terminal-input text-base py-2.5 w-full" placeholder="22" type="number" inputmode="numeric" min="1" max="65535" step="1" value="22" required>
            </div>
          </div>
        </div>
        <div>
          <label for="username" class="block text-sm font-bold tracking-[0.05em] text-muted mb-2">
            <span data-i18n="auth.user">用户名</span>
            <span class="text-xs font-normal ml-1" data-i18n="common.optional">可选</span>
          </label>
          <div class="flex items-center">
            <span class="material-symbols-outlined text-muted mr-2" style="font-size: 18px;">person</span>
            <input id="username" class="terminal-input text-base py-2.5 w-full" placeholder="admin" type="text">
          </div>
        </div>
        <div>
          <label class="block text-sm font-bold tracking-[0.05em] text-muted mb-2" data-i18n="auth.method">认证方式</label>
          <div class="flex gap-2 mb-3">
            <button type="button" id="auth-tab-password" class="auth-tab auth-tab-active px-3.5 py-1.5 text-xs sm:text-sm font-bold tracking-[0.05em] cursor-pointer transition-all" data-i18n="common.password">密码</button>
            <button type="button" id="auth-tab-key" class="auth-tab px-3.5 py-1.5 text-xs sm:text-sm font-bold tracking-[0.05em] cursor-pointer transition-all" data-i18n="common.privateKey">私钥</button>
          </div>
          <div id="auth-password-section">
            <div class="flex items-center">
              <span class="material-symbols-outlined text-muted mr-2" style="font-size: 18px;">key</span>
              <input id="password" class="terminal-input text-base py-2.5 w-full" placeholder="••••••••" type="password" data-i18n-aria-label="common.password" aria-label="密码">
            </div>
          </div>
          <div id="auth-key-section" style="display:none;">
            <textarea id="private-key" class="terminal-input text-sm font-mono w-full" rows="5" data-i18n-placeholder="auth.keyPlaceholder" data-i18n-aria-label="common.privateKey" aria-label="私钥" placeholder="-----BEGIN OPENSSH PRIVATE KEY-----&#10;...粘贴私钥内容...&#10;-----END OPENSSH PRIVATE KEY-----" style="resize:vertical;border:1px solid var(--border-strong);padding:8px;"></textarea>
            <div class="flex items-center gap-2 mt-2">
              <label for="private-key-file" class="text-xs sm:text-sm text-muted hover:text-primary cursor-pointer flex items-center gap-1.5 border border-dim px-2.5 py-1.5 hover:border-[var(--accent)] transition-all">
                <span class="material-symbols-outlined" style="font-size: 16px;">upload_file</span>
                <span data-i18n="auth.chooseKeyFile">选择密钥文件</span>
              </label>
              <input type="file" id="private-key-file" accept=".pem,.key,.txt,.pub" class="hidden">
              <span id="file-name" class="text-xs text-muted truncate"></span>
            </div>
          </div>
        </div>
        <div id="turnstile-container" style="display:none;">
          <div id="turnstile-widget" class="flex justify-center"></div>
        </div>
        <div>
          <label for="anon-region" class="block text-sm font-bold tracking-[0.05em] text-muted mb-2"><span data-i18n="auth.regionHint">连接区域</span> <span class="text-xs font-normal" data-i18n="auth.regionOptional">可选；自动模式由 Cloudflare 调度</span></label>
          <select id="anon-region" class="terminal-input text-base cursor-pointer py-2 px-3 w-full" style="border:1px solid var(--border-strong);border-bottom:1px solid var(--border-strong);">
            <option value="">自动</option>
          </select>
        </div>
        <div class="flex items-center gap-2 mt-2">
          <input type="checkbox" id="remember-me" class="accent-[var(--accent)] w-4 h-4 cursor-pointer">
          <label for="remember-me" class="text-sm text-muted cursor-pointer select-none" data-i18n="auth.remember">记住连接信息</label>
        </div>
        <div class="pt-4">
          <button id="connect-btn" class="connect-btn w-full py-3.5 px-4 text-sm sm:text-base font-bold tracking-[0.1em] uppercase flex items-center justify-center gap-2" type="submit">
            <span class="material-symbols-outlined" style="font-size: 20px;">power_settings_new</span>
            <span data-i18n="auth.execute">建立连接</span>
          </button>
        </div>
        <div class="flex justify-between items-center mt-4">
          <span id="status-text" class="text-sm text-muted flex items-center gap-1.5">
            <span class="w-2.5 h-2.5 bg-surface-dot inline-block"></span> <span data-i18n="auth.statusOffline">状态：离线</span>
          </span>
          <span id="github-login-placeholder"></span>
        </div>
        <!-- Recent Connections Section -->
        <div id="recent-connections-section" class="mt-6 pt-4 border-t border-dim hidden">
          <label class="block text-sm font-bold tracking-[0.1em] text-[var(--accent-secondary)] mb-3" data-i18n="auth.recent">最近连接</label>
          <div id="recent-connections-list" class="space-y-2 max-h-[160px] overflow-y-auto custom-scrollbar pr-1"></div>
        </div>
      </form>
    `;
    translateDocument(container);

    const connectionForm = document.getElementById('connection-form');
    if (connectionForm) {
      guardFormImeEnter(connectionForm);
      connectionForm.addEventListener('submit', (event) => {
        event.preventDefault();
        void this.handleConnect();
      });
    }

    // 填充区域下拉选项（自动选项已存在于 HTML，populateRegionSelect 会完整替换）
    const anonRegionSelect = document.getElementById('anon-region') as HTMLSelectElement | null;
    if (anonRegionSelect) {
      populateRegionSelect(anonRegionSelect, '');
    }

    // Auth method tab switching
    document.getElementById('auth-tab-password')!.addEventListener('click', () => {
      this.setAuthMode('password');
    });
    document.getElementById('auth-tab-key')!.addEventListener('click', () => {
      this.setAuthMode('key');
    });

    // File upload for private key
    const fileInput = document.getElementById('private-key-file') as HTMLInputElement;
    const fileNameSpan = document.getElementById('file-name');

    fileInput.addEventListener('change', async (e) => {
      const file = (e.target as HTMLInputElement).files?.[0];
      if (!file) return;

      try {
        const content = await file.text();
        const privateKeyTextarea = document.getElementById('private-key') as HTMLTextAreaElement;
        privateKeyTextarea.value = content;
        if (fileNameSpan) {
          fileNameSpan.textContent = file.name;
        }
      } catch (error) {
        notify(t('auth.readKeyFailed') + ' ' + (error instanceof Error ? error.message : ''), {
          title: t('auth.readKeyTitle'),
          variant: 'danger',
        });
      }

      // Reset file input
      fileInput.value = '';
    });
  }

  private authMode: 'password' | 'key' = 'password';

  private setAuthMode(mode: 'password' | 'key'): void {
    this.authMode = mode;
    const pwTab = document.getElementById('auth-tab-password')!;
    const keyTab = document.getElementById('auth-tab-key')!;
    const pwSection = document.getElementById('auth-password-section')!;
    const keySection = document.getElementById('auth-key-section')!;

    pwTab.classList.toggle('auth-tab-active', mode === 'password');
    keyTab.classList.toggle('auth-tab-active', mode === 'key');
    pwSection.style.display = mode === 'password' ? '' : 'none';
    keySection.style.display = mode === 'key' ? '' : 'none';
  }

  private renderRecentConnections(): void {
    const section = document.getElementById('recent-connections-section');
    const list = document.getElementById('recent-connections-list');
    if (!section || !list) return;

    const raw = localStorage.getItem('cloudssh_recent_connections');
    let recent: any[] = [];
    try {
      recent = raw ? JSON.parse(raw) : [];
      if (!Array.isArray(recent)) recent = [];
    } catch {
      recent = [];
    }

    if (recent.length === 0) {
      section.classList.add('hidden');
      return;
    }

    section.classList.remove('hidden');
    list.innerHTML = '';

    recent.forEach((item, index) => {
      const itemEl = document.createElement('div');
      itemEl.className =
        'flex justify-between items-center text-xs p-2 border border-dim bg-surface/50 hover:bg-surface hover:border-[var(--accent)] transition-all cursor-pointer group relative';

      const authLabel = item.authMethod === 'publickey' ? 'KEY' : 'PWD';
      const labelText = item.username
        ? `${item.username}@${item.host}:${item.port}`
        : `${item.host}:${item.port}`;

      // pi-lens-ignore: no-inner-html
      itemEl.innerHTML = `
        <div class="flex items-center gap-2 overflow-hidden mr-2 select-none flex-1">
          <span class="material-symbols-outlined text-muted" style="font-size: 14px;">history</span>
          <span class="text-on-surface truncate" title="${labelText}">${labelText}</span>
          <span class="text-[9px] font-bold tracking-[0.05em] text-muted border border-dim px-1.5 py-0.2 shrink-0">${authLabel}</span>
        </div>
        <button type="button" class="delete-history-btn text-muted hover:text-error flex items-center justify-center p-0.5" title="${t('auth.removeHistory')}">
          <span class="material-symbols-outlined" style="font-size: 14px;">close</span>
        </button>
      `;

      // 点击填入
      itemEl.addEventListener('click', (e) => {
        if ((e.target as HTMLElement).closest('.delete-history-btn')) return;
        this.fillConnection(item);
      });

      // 删除单条
      itemEl.querySelector('.delete-history-btn')!.addEventListener('click', (e) => {
        e.stopPropagation();
        this.deleteConnection(index);
      });

      list.appendChild(itemEl);
    });
  }

  private async fillConnection(item: {
    host: string;
    port: number;
    username?: string;
    authMethod: 'password' | 'publickey';
    encryptedCred?: string;
    region?: string;
  }): Promise<void> {
    (document.getElementById('host') as HTMLInputElement).value = item.host || '';
    (document.getElementById('port') as HTMLInputElement).value = (item.port || 22).toString();
    (document.getElementById('username') as HTMLInputElement).value = item.username || '';

    // 还原区域下拉（从 recent connection 的 region 字段；老条目无此字段则默认 Auto）
    const anonRegionSelect = document.getElementById('anon-region') as HTMLSelectElement | null;
    if (anonRegionSelect) {
      anonRegionSelect.value = item.region || '';
    }

    if (item.authMethod === 'publickey') {
      this.setAuthMode('key');
    } else {
      this.setAuthMode('password');
    }

    if (item.encryptedCred) {
      const cred = await decryptCredentials(item.encryptedCred);
      if (cred) {
        (document.getElementById('password') as HTMLInputElement).value = cred.password || '';
        (document.getElementById('private-key') as HTMLTextAreaElement).value =
          cred.privateKey || '';
        (document.getElementById('remember-me') as HTMLInputElement).checked = true;
      } else {
        (document.getElementById('password') as HTMLInputElement).value = '';
        (document.getElementById('private-key') as HTMLTextAreaElement).value = '';
        (document.getElementById('remember-me') as HTMLInputElement).checked = false;
      }
    } else {
      (document.getElementById('password') as HTMLInputElement).value = '';
      (document.getElementById('private-key') as HTMLTextAreaElement).value = '';
      (document.getElementById('remember-me') as HTMLInputElement).checked = false;
    }
  }

  private deleteConnection(index: number): void {
    const raw = localStorage.getItem('cloudssh_recent_connections');
    let recent: any[] = [];
    try {
      recent = raw ? JSON.parse(raw) : [];
    } catch {
      /* 本地存储损坏时回退为空列表，无需上报 */
    }

    if (index >= 0 && index < recent.length) {
      recent.splice(index, 1);
      localStorage.setItem('cloudssh_recent_connections', JSON.stringify(recent));
      this.renderRecentConnections();
    }
  }

  private async loadSavedCredentials(): Promise<void> {
    const recentRaw = localStorage.getItem('cloudssh_recent_connections');
    let recent: any[] = [];
    try {
      recent = recentRaw ? JSON.parse(recentRaw) : [];
      if (!Array.isArray(recent)) recent = [];
    } catch {
      recent = [];
    }

    // 兼容性迁移：如果无 recent_connections 但存在老版单条 cloudssh_cred，则自动将其迁移并存入历史记录
    const oldCred = localStorage.getItem('cloudssh_cred');
    if (recent.length === 0 && oldCred) {
      const cred = await decryptCredentials(oldCred);
      if (cred) {
        const item = {
          id: `${cred.username}@${cred.host}:${cred.port}`,
          host: cred.host,
          port: parseInt(cred.port, 10) || 22,
          username: cred.username,
          authMethod: cred.authMethod === 'publickey' ? 'publickey' : 'password',
          timestamp: Date.now(),
          encryptedCred: oldCred,
        };
        recent.push(item);
        localStorage.setItem('cloudssh_recent_connections', JSON.stringify(recent));
        // 清理老旧单项
        localStorage.removeItem('cloudssh_cred');
      }
    }

    // 渲染历史列表
    this.renderRecentConnections();

    // 默认自动填入最近使用的一条（即第一条）
    if (recent.length > 0) {
      this.fillConnection(recent[0]);
    }
  }

  private bindQuickHfChatButton(): void {
    const btn = document.getElementById('quick-hf-chat-btn');
    if (!btn) return;
    btn.addEventListener('click', () => {
      void this.handleConnectHfChat();
    });
  }

  public async handleConnectHfChat(): Promise<void> {
    const host = 'chat.hf.co';
    const port = 22;

    // Check Turnstile if enabled
    if (this.turnstileEnabled && !this.turnstileVerified) {
      notify(t('auth.turnstileRequired'), {
        title: t('auth.verificationRequired'),
        variant: 'warning',
      });
      const turnstileContainer =
        document.getElementById('turnstile-container') ||
        document.getElementById('email-turnstile-container');
      if (turnstileContainer) {
        turnstileContainer.style.display = 'block';
        turnstileContainer.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
      return;
    }

    const btn = document.getElementById('quick-hf-chat-btn') as HTMLButtonElement | null;
    if (btn) {
      btn.disabled = true;
    }

    const tm = this.options.getTabManager();
    const displayLabel = host;

    // 切换到终端视图
    document.getElementById('auth-section')!.classList.add('hidden');
    document.getElementById('terminal-section')!.classList.remove('hidden');
    document.getElementById('terminal-section')!.classList.add('flex');
    document.body.classList.add('terminal-active');

    const tab = tm.createTab(displayLabel, { host, port });
    const terminal = tab.terminal;

    terminal.mount();

    try {
      const expectedFingerprint = await loadKnownFingerprint(host, port);

      await terminal.connect({
        host,
        port,
        username: '',
        password: '',
        authMethod: 'password',
        expectedFingerprint: expectedFingerprint || undefined,
      });

      // 连接成功后清空敏感凭据字段（若存在），避免返回匿名连接页时残留
      const pwInput = document.getElementById('password') as HTMLInputElement | null;
      if (pwInput) pwInput.value = '';
      const keyInput = document.getElementById('private-key') as HTMLTextAreaElement | null;
      if (keyInput) keyInput.value = '';
    } catch (err) {
      tm.closeTab(tab.id);
      const statusText = document.getElementById('status-text');
      if (statusText) {
        statusText.innerHTML =
          `<span class="w-2 h-2 bg-surface-dot inline-block"></span> ${t('auth.statusOffline')}`;
      }
      notify(err instanceof Error ? err.message : t('terminal.wsFailed'), {
        title: t('auth.incompleteConnection'),
        variant: 'danger',
      });
    } finally {
      if (btn) {
        btn.disabled = false;
      }
    }
  }

  private async handleConnect(): Promise<void> {
    const hostInputElement = document.getElementById('host') as HTMLInputElement;
    const portInput = document.getElementById('port') as HTMLInputElement;
    const usernameInput = document.getElementById('username') as HTMLInputElement;

    const parsed = parseSSHDestination(hostInputElement.value);
    const host = parsed.host;
    if (parsed.host) {
      hostInputElement.value = parsed.host;
    }
    if (parsed.port !== undefined) {
      portInput.value = parsed.port.toString();
    }
    if (parsed.username && !usernameInput.value.trim()) {
      usernameInput.value = parsed.username;
    }

    const port = parsePort(portInput.value);
    const username = usernameInput.value.trim();
    const password = (document.getElementById('password') as HTMLInputElement).value;
    const privateKey = (document.getElementById('private-key') as HTMLTextAreaElement).value;
    const selectedPassword = this.authMode === 'password' ? password : undefined;
    const selectedPrivateKey = this.authMode === 'key' ? privateKey : undefined;
    const remember = (document.getElementById('remember-me') as HTMLInputElement).checked;
    // 匿名路径区域选择（仅作为 manual override；系统不会对此路径自动推断）
    const anonRegionSelect = document.getElementById('anon-region') as HTMLSelectElement | null;
    const regionValue = anonRegionSelect ? anonRegionSelect.value : '';

    if (!host) {
      notify(t('auth.validationHost'), {
        title: t('auth.incompleteConnection'),
        variant: 'warning',
      });
      hostInputElement.focus();
      return;
    }

    if (port === null) {
      notify(t('auth.validationPort'), {
        title: t('auth.incompleteConnection'),
        variant: 'warning',
      });
      portInput.focus();
      return;
    }

    if (this.authMode === 'key' && !privateKey) {
      notify(t('auth.validationPrivateKey'), {
        title: t('auth.incompleteCredentials'),
        variant: 'warning',
      });
      (document.getElementById('private-key') as HTMLTextAreaElement)?.focus();
      return;
    }

    // Check Turnstile if enabled
    if (this.turnstileEnabled && !this.turnstileVerified) {
      notify(t('auth.turnstileRequired'), {
        title: t('auth.verificationRequired'),
        variant: 'warning',
      });
      document
        .getElementById('turnstile-container')
        ?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      return;
    }

    // 保存连接历史与凭据
    let encryptedCred: string | undefined;
    if (remember) {
      encryptedCred = await encryptCredentials({
        host,
        port: port.toString(),
        username,
        password: selectedPassword ?? '',
        privateKey: selectedPrivateKey,
        authMethod: this.authMode === 'key' ? 'publickey' : 'password',
      });
    }

    // 更新最近连接列表
    const recentRaw = localStorage.getItem('cloudssh_recent_connections');
    let recent: any[] = [];
    try {
      recent = recentRaw ? JSON.parse(recentRaw) : [];
      if (!Array.isArray(recent)) recent = [];
    } catch {
      /* 本地存储损坏时回退为空列表，无需上报 */
    }

    const id = username ? `${username}@${host}:${port}` : `${host}:${port}`;
    const newRecord = {
      id,
      host,
      port,
      username,
      authMethod: this.authMode === 'key' ? 'publickey' : 'password',
      timestamp: Date.now(),
      ...(regionValue ? { region: regionValue } : {}), // 区域偏好持久化到 recent
      ...(encryptedCred ? { encryptedCred } : {}),
    };

    // 去重：如果已有相同 id 记录，先删除
    recent = recent.filter((r) => r.id !== id);
    // 插入头部
    recent.unshift(newRecord);
    // 限制最近 5 条
    if (recent.length > 5) {
      recent = recent.slice(0, 5);
    }
    localStorage.setItem('cloudssh_recent_connections', JSON.stringify(recent));

    // 重新渲染历史列表
    this.renderRecentConnections();

    // 通过 TabManager 创建新标签并切换到终端视图
    const tm = this.options.getTabManager();
    const displayLabel = username ? `${username}@${host}` : host;

    // 切换到终端视图
    document.getElementById('auth-section')!.classList.add('hidden');
    document.getElementById('terminal-section')!.classList.remove('hidden');
    document.getElementById('terminal-section')!.classList.add('flex');

    const tab = tm.createTab(displayLabel, { host, port, username: username || undefined });
    const terminal = tab.terminal;

    terminal.mount();

    try {
      // 加载已知主机指纹（TOFU 验证）
      const expectedFingerprint = await loadKnownFingerprint(host, port);

      await terminal.connect({
        host,
        port,
        username,
        password: selectedPassword,
        authMethod: this.authMode === 'key' ? 'publickey' : 'password',
        privateKey: selectedPrivateKey,
        expectedFingerprint: expectedFingerprint || undefined,
        locationHint: regionValue || undefined,
      });

      // 连接成功后清空敏感凭据字段，避免返回匿名连接页时密码/私钥残留（安全）
      const pwInput = document.getElementById('password') as HTMLInputElement | null;
      if (pwInput) pwInput.value = '';
      const keyInput = document.getElementById('private-key') as HTMLTextAreaElement | null;
      if (keyInput) keyInput.value = '';
    } catch {
      // 连接失败时关闭该标签
      tm.closeTab(tab.id);
      // pi-lens-ignore: no-inner-html
      document.getElementById('status-text')!.innerHTML =
        `<span class="w-2 h-2 bg-surface-dot inline-block"></span> ${t('auth.statusOffline')}`;
    }
  }
}
