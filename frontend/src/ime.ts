/**
 * 檢查原生鍵盤事件是否仍處於中文/日韓輸入法（IME）組字或剛確認選字的緩衝期內。
 * 包含 WebKit/Safari 上 compositionend 先於 keydown(Enter) 觸發的 80ms 緩衝。
 */
export function attachImeGuard(el: HTMLElement): (event: KeyboardEvent) => boolean {
  let composing = false;
  let lastCompositionEndAt = 0;

  el.addEventListener('compositionstart', () => {
    composing = true;
  });
  el.addEventListener('compositionend', () => {
    composing = false;
    lastCompositionEndAt = Date.now();
  });
  el.addEventListener('blur', () => {
    composing = false;
  });

  return (event: KeyboardEvent): boolean =>
    Boolean(
      event.isComposing ||
      composing ||
      event.keyCode === 229 ||
      Date.now() - lastCompositionEndAt < 80,
    );
}
