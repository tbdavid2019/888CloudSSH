import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import {
  bindCompositionAwareInput,
  createImeGuard,
  guardFormImeEnter,
  isImeComposing,
  SAFARI_COMPOSITION_END_GRACE_MS,
} from '../frontend/src/ime';

function createMockEventTarget() {
  const listeners = new Map<string, Set<(event: unknown) => void>>();
  const wrappedByOriginal = new Map<EventListenerOrEventListenerObject, (event: unknown) => void>();

  const addEventListener = (
    type: string,
    listener: EventListenerOrEventListenerObject | null,
    options?: boolean | AddEventListenerOptions
  ) => {
    if (!listener) return;
    let fn = wrappedByOriginal.get(listener);
    if (!fn) {
      fn =
        typeof listener === 'function'
          ? (ev: unknown) => listener(ev as Event)
          : (ev: unknown) => listener.handleEvent(ev as Event);
      wrappedByOriginal.set(listener, fn);
    }
    const signal = typeof options === 'object' ? options?.signal : undefined;
    if (signal?.aborted) return;
    let set = listeners.get(type);
    if (!set) {
      set = new Set();
      listeners.set(type, set);
    }
    set.add(fn);
    if (signal) {
      signal.addEventListener('abort', () => set?.delete(fn), { once: true });
    }
  };

  const removeEventListener = (
    type: string,
    listener: EventListenerOrEventListenerObject | null
  ) => {
    if (!listener) return;
    const fn = wrappedByOriginal.get(listener);
    if (fn) {
      listeners.get(type)?.delete(fn);
    }
  };

  const dispatch = (type: string, eventObj: Record<string, unknown> = {}) => {
    for (const fn of [...(listeners.get(type) ?? [])]) {
      fn(eventObj);
    }
    return eventObj;
  };

  return {
    addEventListener: addEventListener as EventTarget['addEventListener'],
    removeEventListener: removeEventListener as EventTarget['removeEventListener'],
    dispatchEvent: (() => true) as EventTarget['dispatchEvent'],
    dispatch,
    listenerCount: (type: string) => listeners.get(type)?.size ?? 0,
  };
}

describe('IME 防護工具模組 (frontend/src/ime.ts)', () => {
  it('偵測原生 event.isComposing、keyCode === 229 與 which === 229', () => {
    expect(isImeComposing({ key: 'Enter', isComposing: true, keyCode: 13 })).toBe(true);
    expect(isImeComposing({ key: 'Enter', isComposing: false, keyCode: 229 })).toBe(true);
    expect(isImeComposing({ key: 'Escape', isComposing: false, which: 229 })).toBe(true);
    expect(isImeComposing({ key: 'Enter', isComposing: false, keyCode: 13 })).toBe(false);
    expect(isImeComposing({ key: 'Escape', isComposing: false, keyCode: 27 })).toBe(false);
  });

  it('追蹤 compositionstart / compositionend 狀態', () => {
    let clock = 1000;
    const guard = createImeGuard({ now: () => clock });

    expect(guard.isComposing()).toBe(false);
    guard.handleCompositionStart();
    expect(guard.isComposing()).toBe(true);
    expect(isImeComposing({ key: 'Enter', isComposing: false, keyCode: 13 }, guard)).toBe(true);
    expect(isImeComposing({ key: 'Escape', isComposing: false, keyCode: 27 }, guard)).toBe(true);

    guard.handleCompositionEnd();
    expect(guard.isComposing()).toBe(false);
  });

  it('攔截 Safari compositionend 後短時間窗內緊接派發的 Enter 與 Escape，消費後即放行後續按鍵', () => {
    let clock = 5000;
    const guard = createImeGuard({ now: () => clock });

    guard.handleCompositionStart();
    clock += 50;
    guard.handleCompositionEnd();

    // 20ms 後 Safari 補發 keydown Enter (isComposing: false, keyCode: 13)
    clock += 20;
    const safariEnter = { key: 'Enter', isComposing: false, keyCode: 13 };
    expect(isImeComposing(safariEnter, guard)).toBe(true);
    // 同一個事件在捕獲/冒泡階段多次檢查應維持 true
    expect(isImeComposing(safariEnter, guard)).toBe(true);

    // 緊接著使用者手動再按一次真正的 Enter（不同事件物件）必須立即放行
    clock += 5;
    const realEnter = { key: 'Enter', isComposing: false, keyCode: 13 };
    expect(isImeComposing(realEnter, guard)).toBe(false);

    // 同理測試 Safari compositionend 後緊接 Escape
    guard.handleCompositionStart();
    clock += 30;
    guard.handleCompositionEnd();
    clock += 10;
    const safariEscape = { key: 'Escape', isComposing: false, keyCode: 27 };
    expect(isImeComposing(safariEscape, guard)).toBe(true);
    expect(isImeComposing(safariEscape, guard)).toBe(true);

    // 之後真正按 Escape 應放行
    const realEscape = { key: 'Escape', isComposing: false, keyCode: 27 };
    expect(isImeComposing(realEscape, guard)).toBe(false);
  });

  it('超過時間窗或輸入其他一般字元後清除 compositionend 保護視窗', () => {
    let clock = 10_000;
    const guard = createImeGuard({ now: () => clock });

    // 情境 1：超過 SAFARI_COMPOSITION_END_GRACE_MS 後放行
    guard.handleCompositionStart();
    guard.handleCompositionEnd();
    clock += SAFARI_COMPOSITION_END_GRACE_MS + 1;
    expect(isImeComposing({ key: 'Enter', isComposing: false, keyCode: 13 }, guard)).toBe(false);

    // 情境 2：compositionend 後輸入普通字元 'a'，隨即按 Enter 不應被擋
    guard.handleCompositionStart();
    guard.handleCompositionEnd();
    clock += 10;
    expect(isImeComposing({ key: 'a', isComposing: false, keyCode: 65 }, guard)).toBe(false);
    clock += 10;
    expect(isImeComposing({ key: 'Enter', isComposing: false, keyCode: 13 }, guard)).toBe(false);
  });

  it('guardFormImeEnter 防護單行 input 在 IME 組字及剛 compositionend 時誤送出表單', () => {
    let clock = 20_000;
    const form = createMockEventTarget();
    const detach = guardFormImeEnter(form, { now: () => clock });

    const textInput = Object.assign(new EventTarget(), { tagName: 'INPUT', type: 'text' });
    const searchInput = Object.assign(new EventTarget(), { tagName: 'INPUT', type: 'search' });
    const buttonInput = Object.assign(new EventTarget(), { tagName: 'INPUT', type: 'button' });
    const submitInput = Object.assign(new EventTarget(), { tagName: 'INPUT', type: 'submit' });
    const checkboxInput = Object.assign(new EventTarget(), { tagName: 'INPUT', type: 'checkbox' });
    const radioInput = Object.assign(new EventTarget(), { tagName: 'INPUT', type: 'radio' });
    const textarea = Object.assign(new EventTarget(), { tagName: 'TEXTAREA' });

    const dispatchMockKeydown = (
      key: string,
      opts: { isComposing?: boolean; keyCode?: number; target: EventTarget }
    ) => {
      let defaultPrevented = false;
      form.dispatch('keydown', {
        key,
        isComposing: opts.isComposing ?? false,
        keyCode: opts.keyCode ?? 13,
        target: opts.target,
        preventDefault: () => {
          defaultPrevented = true;
        },
      });
      return { defaultPrevented };
    };

    // 1. 正常非組字 Enter：不阻擋原生送出
    expect(dispatchMockKeydown('Enter', { target: textInput }).defaultPrevented).toBe(false);
    expect(dispatchMockKeydown('Enter', { target: searchInput }).defaultPrevented).toBe(false);

    // 2. isComposing === true 與 keyCode === 229：阻擋誤送出
    expect(
      dispatchMockKeydown('Enter', { target: textInput, isComposing: true }).defaultPrevented
    ).toBe(true);
    expect(
      dispatchMockKeydown('Enter', { target: searchInput, keyCode: 229 }).defaultPrevented
    ).toBe(true);

    // 3. compositionstart 期間與 Safari compositionend 緊接 Enter：阻擋誤送出，之後放行
    form.dispatch('compositionstart');
    expect(dispatchMockKeydown('Enter', { target: textInput }).defaultPrevented).toBe(true);
    form.dispatch('compositionend');
    clock += 15;
    expect(dispatchMockKeydown('Enter', { target: textInput }).defaultPrevented).toBe(true);
    clock += 5;
    expect(dispatchMockKeydown('Enter', { target: textInput }).defaultPrevented).toBe(false);

    // 4. 非文字型 input（button/submit/checkbox/radio）與 textarea 不受影響
    for (const nonText of [buttonInput, submitInput, checkboxInput, radioInput, textarea]) {
      expect(
        dispatchMockKeydown('Enter', { target: nonText, isComposing: true }).defaultPrevented
      ).toBe(false);
    }

    detach();
    // 解除綁定後不再攔截
    expect(
      dispatchMockKeydown('Enter', { target: textInput, isComposing: true }).defaultPrevented
    ).toBe(false);
  });

  it('bindCompositionAwareInput 在組字中暫緩更新並於 compositionend 時補觸發，不重複觸發', () => {
    const target = new EventTarget();
    let currentValue = '';
    const input = {
      get value() {
        return currentValue;
      },
      set value(v: string) {
        currentValue = v;
      },
      addEventListener: target.addEventListener.bind(target),
      removeEventListener: target.removeEventListener.bind(target),
    };

    const updates: string[] = [];
    const scheduled: Array<() => void> = [];
    const unbind = bindCompositionAwareInput(
      input,
      (val) => {
        updates.push(val);
      },
      { scheduleReset: (fn) => scheduled.push(fn) }
    );

    // 一般輸入立即觸發
    currentValue = 'a';
    target.dispatchEvent(new Event('input'));
    expect(updates).toEqual(['a']);

    // 進入組字：拼音過程的 input 暫緩觸發
    target.dispatchEvent(new Event('compositionstart'));
    currentValue = 'az';
    target.dispatchEvent(new Event('input'));
    currentValue = 'azh';
    target.dispatchEvent(new Event('input'));
    expect(updates).toEqual(['a']);

    // compositionend 時補觸發一次
    currentValue = 'a中';
    target.dispatchEvent(new Event('compositionend'));
    expect(updates).toEqual(['a', 'a中']);

    // Chrome 在 compositionend 後同值補發的 input 不應重複觸發
    target.dispatchEvent(new Event('input'));
    expect(updates).toEqual(['a', 'a中']);
    for (const fn of scheduled.splice(0)) fn();

    // 組字結束後的後續正常輸入恢復即時觸發
    currentValue = 'a中b';
    target.dispatchEvent(new Event('input'));
    expect(updates).toEqual(['a', 'a中', 'a中b']);

    unbind();
  });

  it('支援 AbortSignal 清理事件監聽器', () => {
    const controller = new AbortController();
    const form = createMockEventTarget();
    const input = Object.assign(new EventTarget(), { tagName: 'INPUT', type: 'text' });
    const onUpdate = vi.fn();

    guardFormImeEnter(form, { signal: controller.signal });
    bindCompositionAwareInput(
      {
        value: '',
        addEventListener: input.addEventListener.bind(input),
        removeEventListener: input.removeEventListener.bind(input),
      },
      onUpdate,
      { signal: controller.signal }
    );

    controller.abort();

    let defaultPrevented = false;
    form.dispatch('keydown', {
      key: 'Enter',
      isComposing: true,
      target: input,
      preventDefault: () => {
        defaultPrevented = true;
      },
    });
    expect(defaultPrevented).toBe(false);

    input.dispatchEvent(new Event('input'));
    expect(onUpdate).not.toHaveBeenCalled();
  });
});

describe('關鍵前端元件 IME 防護靜態回歸檢查', () => {
  const readFrontend = (relPath: string): string =>
    readFileSync(new URL(`../frontend/src/${relPath}`, import.meta.url), 'utf8');

  it('所有對話框與表單均接入 guardFormImeEnter 與 IME Escape/Enter 防護', () => {
    const uiFeedback = readFrontend('ui-feedback.ts');
    expect(uiFeedback).toContain('guardFormImeEnter');
    expect(uiFeedback).toContain('isImeComposing(event, this.imeGuard)');

    const agentPanel = readFrontend('agent/agent-panel.ts');
    expect(agentPanel).toContain('guardFormImeEnter');
    expect(agentPanel).toContain('isImeComposing(e, this.imeGuard)');
    expect(agentPanel).toContain('isImeComposing(event, this.imeGuard)');

    const authForm = readFrontend('auth-form.ts');
    expect(authForm).toContain('guardFormImeEnter(connectionForm)');

    const authChallenge = readFrontend('auth-challenge-dialog.ts');
    expect(authChallenge).toContain('guardFormImeEnter(form');
    expect(authChallenge).toContain('isImeComposing(event, imeGuard)');

    const aiConfig = readFrontend('ai-config.ts');
    expect(aiConfig).toContain('guardFormImeEnter(form');
    expect(aiConfig).toContain('isImeComposing(event, this.imeGuard)');
    expect(aiConfig).toContain('isImeComposing(e, this.imeGuard)');

    const serverList = readFrontend('server-list.ts');
    expect(serverList).toContain('guardFormImeEnter(serverForm');
    expect(serverList).toContain('bindCompositionAwareInput(');
    expect(serverList).toContain('isImeComposing(event, serverModalImeGuard)');

    const snippetManager = readFrontend('snippet-manager.ts');
    expect(snippetManager).toContain('guardFormImeEnter(form');
    expect(snippetManager).toContain('bindCompositionAwareInput(searchInput');
    expect(snippetManager).toContain('isImeComposing(event, this.imeGuard)');
  });

  it('終端、分頁、SFTP、登入、便利貼、主控與套件切換器均有 IME 防護且保留 iOS IME 相容層', () => {
    const terminal = readFrontend('terminal.ts');
    expect(terminal).toContain('isImeComposing(e, searchImeGuard)');
    expect(terminal).toContain('if (isImeComposing(e)) return true;');
    expect(terminal).toContain('this.installIOSIMEFallback()');
    expect(terminal).toContain('this.terminal.onData(');

    const tabManager = readFrontend('tab-manager.ts');
    expect(tabManager).toContain('isImeComposing(e, imeGuard)');
    expect(tabManager).toContain('isImeComposing(e)');

    const sftpPanel = readFrontend('sftp-panel.ts');
    expect(sftpPanel).toContain('isImeComposing(e, this.imeGuard)');

    const emailLogin = readFrontend('email-login.ts');
    expect(emailLogin).toContain('!isImeComposing(e, imeGuard)');

    const scratchpad = readFrontend('scratchpad-panel.ts');
    expect(scratchpad).toContain('isImeComposing(event, this.imeGuard)');

    const main = readFrontend('main.ts');
    expect(main).toContain('if (isImeComposing(event)) return;');
    expect(main).toContain('!isImeComposing(e)');

    const suiteBridge = readFrontend('suite-bridge.ts');
    expect(suiteBridge).toContain('!isImeComposing(event)');
  });
});
