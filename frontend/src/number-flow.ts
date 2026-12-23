import 'number-flow';

interface NumberFlowElement extends HTMLElement {
  numberPrefix?: string;
  numberSuffix?: string;
  format?: Intl.NumberFormatOptions;
  update?: (value?: number) => void;
}

/**
 * 在指定容器內建立或複用 <number-flow> 元件並平滑滾動更新數值；
 * 若在無 Custom Elements 環境（如純 Node 單元測試）則優雅降級為 textContent。
 */
export function updateNumberFlow(
  container: Element,
  value: number,
  options: { prefix?: string; suffix?: string; format?: Intl.NumberFormatOptions } = {}
): void {
  const safeVal = Number.isFinite(value) ? value : 0;
  const prefix = options.prefix ?? '';
  const suffix = options.suffix ?? '';

  if (typeof customElements === 'undefined' || !customElements.get('number-flow')) {
    container.textContent = `${prefix}${safeVal}${suffix}`;
    return;
  }

  let flowEl = container.querySelector('number-flow') as NumberFlowElement | null;
  if (!flowEl) {
    flowEl = document.createElement('number-flow') as NumberFlowElement;
    if (options.format) flowEl.format = options.format;
    if (prefix) flowEl.numberPrefix = prefix;
    if (suffix) flowEl.numberSuffix = suffix;
    container.replaceChildren(flowEl);
  } else {
    if (options.format) flowEl.format = options.format;
    if (flowEl.numberPrefix !== prefix) flowEl.numberPrefix = prefix;
    if (flowEl.numberSuffix !== suffix) flowEl.numberSuffix = suffix;
  }

  if (typeof flowEl.update === 'function') {
    flowEl.update(safeVal);
  } else {
    container.textContent = `${prefix}${safeVal}${suffix}`;
  }
}
