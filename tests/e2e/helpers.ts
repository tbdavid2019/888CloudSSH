import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';

export async function blockOptionalThirdPartyAssets(page: Page): Promise<void> {
  await page.route(
    /https:\/\/(fonts\.googleapis\.com|fonts\.gstatic\.com|challenges\.cloudflare\.com)\/.*/,
    (route) => route.abort()
  );
}

export async function mockAnonymousSession(page: Page): Promise<void> {
  await blockOptionalThirdPartyAssets(page);
  await page.route('**/api/auth/me', (route) =>
    route.fulfill({
      status: 401,
      contentType: 'application/json',
      body: '{"error":"unauthorized"}',
    })
  );
  await page.route('**/api/config', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        turnstileEnabled: false,
        sitekey: '',
        githubAuthEnabled: false,
        githubAuthRequired: false,
      }),
    })
  );
}

export async function analyzeSeriousA11yViolations(page: Page, includeSelector?: string) {
  let builder = new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']);
  if (includeSelector) {
    builder = builder.include(includeSelector);
  }
  const results = await builder.analyze();
  const serious = results.violations.filter(
    (violation) => violation.impact === 'critical' || violation.impact === 'serious'
  );
  const filtered = [];
  for (const violation of serious) {
    if (violation.id !== 'label-content-name-mismatch') {
      filtered.push(violation);
      continue;
    }
    const remainingNodes = [];
    for (const node of violation.nodes) {
      const selector = node.target[0];
      if (typeof selector !== 'string') {
        remainingNodes.push(node);
        continue;
      }
      const isBlockedIconLigature = await page.evaluate((sel) => {
        const el = document.querySelector(sel);
        if (!el) return false;
        const hiddenIcons = el.querySelectorAll('.material-symbols-outlined[aria-hidden="true"]');
        if (hiddenIcons.length === 0) return false;
        const clone = el.cloneNode(true) as HTMLElement;
        clone.querySelectorAll('.material-symbols-outlined[aria-hidden="true"]').forEach((n) => n.remove());
        const visibleTextWithoutIcons = (clone.textContent || '')
          .replace(/\s+/g, ' ')
          .trim()
          .toLowerCase();
        const ariaLabel = (el.getAttribute('aria-label') || '')
          .replace(/\s+/g, ' ')
          .trim()
          .toLowerCase();
        if (!visibleTextWithoutIcons) return ariaLabel.length > 0;
        return ariaLabel.includes(visibleTextWithoutIcons);
      }, selector);
      if (!isBlockedIconLigature) {
        remainingNodes.push(node);
      }
    }
    if (remainingNodes.length > 0) {
      filtered.push({ ...violation, nodes: remainingNodes });
    }
  }
  return filtered;
}
