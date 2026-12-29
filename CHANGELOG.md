# Changelog

888CloudSSH 的變更紀錄使用日期，不使用版本號。

## 2026-12-29

### Updated
- `root:devDependencies` `typescript` (`5.7.2` → `5.9.3`)
- `frontend:devDependencies` `typescript` (`5.7.2` → `5.9.3`)
- `root:devDependencies` `@axe-core/playwright` (`4.12.1` → `4.14.1`)
- `root:devDependencies` `@cloudflare/workers-types` (`4.20260630.1` → `4.20260702.1`)
- `root:devDependencies` `@playwright/test` (`1.62.0` → `1.66.1`)
- `root:devDependencies` `@types/node` (`26.2.0` → `26.6.12`)
- `root:devDependencies` `wrangler` (`4.125.0` → `4.176.2`)
- `frontend:dependencies` `@codemirror/commands` (`6.11.0` → `6.11.2`)
- `frontend:dependencies` `@codemirror/lang-markdown` (`6.5.2` → `6.5.3`)
- `frontend:dependencies` `@codemirror/lang-yaml` (`6.1.3` → `6.1.4`)
- `frontend:dependencies` `@codemirror/language` (`6.12.4` → `6.13.1`)
- `frontend:dependencies` `@codemirror/legacy-modes` (`6.5.3` → `6.5.5`)
- `frontend:dependencies` `@codemirror/search` (`6.7.1` → `6.7.3`)
- `frontend:dependencies` `@codemirror/state` (`6.7.1` → `6.7.6`)
- `frontend:dependencies` `@codemirror/view` (`6.43.9` → `6.44.3`)
- `frontend:dependencies` `@lezer/highlight` (`1.2.3` → `1.2.5`)
- `frontend:dependencies` `dompurify` (`3.5.0` → `3.5.2`)
- `frontend:dependencies` `marked` (`18.0.5` → `18.4.2`)
- `frontend:dependencies` `trzsz` (`1.1.6` → `1.1.8`)
- `frontend:devDependencies` `autoprefixer` (`10.5.4` → `10.7.1`)
- `frontend:devDependencies` `postcss` (`8.5.23` → `8.5.35`)
- `workspace:override` `nanoid` (`3.3.18` → `3.3.20`)
- `workspace:override` `postcss-selector-parser` (`6.1.5` → `6.1.6`)
- `workspace:override` `sharp` (`0.35.5` → `0.35.6`)
- `workspace:override` `source-map-js` (`1.2.2` → `1.3.0`)
- `workspace:override` `undici` (`7.30.1` → `7.30.5`)

## 2026-12-26

### Fixed

- 完整修復全站搜尋窗、輸入窗、表單與快捷鍵的 IME（中文／CJK 輸入法）組字防護問題：
  - 新增共用 IME 防護模組 (`frontend/src/ime.ts`)：同時涵蓋 `event.isComposing`、`event.keyCode === 229`（含 `which === 229`）、`compositionstart`／`compositionend` 追蹤，以及 Safari 在 `compositionend` 後短時間窗（100ms）緊接派發 `keydown (Enter / Escape)` 的一次消費防護；提供 `createImeGuard()`、`isImeComposing()`、`guardFormImeEnter()` 與 `bindCompositionAwareInput()`。
  - 補齊單行輸入與確認對話框防護：`ui-feedback.ts`（`#app-dialog-input`、`<form method="dialog">`、`Escape`）、`agent/agent-panel.ts`（`#agent-input`、`.agent-user-edit-textarea`、`#agent-add-knowledge-form`、`#agent-panel` `Escape` 與危險確認框）、`terminal.ts`（`.cloudssh-search-input` `Enter`/`Escape` 與 `attachCustomKeyEventHandler` `Escape`，完整保留 `installIOSIMEFallback()` 與 xterm 輸入管線）、`tab-manager.ts`（`.tab-rename-input` `Enter`/`Escape` 與分頁右鍵選單 `Escape`）、`sftp-panel.ts`（`#sftp-path-input` `Enter`/`Escape` 與面板全域 `Escape`）、`email-login.ts`（`#email-input` 與 `#otp-input` `Enter`）。
  - 套用 `guardFormImeEnter()` 防護原生 `<form>` 在組字按 `Enter` 誤送出：`#server-form` (`server-list.ts`)、`#snippet-form` (`snippet-manager.ts`)、`#connection-form` (`auth-form.ts`)、`#ai-config-form` (`ai-config.ts`)、`auth-challenge-dialog` (`auth-challenge-dialog.ts`)。
  - 即時搜尋過濾於組字期間暫緩重繪並於 `compositionend` 時補觸發：`#server-search` (`server-list.ts`) 與 `#snippet-search-input` (`snippet-manager.ts`)。
  - 補齊全域與 Modal／面板 `Escape` 的 IME 組字防護：`main.ts`（`Escape` 快速返回終端與抽屜狀態同步）、`server-list.ts`（`#server-modal` 與救援碼管理彈窗）、`snippet-manager.ts`、`scratchpad-panel.ts`、`ai-config.ts`（`window` 與 `#ai-model` 下拉框）、`share-manager.ts` 與 `suite-bridge.ts`。
  - 新增 `tests/ime.test.ts` 單元測試與關鍵前端元件靜態回歸驗證。

## 2026-12-23

### Added

- **888 生產力套件跨站聯動 (`frontend/src/suite-bridge.ts`, `tests/suite-bridge.test.ts`)**：
  - 支援接收來自 `888wiki` Runbook 程式碼區塊的 `#888snippet=<base64url>`，自動匯入至命令片段庫（登入走雲端 `RemoteSnippetStore`，匿名走 `LocalSnippetStore`），僅於儲存成功後清除 URL fragment 以保留失敗重試能力。
  - 新增一鍵「**發布維運紀錄至 888wiki**」功能，將目前主機與選取終端內容以動態長度 Markdown 反引號 fence 安全封裝（防止輸出內含三重反引號逃逸），透過 `#888handoff=` 傳送至 `888wiki` 並偵測瀏覽器彈出視窗阻擋狀態。
  - 新增跨站一致的 **⊞ 888 套件切換器（App Switcher）**。

## 2026-12-20

### CI

- 更新 [deploy.yml](.github/workflows/deploy.yml) 部署條件為 `github.repository_owner == 'tbdavid2019'`，讓 `main` / `test` 分支 push 後可自動執行驗證與 Cloudflare Workers 部署（需於 GitHub Secrets 設定 `CLOUDFLARE_API_TOKEN` 與 `CLOUDFLARE_ACCOUNT_ID`）。
- 於 [AGENTS.md](AGENTS.md) 頂部新增待辦提醒：補齊 GitHub Actions 部署所需的 `CLOUDFLARE_API_TOKEN` 與 `CLOUDFLARE_ACCOUNT_ID` Secrets 前維持手動部署。

### Added

- 新增極簡非模態「便利貼（Scratchpad）」功能：
  - 共享校驗模式 (`src/note-schema.ts`)：支援 `global` 與 `server:<id>` 範圍及 8000 Unicode 碼點上限。
  - 後端加密儲存與路由 (`src/worker/user-db.ts`、`src/worker/index.ts`)：於 `UserDBDO` 新增 `user_notes` 資料表並重用 `encryptCredential()` / `decryptCredential()` 加密儲存，提供 `GET`/`PUT /api/notes`（需登入、`PUT` 檢核同源、伺服器刪除時連動清理）。
  - 前端雙後端儲存 (`frontend/src/note-store.ts`) 與非模態浮動面板 (`frontend/src/scratchpad-panel.ts`)：匿名使用 `localStorage`（支援跨分頁 `storage` 同步），登入自動同步雲端；支援全域／目前主機雙分頁、500ms 防抖自動儲存、狀態指示、複製、匯出 `.txt`、確認清空、重用 `isSensitiveKeyOrValue()` 被動敏感內容提醒（絕不注入 AI Agent prompt），行動版自適應為 bottom sheet，並於分享會話 (`sharedSessionMode`) 完整隱藏隔離。
  - 新增 `scratchpad.*` 三語系詞條與單元／E2E 測試 (`tests/note-schema.test.ts`、`tests/worker/user-db-notes.test.ts`、`tests/e2e/scratchpad.spec.ts`)。

### Security

- 更新 Vite 至 `6.4.6`（`frontend/package.json`、`pnpm-workspace.yaml`、`pnpm-lock.yaml`），修補 Dependabot 安全警示 #46（`GHSA-p4f5-76q4-ffq7` / `CVE-2026-140097`）。
- Email OTP 路由 (`src/worker/email-auth-route.ts`) 移除預設硬編碼 HMAC fallback，並限定僅在 `DEBUG_MODE=true` 時允許未設定寄信服務並回傳 `debug_code`，否則 fail closed 回傳 `503`。
- `UserDBDO` (`src/worker/user-db.ts`) 移除 `ai_configs` 查詢的跨使用者 `LIMIT 1` fallback，`/internal/ai-config/decrypt` 缺漏或無效 `user_id` 改回 `400`；`SSHSessionDO.fetchAgentAIConfig()` (`src/worker/ssh-session.ts`) 移除預設 `'1'` fallback。
- `handleShareSSHConnection()` (`src/worker/index.ts`) 補齊與 token 連線一致的 `githubId` / `accountId` 判斷，避免 `GITHUB_ALLOWED_USER_IDS` 誤擋 Email / Passkey 帳戶建立的分享。

### Fixed

- 依 Codex + OMP code review 修正：`ServerList.dispose()` 中止進行中的 `/api/servers` 與 `/api/config` 請求並加入 `disposed` 防護，避免登出切換帳號時舊回應覆寫新使用者列表；`showUserSpace()` 登入切換前重置便利貼（含遞增 `loadSequence` 作廢舊讀取），避免匿名本機草稿誤自動上傳至雲端帳號；還原 `style.css` 中 `.agent-thinking-process` 的 `.tp-chevron` 選擇器；便利貼切換範圍載入期間清空並暫時停用文字區、載入完成後自動恢復焦點、`pagehide` 儲存加上 `keepalive: true`，並將範圍切換按鈕語意改為 `role="group"` + `aria-pressed`。
- 修正主題與元件樣式令牌缺漏及低對比問題：補齊 `--bg-hover`、`--on-error`（同步至 `src/theme-schema.ts` 與 `docs/theme-editor/index.html`），提升 Cyberpunk (`#3c4b36` → `#76946b`) 與 Standard Dark (`#7d8590` → `#8d97a3`) `--text-dim` 對比度，修正 Agent 確認／儲存按鈕、伺服器頭像文字對比，以及 SFTP 截斷警告、Agent 恢復晶片與抽屜關閉／取消按鈕的未定義 CSS 變數與未映射 Tailwind 類別。
- 修正無障礙、焦點與動態偏好：補齊分段切換器／搜尋／標籤重新命名／行內編輯／思考折疊列 `:focus-visible` 樣式、`.tab-close` `:focus-within` 顯示、`.agent-user-action-btn` 觸控尺寸、行動版頁尾字級（`10px` → `11px`）、終端與 SFTP 工具列按鈕 `type="button"` / `aria-label` / `aria-hidden`、AI 設定視窗與救援碼管理視窗對話框語意／`Escape` 關閉／`<label for>`／`Enter` 送出，以及擴充 `prefers-reduced-motion` 與 `data-ui-motion="none"` 支援。
- 修正多項前端狀態與資源洩漏：`ServerList` 失敗不再誤顯示空狀態（新增錯誤提示與重試按鈕並支援 `dispose()` 清理監聽器）、登出時隱藏 `#passkey-btn`、全域 `Escape` 避開所有開啟中的對話框／彈窗、`showOfflineUI()` 校準主題分段控制項、`TabManager` 卸載跳過重置畫面並修正分頁右鍵選單視窗邊界裁切與 `Escape` 關閉。
- 修正 `SFTPPanel` 隱藏時重複開啟 WebSocket、過期 socket callback 汙染狀態、右鍵選單監聽器洩漏與未轉義文字、括號檔名進度文字損毀、新建檔案重複 `refresh()`、刪除錯誤被清空；修正 `RemoteEditor` 儲存期間編輯被靜默標記已儲存與 `SFTPEditorCoordinator` 關閉後彈出過期提示。
- 修正分享恢復模式 `resumeOnlyMode` 未檢查 `canReconnect` / `shareSessionEndedByServer`、`exportToFile()` 忽略 `lastHostInfo`、捲軸隱藏未取消 `rAF` 與 `alt-mode` 殘留 ARIA 屬性、`ui-feedback` CJK IME 選字按 Enter 誤送出、`SnippetManager` 非同步開啟競態、`mobile-terminal` 退出全螢幕例外處理，以及分段控制項初始化旗標與事件清理。
- 移除 `UserDBDO` 對已刪除舊表 `server_memories` / `server_task_checkpoints` 的殘留 `DELETE` 區塊。
- 新增 `server.loadError` 與 `terminal.drawer.switch` 三語系詞條，並替換部分硬編碼文案。

## 2026-12-09

### Security

- 更新 Vite 至 6.4.5，處理 Dependabot 警示（#43）。

## 2026-12-08

### Security

- 更新 DOMPurify 至 3.5.0，處理 Dependabot 警示（#41、#42）。

## 2026-10-28

### Security

- 更新 DOMPurify、Vite、Vitest 與 coverage-v8 至已修補版本，處理前端 HTML 清理與開發/測試工具鏈警示。
- 透過 pnpm workspace overrides 將 nanoid、postcss-selector-parser、sharp、source-map-js 與 undici 固定至已修補版本，涵蓋 Tailwind、Wrangler 與 Miniflare 的傳遞依賴。

## 2026-10-21

### Optimized

- 優化 Durable Object 長連線與閒置資源消耗防護：
  - 前端頁面卸載靜默斷開（`pagehide` / `disconnectAllForUnload`）：在瀏覽器分頁關閉或卸載時主動向 WebSocket 發送標準正常關閉幀（code 1000），通知後端 `SSHSessionDO` 立即終結底層 TCP 連線並釋放 DO 實例，跳過無意義的 60 秒斷線保持等待期（`SESSION_GRACE_PERIOD_MS`），大幅消除關閉分頁後的幽靈運行時間與 GB-s 浪費；透過 `TabManager.disconnectAllForUnload()` 實施 per-tab 例外隔離並跳過無謂的卸載期 DOM 變更，僅監聽 `pagehide` 且在 `pageshow (persisted === true)` 時強制重載，完整保留 Firefox 與 Safari 的 BFCache 快取相容性。
  - 空閒超時時間減半優化：將預設 `IDLE_TIMEOUT` 由 30 分鐘調整為更合適的 15 分鐘（`15m`），並在 `wrangler.toml` 的環境變數中顯式宣告配置。使用者忘記關閉的掛機會話資源消耗直接降低 50%（從約 230 GB-s 降至 115 GB-s），並在超時前 60 秒於終端提供鍵盤敲擊續期預警。

## 2026-10-10

### Fixed

- 修復終端持續輸出時自訂捲軸的同步與可見度：在輸出解析完成後更新歷史狀態，透過動畫幀合併滑塊尺寸計算，並在終端容器尺寸改變時重新定位。
- 有歷史輸出或處於全螢幕翻頁模式時保持捲軸清晰顯示，為捲軸預留右側空間，避免遮住最後一欄文字；隱藏重複的 xterm 6 內建捲軸，關閉頁籤時釋放尺寸觀察器與待處理動畫幀。

## 2026-10-09

### Added

- 於登入與連線入口處新增「Hugging Face Chat 免登入一鍵體驗」卡片（`quick-trial-card` / `quick-hf-chat-btn`）：
  - 登入入口一鍵直連：位於登入介面卡片最上方（全面相容 Email OTP、Passkey、GitHub 登入或匿名連線等模式），任何訪客皆可免登入、免填帳號密碼，一鍵直連 `chat.hf.co:22` 即時體驗 Hugging Face AI 終端。
  - 後端試用授權與白名單安全防護：
    - `/api/ssh` 支援 `trial=chat.hf.co` 試用標記：即使在強制要求登入（`REQUIRE_AUTH` / `REQUIRE_GITHUB_AUTH`）的環境中，仍安全放行對 `chat.hf.co` 的試用連線。
    - `SSHSessionDO` 透過 `x-ssh-trial` 標頭實施嚴格目標主機校驗，若試用連線嘗試存取非 `chat.hf.co` 主機立即回傳 `1008 Forbidden` 並關閉連線，杜絕任何繞過登入存取內部或私有主機的風險。
  - 完整多國語系適配：繁體中文、簡體中文與英文同步提供 `auth.hfChatTitle`、`auth.hfChatFreeBadge`、`auth.hfChatTrialDesc` 與 `auth.hfChatTrialAction`。
  - 測試案例覆蓋：新增前端體驗卡片元件與點擊直連邏輯單元測試，以及後端強制登入模式下試用穿透與非法目標主機阻斷的安全性測試。
- 支援匿名與免密 SSH 連線（如 Hugging Face 終端 `ssh chat.hf.co` 等公共服務）：
  - 前端連接介面（`auth-form.ts`）：
    - 主機位址欄位支援智慧指令解析（`parseSSHDestination`）：自動解析並相容 `ssh [user@]host [-p port]`、`user@host`、`host:port` 及 `[ipv6]:port`，自動填入主機、連接埠與使用者名稱。
    - 使用者名稱與密碼改為選填：移除使用者名稱輸入框的 `required` 限制，並在標籤加上「可選」提示；密碼模式不再強制攔截空密碼，允許匿名或免密帳號直接發起連線。
    - 標籤頁與最近連線記錄展示優化：使用者名稱為空時自動隱藏 `@` 前綴，乾淨展示主機位址。
    - 多國語系同步：補齊繁體中文、簡體中文與英文的 `auth.validationHost` 詞條。
  - 後端與 Durable Objects（`durable-object.ts` / `ssh-session.ts`）：
    - `SSHSessionDO` 放寬憑據門禁：解除對使用者名稱與密碼的強制非空要求，僅保留主機位址與私鑰模式下的私鑰校驗，將未提供的憑據自動歸一化為空字串。
    - `SSHSession` 認證狀態機優化：未輸入密碼時智慧調整認證優先序，若伺服器支援 `keyboard-interactive` 則優先發起，適配 `chat.hf.co` 即時接受互動認證並指派 PTY 開啟 Shell 的協議行為。
  - 自動化測試：補齊前端指令解析、免密選填與後端匿名連線狀態機完整測試案例。
- 更新 `README.md` 與文件視覺資源：
  - 新增「免登入即時體驗 (Instant Demo)」專題章節，介紹 Hugging Face AI 終端一鍵直連、匿名 SSH 連線、智慧指令語法解析與邊緣白名單防護機制。
  - 附上登入頁試用入口（`quick-trial-login-zh.png`、`quick-trial-login-en.png`）與連線終端（`quick-trial-terminal.png`）高解析實機截圖與視覺說明。
  - 修復試用卡片標題與免登入標籤在各語系下的折行問題，加入 `whitespace-nowrap` 確保各語系排版美觀工整。

- 實現獨立自定義終端滾動條組件（`TerminalScrollbar` / `frontend/src/terminal-scrollbar.ts`）：
  - 專用 DOM 滾動條架構：徹底告別 xterm.js 依賴瀏覽器原生 DOM 視口滾動條在 macOS 自動隱藏消失或全螢幕 TUI 應用中無 scrollHeight 的困境。在終端區域右側常駐掛載自定義主題滾動條容器（`terminal-scrollbar`）。
  - 普通歷史緩衝區（Normal Buffer）完整交互：
    - 精確比例滑塊：動態計算 `rows / totalLines` 映射滑塊高度，以及 `viewportY / baseY` 映射滑塊位置，即時反映當前視口在 10,000 行歷史中的所在位置。
    - 指針拖曳平滑導航：支援滑鼠與觸控拖動滑塊（`pointerdown`/`pointermove`/`pointerup`/`lostpointercapture`），平滑定位至歷史任意行。
    - 快速跳頁：點擊滑塊上方或下方軌道區域直接向上或向下翻頁（`scrollPages(±1)`）。
    - 頂部/底部微調按鈕：滾動條頂部設有 `▲`（`terminal-scrollbar-btn-up`）與底部 `▼`（`terminal-scrollbar-btn-down`）按鈕，點擊平滑半屏步進滾動。
  - 全螢幕 TUI / 對話式應用（Alternate Buffer / `chat.hf.co`）專屬輔助：
    - 在備用緩衝區或直連 `chat.hf.co` 時自動切換為 `alt-mode` 醒目樣式，居中顯示雙向翻頁指示膠囊。
    - 點擊頂部 `▲` 按鈕或拖動向上發送 `PageUp`（`\x1b[5~`）；點擊底部 `▼` 按鈕或拖動向下發送 `PageDown`（`\x1b[6~`）。
  - 主題深度融合與手勢防護：完全契合 CloudSSH 四套主題系統，使用 `--accent`、`--scrollbar-track`、`--scrollbar-thumb` 與 `--scrollbar-thumb-hover` CSS 變數；添加 `touch-action: none` 防止行動端與觸控板原生手勢干擾。
  - 多國語系與完整生命週期：提供 zh-CN、zh-TW、en-US 的 `terminal.scrollUp`、`terminal.scrollDown`、`terminal.scrollToTop`、`terminal.scrollToBottom` 等按鈕與提示詞條；監聽 `onBufferChange` 即時感知緩衝模式切換，並在 `disconnect()` 與 `dispose()` 中完整解綁釋放。

### Fixed

- 修復 Mac 觸控板雙指與滑鼠滾輪滾動終端歷史輸出問題（像 Ghostty/原生終端一樣平滑操作）：
  - 核心問題診斷：xterm.js 6.0 內部滾動處理在 macOS 觸控板發出高頻像素級微步事件（`deltaMode: 0`, `deltaY` ~ 1px–5px）時，因直接截斷整數（`Math.trunc`）導致幾乎所有微步全被捨棄為 0，且內建動畫與 macOS 觸控板慣性產生衝突，導致長輸出時雙指向上滑動無法看到上方內容。
  - 支援全螢幕 TUI 交互應用（如 `chat.hf.co` 等在備用緩衝區全螢幕運行、輸入行常駐聚焦的應用）：
    - 關鍵修復：`chat.hf.co` 等對話應用在提示行（`Ask anything...`）聚焦時，上下方向鍵（`ArrowUp` / `ArrowDown`）被 CLI 用作上一條指令歷史，絕不會翻動對話正文；正文滾動必須發送 `PageUp`（`\x1b[5~`）與 `PageDown`（`\x1b[6~`）。
    - 滾輪邏輯升級：在滾輪事件處理器中優先判定 `isChatHfCo`，當使用者在 `chat.hf.co` 中雙指向上滑動時，累積適當微步（~32px）即發送 `PageUp`（`\x1b[5~`），向下滑動發送 `PageDown`（`\x1b[6~`），完美實現與 Ghostty 完全一致的平滑滾動翻頁！
    - 主機位址歸一化：支援大小寫與空格歸一化（`.trim().toLowerCase()`），確保各類連接方式均能命中 `chat.hf.co` 特殊適配。
  - 觸控板與滾輪累加平滑滾動（`setupWheelScrolling`）：
    - 透過 `terminal.attachCustomWheelEventHandler` 建立微步累加器（`wheelRemainder`），精準記錄每一次觸控板微步移動，跨事件平滑累計並按字元行高滾動（`scrollLines`），不遺失任何像素。
    - 停頓超時（>150ms）或手勢換向時自動重置累加器；抵達歷史頂端或底部時鉗位累加值，徹底杜絕換向時的滾動死區。
    - 支援 `Shift` 鍵 3x 加速與 `Alt` 鍵 5x 加速滾動。
    - 智慧過濾 macOS 雙指捏合縮放手勢（`ctrlKey=true`），避免 pinch-to-zoom 誤觸終端行滾動。
    - 在備用螢幕緩衝區（alternate buffer，如 `less`、`vim`、`man` 等應用且未開啟遠端滑鼠協議時）自動轉譯為上下方向鍵序列（`\x1b[A` / `\x1b[B` 或 application cursor mode `\x1bOA` / `\x1bOB`），實現像 Ghostty 一樣自然的翻頁體驗。
    - 若遠端應用開啟了滑鼠協議追蹤（如 `tmux` 開啟滑鼠、`htop` 等），放行原生滑鼠協議上報。
    - 在無歷史滾動內容（如全新 Shell 或全螢幕 TUI 應用）時自動隱藏原生虛擬滾動條，保持介面簡潔。
  - 終端配置最佳化：將 `smoothScrollDuration` 設為 `0`，停用內部多影格補間動畫以消除與 macOS 系統級滑動慣性的衝突，並將滾輪敏感度設為流暢的基準值。
  - 自動化測試覆蓋：新增 `tests/e2e/terminal-wheel.spec.ts`，涵蓋 Mac 觸控板雙指向上/向下平滑滾動、雙指捏合防誤觸、備用螢幕翻頁轉譯以及 `baseY=0` TUI 應用滾輪轉譯等端到端測試。
- 修復免登入試用一鍵連線時 DOM 元素空指針錯誤：
  - 在強制登入環境（`REQUIRE_AUTH="true"`）下，登入卡片預設為 Email 登入元件，DOM 中不存在 `#password` 或 `#private-key` 元素。
  - 修復 `auth-form.ts` 中 `handleConnectHfChat` 與 `handleConnect` 連線建立後清空密碼與私鑰的邏輯，補上空值防護檢查（null-check），徹底解決 `Cannot set properties of null (setting 'value')` 異常觸發 catch 關閉標籤頁與彈出連線資訊不完整錯誤的問題。
- 最佳化登入與連線頁面 UI 字體與版面易讀性：
  - 提升登入卡片主體最小字體至 12pt (16px / `text-base`)，卡片最大寬度由 `max-w-md` 適度拓寬至 `max-w-lg`。
  - 將主機、連接埠、使用者名稱、密碼、OTP、救援碼等所有輸入框提升為 16px (12pt)，徹底避免小字體造成的閱讀與輸入疲勞；輸入框標籤提升為 14px (`text-sm font-bold`)。
  - 一鍵直連 Hugging Face 體驗卡片（`quick-trial-card`）文字、圖示與按鈕尺寸放大，文案自然換行不截斷，大幅提升點擊體驗與可讀性。

## 2026-09-23

### Added

- 新增 Touch ID / Passkey (FIDO2 / WebAuthn) 硬體無密碼身分驗證支援：
  - 核心加密層：零外部依賴、純 Web Crypto 原生 ECDSA P-256 (ES256) 驗證、DER 轉 IEEE P1363 簽名標準轉換、CBOR/COSE 公鑰解析、RP ID 雜湊校驗、使用者在場 (UP) 驗證與防重放挑戰機制。
  - Durable Objects 持久化：`AccountDO` 新增 `passkeys` SQLite 表與管理路由；`AccountDirectoryDO` 新增全域 `credential_id` 映射索引與 120 秒挑戰碼快顯。
  - Worker API 路由：提供 `/api/auth/passkey/register-challenge`、`/api/auth/passkey/register`、`/api/auth/passkey/login-challenge`、`/api/auth/passkey/login`、`/api/user/passkeys`。
  - 前端使用者介面：登入頁新增「Touch ID / Passkey 快速登入」一鍵驗證；使用者空間頂部導覽列新增「Touch ID」指紋按鈕，提供管理彈窗（裝置命名、註冊、列表與刪除，全流程採用無障礙非同步彈窗）。
- 修復 `https://ssh.david888.com` 的 Open Graph、Twitter Card、SEO 與靜態資源問題：
  - 後端靜態資源服務器：支援 `/favicon.svg`、`/apple-touch-icon.png`、`/og-image.png`（1200x630 專屬社群分享卡）、`/site.webmanifest`（PWA 規範）、`/robots.txt`。
  - 補齊完整 `<head>` 標籤：`og:title`、`og:description`、`og:image`、`og:url`、`og:site_name`、`og:locale`、`twitter:card`、`canonical`、`theme-color`、以及 Schema.org JSON-LD 結構化資料。
  - 將登入區塊品牌標題改為語意化 `<h1>` 標籤，解決缺少主標題警告。
- 新增使用者自主緊急救援碼管理功能：
  - 後端提供 `GET /api/user/recovery-codes/status`（查詢剩餘有效組數）與 `POST /api/user/recovery-codes/regenerate`（作廢舊碼並重新生成 10 組全新救援碼）。
  - 前端使用者空間頂部導覽列新增「緊急救援碼」按鈕（盾牌圖示），登入使用者可隨時查看有效救援碼剩餘數量，並支援一鍵重新生成、複製全部與下載 `.txt` 備份檔。
- 更新 `README.md`：
  - 繪製完整的多層身分驗證架構圖（Mermaid 視覺化繪製瀏覽器、Cloudflare Workers、Durable Objects 與外部服務互動）。
  - 更新 Touch ID / Passkey 與 Resend 發信等最新功能介紹與環境變數說明。
- 設定 Resend API 密鑰與寄件網域 `no-reply@vip.david888.com`，全面啟用真實 Email OTP 發信。

### Fixed

- 修復 Gemini OpenAI 相容 API 的多輪工具呼叫失敗：保留串流回應中的 `extra_content.google.thought_signature`，並隨後續對話原樣傳回；Agent 的 LLM 錯誤前綴也會依繁體中文、簡體中文或英文介面語系顯示。
- 修復 Email OTP / Passkey 帳號使用 AI Agent 時報「尚未配置 AI 接口」的問題：
  - 根本原因修復：Email / Passkey 帳號在 SQLite 中 `github_id` 為 `0`，而 AI 設定存在 `acc_xxx` 專屬分區中。過去 `SSHSession` 的 `fetchAgentAIConfig`、`memoryProvider` 與 `detectRemoteOS` 僅取 `githubId` 作為分區鍵，導致查詢了空的 `0` 分區而回傳 404。
  - 多通道憑據與分區貫穿：`SSHConnectionConfig` 與 `SSHSessionOptions` 新增 `instanceId` 與 `accountId`，在保存伺服器 Token 連接與直連 SSH 升級通道中完整傳遞已驗證分區 ID，統一透過 `getUserDBTarget()` 定位分區。
  - 單一使用者備援解密機制：`UserDBDO` 的 `handleGetAIConfig` 與 `handleGetAIConfigDecrypted` 新增單使用者保底查詢（`LIMIT 1`），確保在分區隔離環境下均能順利取得並解密 API Key。
  - 安全強化（Codex Code Review）：在 Worker 升級處理常式（Direct / Token / Resume）中強制剝離客戶端傳入的 `x-authenticated-*` 偽造標頭，僅允許由 Worker 經過 Session 驗證後注入受信任身分，杜絕身分偽造與憑據外洩風險。
- 修正 Email OTP 寄出後在測試模式自動填入驗證碼的問題，改由使用者自行輸入收到的驗證碼。
- 強化 Resend API 錯誤捕捉與日誌記錄，提升發信失敗時的可排查性。
- 修復同源檢查與 Cloudflare Edge 協議適配（`origin-check.ts`）：
  - 支援現代瀏覽器 `Sec-Fetch-Site` 優先校驗（`same-origin` 與直接存取放行，嚴格阻擋 `cross-site`）。
  - 適配 Cloudflare SSL 終止後的 `http` 內部協議與客戶端 `https` Origin 比較，避免因協議或端口格式差異誤報 HTTP 403 Forbidden。
  - 優化 Passkey 登入取消或未註冊提示文案，引導使用者先以 Email 登入後再進行裝置綁定。

## 2026-09-22

### Added

- 新增 `ALLOWED_EMAILS = "oobwei@gmail.com,ooboob@gmail.com"` 白名單設定，允許多位工作區成員使用 Email OTP 登入。
- 更新登入頁面、工作區與終端頁腳的開源倉庫與文件連結為 `https://github.com/tbdavid2019/888CloudSSH`。
- 新增繁體中文優先語言偵測與切換修復（瀏覽器偏好包含 `zh` / `zh-TW` 時自動判定為繁體中文，避免按鈕與文案預設顯示簡體中文）。
- 前端實作完整工作區 Email OTP 登入介面（`EmailLoginForm`），支援驗證碼發送、60 秒倒數計時、自動焦點切換與救援碼應急登入。
- 新增首次登入 10 組一次性應急救援碼彈窗（支援一鍵複製全部與匯出 `.txt` 文字檔備份）。
- 支援環境變數 `REQUIRE_AUTH = "true"`、`BOOTSTRAP_OWNER_EMAIL = "tbdavid2019@gmail.com"`，首頁預設直接呈現工作區登入頁面。
- 新增無密碼 Email OTP 登入基礎架構、Resend 發信與救援碼應急登入後端路由。
- 新增 `AccountDirectoryDO`、`AccountDO`、`WorkspaceDO` 三層 Durable Object 骨架與 SQLite v3 遷移。
- `AccountDirectoryDO` 內建滑動窗口 IP 頻率限制，搭配可選 Turnstile 機制，提升防濫用與高可用性。
- `AccountDO` 採用內部專屬密鑰持久化救援碼雜湊，徹底解耦與 `RESEND_API_KEY` 的不當綁定。
- 新增繁體中文 `zh-TW` 語系與台灣 IT 用語校正。
- 新增英文預設語系；語系偏好保存於 `cloudssh_locale`。
- 新增 Standard Dark 預設佈景。
- 建立獨立專案 `tbdavid2019/888CloudSSH`。
- 新增 AGPL-3.0-or-later 授權文件，僅涵蓋可識別的 888CloudSSH 新增程式碼；原始程式碼繼續依 Apache 2.0 分發。

### Fixed

- 修正安全性與隱私問題：徹底移除 `/api/config` 與登入框預填 `bootstrapEmail` 的邏輯，登入輸入框保持全空，避免對外洩漏管理員 Email。
- 修正語言切換按鈕在英文模式下錯誤指向簡體中文的問題，預設切換為繁體中文。
- 修正 `email-auth-route` 未回傳 `challenge_id` 導致驗證失敗的問題。
- 修正 `AccountDO` 與 `UserDBDO` 間的 `/internal/oauth-user` 路由與帳號 ID 解析，修復 `/api/auth/me` 1101 例外。
- 修正 `UserDBDO` 在 `handleConnectServer` 中未定義 `github_id` 變數的編譯錯誤。
- 修正登入頁頁腳文字對比度以完全符合 WCAG 2 AA 標準（通過 Playwright axe 無障礙檢查）。
- 修正 OTP 驗證流程避免因未傳遞可選 Turnstile Token 造成誤攔截。

### Changed

- README 改為 888CloudSSH 獨立專案說明，並保留原作者與歷史貢獻者致謝。
- 主題編輯器同步支援繁體中文與 Standard Dark 預設佈景。
- server memory 的繁體中文相對日期使用台灣格式。
- AGENTS.md 改用 `main` 主線與短期功能分支，並要求每次 commit 同步更新本檔案。

### Verification

- `pnpm run typecheck`（零錯誤）
- `pnpm test`（78 個測試檔、871 項測試全數通過）
- `pnpm run build:frontend`（單 bundle 內聯至 `src/worker/html.ts`）
- `pnpm run test:e2e`（89 項 Chromium/WebKit E2E 測試全數通過）
- 部署驗證：成功部署至 `https://cloudssh.oobwei.workers.dev`（Version ID: `620945f1-29b9-4bd5-966e-47556ad76d12`）
