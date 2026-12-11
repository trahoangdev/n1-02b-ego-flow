import { test, expect } from '@playwright/test';

test('demo workspace loads and navigates frames', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByText('Frame 0 / 12')).toBeVisible();
  await page.getByRole('button', { name: 'Next', exact: true }).click();
  await expect(page.getByText('Frame 1 / 12')).toBeVisible();
  await expect(page.getByText('demo-001', { exact: false })).toBeVisible();
});
