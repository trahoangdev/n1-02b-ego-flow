import { expect, test, type Page } from '@playwright/test';
import type { QcWarning } from '../../src/shared/types/annotation';

const trackId = '11111111-1111-4111-8111-111111111111';
const warning: QcWarning = {
  id: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd', track_id: trackId, frame_id: 'demo-002',
  annotation_id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', annotation_revision: 3,
  point_count: 2, reason: 'Low LiDAR point density (2 < 10 for car)', status: 'unread',
};
const identity = { translation: [0, 0, 0], rotation_wxyz: [1, 0, 0, 0] };

async function fixture(page: Page) {
  const row = { ...warning };
  const writes: string[] = [];
  page.on('request', (req) => {
    if (req.method() !== 'GET' && req.url().includes('/api/v1/')) {
      writes.push(req.method() + ' ' + new URL(req.url()).pathname);
    }
  });
  await page.route('**/workspaces/*/warnings', (route) => route.fulfill({ json: [row] }));
  await page.route('**/workspaces/*/tracks', (route) => route.fulfill({ json: [{
    id: trackId, scene_id: 'demo-scene', workspace_id: route.request().url().split('/').at(-2),
    class_id: 'car', revision: 8, start_frame: 0, end_frame: null, keyframe_indices: [0, 4],
  }] }));
  await page.route('**/tracks/*/keyframes', (route) => route.fulfill({ json: [] }));
  await page.route('**/workspaces/*/frames/*/annotations', (route) => route.fulfill({
    json: route.request().url().includes('demo-002') ? [{
      id: warning.annotation_id, track_id: trackId, frame_id: warning.frame_id, revision: 3,
      source: 'interpolated', review_status: 'pending',
      cuboid: { coordinate_system: 'global', center: [0, 0, 10], size_lwh: [4, 2, 2], orientation_wxyz: [1, 0, 0, 0] },
    }] : [],
  }));
  // Six calibrated cameras at distinct timestamps on the destination frame.
  await page.route('**/api/v1/frames/demo-002', async (route) => {
    const frame = await (await route.fetch()).json();
    frame.cameras = frame.cameras.map(({ channel }: { channel: string }, index: number) => ({
      channel, sample_data_id: 'demo-002-' + channel, timestamp_us: frame.timestamp_us + 1800 + 100 * index,
      width: 640, height: 480, intrinsics: [[100, 0, 320], [0, 100, 240], [0, 0, 1]],
      ego_from_camera: identity, global_from_ego: identity, available: true,
      image_url: '/api/v1/frames/demo-002/cameras/' + channel + '/image',
    }));
    await route.fulfill({ json: frame });
  });
  await page.route('**/cameras/*/image', (route) => route.fulfill({
    contentType: 'image/svg+xml',
    body: '<svg xmlns="http://www.w3.org/2000/svg" width="640" height="480"><rect width="640" height="480" fill="#253b4b"/></svg>',
  }));
  const panel = page.getByRole('region', { name: 'QC notifications' });
  const entry = page.getByTestId('qc-warning-' + warning.id);
  return { row, writes, panel, entry };
}

test('TR-09 / CAM-05 · jump, acknowledge and resolve without keyframe writes', async ({ page }) => {
  const { row, panel, entry, writes } = await fixture(page);
  const patches: unknown[] = [];
  await page.route('**/warnings/*', async (route) => {
    const payload = route.request().postDataJSON();
    patches.push(payload);
    row.status = payload.status;
    await route.fulfill({ json: row });
  });
  await page.goto('/');
  await expect(panel.getByText('1 unread')).toBeVisible();
  await page.getByRole('button', { name: 'Hide ' + trackId }).click();
  await entry.getByRole('button', { name: /Jump to F2/ }).press('Enter');
  await expect(page.getByText('Frame 2 / 12')).toBeVisible();
  await expect(page.getByTestId('track-item-' + trackId)).toHaveClass(/is-selected/);
  await expect(page.getByTestId('timeline-cell-2')).toHaveClass(/has-warning/);
  await expect(page.locator('.camera-grid img[src*="demo-002"]')).toHaveCount(6);
  await expect(page.locator('.camera-grid canvas')).toHaveCount(6);
  await expect(page.locator('.camera-tracks button[aria-pressed="true"]')).toHaveCount(6);
  await expect(page.getByText('Δt +1.8 ms')).toBeVisible();
  await expect(entry.getByText('unread', { exact: true })).toBeVisible();
  expect(writes).toEqual([]);
  await entry.getByRole('button', { name: 'Acknowledge' }).click();
  await expect(entry.getByText('acknowledged')).toBeVisible();
  await expect(panel.getByText('0 unread')).toBeVisible();
  await entry.getByRole('button', { name: 'Resolve' }).click();
  await expect(page.getByTestId('timeline-cell-2')).not.toHaveClass(/has-warning/);
  await panel.getByRole('button', { name: 'Resolved 1' }).click();
  await expect(entry.getByText('resolved')).toBeVisible();
  await expect(entry.getByRole('button', { name: 'Acknowledge' })).toHaveCount(0);
  await expect(page.getByTestId('timeline-cell-2')).toHaveAttribute('data-state', 'interpolated');
  expect(patches).toEqual([
    { status: 'acknowledged', expected_annotation_revision: 3 },
    { status: 'resolved', expected_annotation_revision: 3 },
  ]);
  expect(writes).toEqual(Array(2).fill('PATCH /api/v1/warnings/' + row.id));
});

test('QC jump protects a dirty draft and cancels a retired destination', async ({ page }) => {
  const { row, entry, panel, writes } = await fixture(page);
  await page.goto('/');
  await page.getByRole('button', { name: '+ Track' }).click();
  await entry.getByRole('button', { name: /Jump/ }).click();
  await page.getByRole('button', { name: 'Stay on Frame 0' }).click();
  await expect(page.locator('.track-item.is-draft.is-selected')).toBeVisible();
  await entry.getByRole('button', { name: /Jump/ }).click();
  row.status = 'obsolete';
  await panel.getByRole('button', { name: 'Refresh QC warnings' }).click();
  await expect(page.getByTestId('draft-navigation-guard')).toContainText('QC target unavailable');
  await expect(page.getByText('Frame 0 / 12')).toBeVisible();
  await expect(page.locator('.track-item.is-draft.is-selected')).toBeVisible();
  expect(writes).toEqual([]);
});

test('409 refreshes stale warning history and disables obsolete actions', async ({ page }) => {
  const { row, entry, panel, writes } = await fixture(page);
  await page.route('**/warnings/*', (route) => {
    row.status = 'obsolete';
    return route.fulfill({ status: 409, json: { detail: { code: 'STALE_WARNING' } } });
  });
  await page.goto('/');
  await entry.getByRole('button', { name: 'Resolve' }).click();
  await expect(panel.getByRole('alert')).toContainText('changed or was removed');
  await expect(entry).toHaveCount(0);
  await panel.getByRole('button', { name: 'Obsolete 1' }).click();
  await expect(entry.getByRole('button')).toBeDisabled();
  expect(writes).toEqual(['PATCH /api/v1/warnings/' + row.id]);
});

test('QC load failure is distinct from an empty queue and can be retried', async ({ page }) => {
  const { panel } = await fixture(page);
  await page.route('**/workspaces/*/warnings', (route) =>
    route.fulfill({ status: 503, json: { detail: { message: 'QC unavailable' } } }), { times: 1 });
  await page.goto('/');
  await expect(panel.getByRole('alert')).toContainText('QC unavailable');
  await expect(panel.getByText(/No open warnings/)).toHaveCount(0);
  await panel.getByRole('button', { name: 'Refresh QC warnings' }).click();
  await expect(panel.getByText('1 unread')).toBeVisible();
});

test('a newer annotation retires the warning even after navigating away', async ({ page }) => {
  const { entry, panel, writes } = await fixture(page);
  await page.route('**/workspaces/*/frames/demo-002/annotations', (route) => route.fulfill({
    json: [{
      id: warning.annotation_id, track_id: trackId, frame_id: warning.frame_id, revision: 4,
      source: 'interpolated', review_status: 'pending',
      cuboid: { coordinate_system: 'global', center: [2, 0, 10], size_lwh: [4, 2, 2], orientation_wxyz: [1, 0, 0, 0] },
    }],
  }));
  await page.goto('/');
  await entry.getByRole('button', { name: /Jump/ }).click();
  await expect(panel.getByRole('button', { name: 'Obsolete 1' })).toBeVisible();
  await page.getByRole('button', { name: 'Next', exact: true }).click();
  await expect(page.getByText('Frame 3 / 12')).toBeVisible();
  await expect(entry).toHaveCount(0);
  await expect(page.getByTestId('timeline-cell-2')).not.toHaveClass(/has-warning/);
  expect(writes).toEqual([]);
});
