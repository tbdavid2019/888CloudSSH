import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { mockAnonymousSession } from './helpers';

test('non-modal scratchpad syncs cloud notes, warns on secrets, and clears with confirm', async ({
  page,
}) => {
  await mockAnonymousSession(page);
  let savedContent = 'initial cloud memo';

  await page.route('**/api/user/theme', (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: '{"theme":null}' })
  );
  await page.route('**/api/auth/me', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ id: 1, github_id: 1, username: 'tester', avatar_url: '' }),
    })
  );
  await page.route('**/api/servers', (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: '[]' })
  );
  await page.route('**/api/notes**', async (route) => {
    const req = route.request();
    if (req.method() === 'GET') {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ scope: 'global', content: savedContent, updated_at: Date.now() }),
      });
      return;
    }
    if (req.method() === 'PUT') {
      const body = JSON.parse(req.postData() || '{}') as { content?: string };
      savedContent = body.content ?? '';
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ scope: 'global', content: savedContent, updated_at: Date.now() }),
      });
    }
  });

  await page.goto('/');
  await page.locator('#user-scratchpad-btn').click();
  const panel = page.locator('#scratchpad-panel');
  await expect(panel).toBeVisible();

  const textarea = page.locator('#scratchpad-textarea');
  await expect(textarea).toHaveValue('initial cloud memo');

  // Typing a secret-like string triggers passive warning banner
  await textarea.fill('password=super-secret-value');
  await expect(page.locator('#scratchpad-sensitive-banner')).toBeVisible();
  await expect(page.locator('#scratchpad-status-text')).toHaveText(/Saved|已保存|已儲存/, {
    timeout: 3000,
  });
  expect(savedContent).toBe('password=super-secret-value');

  // Accessibility check scoped to the scratchpad panel
  const results = await new AxeBuilder({ page })
    .include('#scratchpad-panel')
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze();
  expect(
    results.violations.filter((v) => v.impact === 'critical' || v.impact === 'serious')
  ).toEqual([]);

  // Clear requires confirmation dialog
  await page.locator('#scratchpad-clear-btn').click();
  const dialog = page.locator('dialog.app-dialog[open]');
  await expect(dialog).toBeVisible();
  await dialog.locator('.app-dialog__button--confirm').click();
  await expect(textarea).toHaveValue('');
  expect(savedContent).toBe('');

  // Escape closes scratchpad
  await textarea.focus();
  await page.keyboard.press('Escape');
  await expect(panel).toBeHidden();
});

test('scratchpad adapts as bottom sheet on mobile viewport without horizontal overflow', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await mockAnonymousSession(page);
  await page.route('**/api/user/theme', (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: '{"theme":null}' })
  );
  await page.route('**/api/auth/me', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ id: 1, github_id: 1, username: 'tester', avatar_url: '' }),
    })
  );
  await page.route('**/api/servers', (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: '[]' })
  );
  await page.route('**/api/notes**', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ scope: 'global', content: '', updated_at: 0 }),
    })
  );

  await page.goto('/');
  await page.locator('#user-space-more-btn').click();
  await page.locator('#user-scratchpad-btn').click();
  const panel = page.locator('#scratchpad-panel');
  await expect(panel).toBeVisible();

  const box = await panel.boundingBox();
  expect(box).not.toBeNull();
  expect(box!.width).toBeLessThanOrEqual(390);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
  expect(overflow).toBe(false);
});
