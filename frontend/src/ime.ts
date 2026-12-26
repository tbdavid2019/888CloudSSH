/**
 * 共用 IME（輸入法組字）防護工具模組。
 *
 * 同時防護四種瀏覽器組字狀態：
 * 1. `event.isComposing === true`
 * 2. `event.keyCode === 229` / `event.which === 229`（macOS / iOS / Android WebKit 常見）
 * 3. `compositionstart` / `compositionend` 狀態追蹤
 * 4. Safari `compositionend` 後緊接派發 `keydown (Enter / Escape)` 的短時間窗（預設 100ms），
 *    並在消費該次按鍵後清零時間戳，避免影響後續正常按鍵；同一事件在捕獲/冒泡階段多次檢查會維持一致判定。
 */

export const SAFARI_COMPOSITION_END_GRACE_MS = 100;

const NON_TEXT_INPUT_TYPES = new Set([
  'button',
  'submit',
  'reset',
  'checkbox',
  'radio',
  'file',
  'image',
  'hidden',
  'range',
  'color',
]);

const NON_CLEARING_KEYS = new Set([
  'Enter',
  'Escape',
  'Process',
  'Unidentified',
  'Shift',
  'Control',
  'Alt',
  'Meta',
  'CapsLock',
  'NumLock',
  'ScrollLock',
]);

export interface ImeKeyEventLike {
  key?: string;
  isComposing?: boolean;
  keyCode?: number;
  which?: number;
  target?: EventTarget | null;
  preventDefault?: () => void;
}

export interface ImeGuardOptions {
  /** Safari compositionend 後緊接鍵盤事件的防護視窗（毫秒），預設 100ms。 */
  windowMs?: number;
  /** 自訂時鐘函數（便於測試控制時間）。 */
  now?: () => number;
}

export interface ImeAttachOptions {
  signal?: AbortSignal;
}

export interface ImeGuard {
  readonly composing: boolean;
  isComposing(): boolean;
  handleCompositionStart(): void;
  handleCompositionEnd(): void;
  handleKeyDown(event: ImeKeyEventLike): void;
  reset(): void;
  isComposingEvent(event: ImeKeyEventLike): boolean;
  attach(target: EventTarget, options?: ImeAttachOptions): () => void;
}

export function createImeGuard(options: ImeGuardOptions = {}): ImeGuard {
  const windowMs = options.windowMs ?? SAFARI_COMPOSITION_END_GRACE_MS;
  const now = options.now ?? (() => Date.now());

  let composing = false;
  let lastCompositionEndAt = 0;
  let consumedEvent: ImeKeyEventLike | null = null;

  const isNativeComposing = (event: ImeKeyEventLike): boolean =>
    event.isComposing === true || event.keyCode === 229 || event.which === 229;

  const handleCompositionStart = (): void => {
    composing = true;
    lastCompositionEndAt = 0;
    consumedEvent = null;
  };

  const handleCompositionEnd = (): void => {
    composing = false;
    lastCompositionEndAt = now();
    consumedEvent = null;
  };

  const handleKeyDown = (event: ImeKeyEventLike): void => {
    if (composing || isNativeComposing(event)) return;
    if (lastCompositionEndAt <= 0) return;
    const key = event.key ?? '';
    if (key && !NON_CLEARING_KEYS.has(key)) {
      lastCompositionEndAt = 0;
      consumedEvent = null;
    }
  };

  const reset = (): void => {
    composing = false;
    lastCompositionEndAt = 0;
    consumedEvent = null;
  };

  const isComposingEvent = (event: ImeKeyEventLike): boolean => {
    if (isNativeComposing(event) || composing) {
      return true;
    }

    if (consumedEvent === event) {
      return true;
    }

    if (lastCompositionEndAt > 0) {
      const elapsed = now() - lastCompositionEndAt;
      if (elapsed >= 0 && elapsed <= windowMs) {
        if (event.key === 'Enter' || event.key === 'Escape') {
          consumedEvent = event;
          lastCompositionEndAt = 0;
          return true;
        }
        handleKeyDown(event);
        return false;
      }
      lastCompositionEndAt = 0;
      consumedEvent = null;
    }

    return false;
  };

  const attach = (target: EventTarget, attachOptions: ImeAttachOptions = {}): (() => void) => {
    const onCompositionStart = (): void => {
      handleCompositionStart();
    };
    const onCompositionEnd = (): void => {
      handleCompositionEnd();
    };
    const onKeyDown = (event: Event): void => {
      handleKeyDown(event as KeyboardEvent);
    };
    const onFocusOut = (): void => {
      composing = false;
    };

    const listenerOptions: AddEventListenerOptions = {
      capture: true,
      signal: attachOptions.signal,
    };

    target.addEventListener('compositionstart', onCompositionStart, listenerOptions);
    target.addEventListener('compositionend', onCompositionEnd, listenerOptions);
    target.addEventListener('keydown', onKeyDown, listenerOptions);
    target.addEventListener('focusout', onFocusOut, listenerOptions);

    return () => {
      target.removeEventListener('compositionstart', onCompositionStart, true);
      target.removeEventListener('compositionend', onCompositionEnd, true);
      target.removeEventListener('keydown', onKeyDown, true);
      target.removeEventListener('focusout', onFocusOut, true);
    };
  };

  return {
    get composing() {
      return composing;
    },
    isComposing: () => composing,
    handleCompositionStart,
    handleCompositionEnd,
    handleKeyDown,
    reset,
    isComposingEvent,
    attach,
  };
}

let documentImeGuard: ImeGuard | null = null;

function getDocumentImeGuard(): ImeGuard | null {
  if (typeof document === 'undefined') return null;
  if (!documentImeGuard) {
    documentImeGuard = createImeGuard();
    documentImeGuard.attach(document);
  }
  return documentImeGuard;
}

if (typeof document !== 'undefined') {
  getDocumentImeGuard();
}

/**
 * 判斷目前鍵盤事件是否屬於 IME 組字（含 `isComposing`、`keyCode === 229`、
 * `compositionstart/end` 狀態，以及 Safari `compositionend` 後的短視窗防護）。
 */
export function isImeComposing(event: ImeKeyEventLike, tracker?: ImeGuard | null): boolean {
  if (tracker) {
    return tracker.isComposingEvent(event);
  }
  if (event.isComposing === true || event.keyCode === 229 || event.which === 229) {
    return true;
  }
  const docGuard = getDocumentImeGuard();
  return docGuard ? docGuard.isComposingEvent(event) : false;
}

function isSingleLineTextInput(target: EventTarget | null): boolean {
  if (!target || typeof target !== 'object') return false;
  const el = target as { tagName?: unknown; type?: unknown };
  if (typeof el.tagName !== 'string' || el.tagName.toUpperCase() !== 'INPUT') {
    return false;
  }
  const inputType = typeof el.type === 'string' ? el.type.toLowerCase() : 'text';
  return !NON_TEXT_INPUT_TYPES.has(inputType);
}

export interface GuardFormOptions extends ImeGuardOptions, ImeAttachOptions {
  /** 可傳入既有共用的 guard（避免在子節點重複綁定 composition 監聽）。 */
  guard?: ImeGuard;
}

/**
 * 防護表單內單行 `<input>` 在 IME 組字期間（含 Safari `compositionend` 緊接 Enter）
 * 按下 Enter 誤觸發原生 `<form>` `submit` 事件；不影響非組字狀態下的正常 Enter 送出。
 */
export function guardFormImeEnter(formEl: EventTarget, options: GuardFormOptions = {}): () => void {
  const guard = options.guard ?? createImeGuard(options);
  const detachGuard = options.guard ? null : guard.attach(formEl, { signal: options.signal });

  const onKeyDown = (event: Event): void => {
    const keyEvent = event as KeyboardEvent;
    if (keyEvent.key !== 'Enter') return;
    const activeTarget =
      keyEvent.target ?? (typeof document !== 'undefined' ? document.activeElement : null);
    if (!isSingleLineTextInput(activeTarget)) return;
    if (guard.isComposingEvent(keyEvent)) {
      keyEvent.preventDefault();
    }
  };

  formEl.addEventListener('keydown', onKeyDown, {
    capture: true,
    signal: options.signal,
  });

  return () => {
    formEl.removeEventListener('keydown', onKeyDown, true);
    detachGuard?.();
  };
}

export interface CompositionInputOptions extends ImeAttachOptions {
  /** 傳入自訂排程函數（可選），不影響預設行為。 */
  scheduleReset?: (fn: () => void) => void;
}

/**
 * 綁定組字感知的輸入監聽：組字期間暫緩執行 `onUpdate`，待 `compositionend` 時補觸發；
 * 並抑制緊隨 `compositionend` 而來的同值重複 `input` 事件。
 */
export function bindCompositionAwareInput(
  inputEl: Pick<HTMLInputElement | HTMLTextAreaElement, 'value' | 'addEventListener' | 'removeEventListener'>,
  onUpdate: (value: string, event: Event) => void,
  options: CompositionInputOptions = {}
): () => void {
  let composing = false;
  let pendingUpdate = false;
  let compositionStartValue = inputEl.value;
  let lastDispatchedValue = inputEl.value;
  let justEndedComposition = false;

  const scheduleReset =
    options.scheduleReset ??
    ((fn: () => void) => {
      if (typeof setTimeout === 'function') {
        setTimeout(fn, 0);
      } else {
        queueMicrotask(fn);
      }
    });

  const onCompositionStart = (): void => {
    composing = true;
    pendingUpdate = false;
    justEndedComposition = false;
    compositionStartValue = inputEl.value;
  };

  const onInput = (event: Event): void => {
    const inputEvent = event as InputEvent;
    if (composing || inputEvent.isComposing === true) {
      pendingUpdate = true;
      return;
    }
    if (justEndedComposition && inputEl.value === lastDispatchedValue) {
      justEndedComposition = false;
      return;
    }
    justEndedComposition = false;
    lastDispatchedValue = inputEl.value;
    onUpdate(inputEl.value, event);
  };

  const onCompositionEnd = (event: Event): void => {
    composing = false;
    const currentValue = inputEl.value;
    if (
      pendingUpdate ||
      currentValue !== lastDispatchedValue ||
      currentValue !== compositionStartValue
    ) {
      pendingUpdate = false;
      lastDispatchedValue = currentValue;
      justEndedComposition = true;
      onUpdate(currentValue, event);
      scheduleReset(() => {
        justEndedComposition = false;
      });
    }
  };

  const listenerOptions: AddEventListenerOptions = {
    signal: options.signal,
  };

  inputEl.addEventListener('compositionstart', onCompositionStart, listenerOptions);
  inputEl.addEventListener('input', onInput, listenerOptions);
  inputEl.addEventListener('compositionend', onCompositionEnd, listenerOptions);

  return () => {
    inputEl.removeEventListener('compositionstart', onCompositionStart);
    inputEl.removeEventListener('input', onInput);
    inputEl.removeEventListener('compositionend', onCompositionEnd);
  };
}
