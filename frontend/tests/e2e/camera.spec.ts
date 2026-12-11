import { expect, test } from '@playwright/test';
import type { CameraSample, FrameDetail, Pose } from '../../src/shared/types/dataset';

const identity: Pose = { translation: [0, 0, 0], rotation_wxyz: [1, 0, 0, 0] };
const channels = ['CAM_FRONT_LEFT', 'CAM_FRONT', 'CAM_FRONT_RIGHT', 'CAM_BACK_LEFT', 'CAM_BACK', 'CAM_BACK_RIGHT'];
const frames = [0, 1].map((i) => ({
  id: `demo-00${i}`, scene_id: 'scene-fixture', frame_index: i, timestamp_us: 1000 * (i + 1),
}));

test('camera follows shared draft, track selection, zoom/pan and current frame', async ({ page }) => {
  await page.route('**/api/v1/**', async (route) => {
    const path = new URL(route.request().url()).pathname.replace('/api/v1', '');
    if (path === '/health') return route.fulfill({ json: { dataset_mode: 'demo' } });
    if (path === '/scenes') return route.fulfill({ json: [{ id: 'scene-fixture', name: 'Fixture', frame_count: 2 }] });
    if (path === '/scenes/scene-fixture/frames') return route.fulfill({ json: frames });
    if (path.endsWith('/pointcloud')) return route.fulfill({ body: '', contentType: 'application/octet-stream' });
    if (path.endsWith('/image')) {
      return route.fulfill({ contentType: 'image/svg+xml',
        body: '<svg xmlns="http://www.w3.org/2000/svg" width="640" height="480"><rect width="640" height="480" fill="#253b4b"/></svg>' });
    }
    const frame = frames.find((item) => path === `/frames/${item.id}`);
    if (!frame) return route.fulfill({ status: 404 });
    const cameras: CameraSample[] = channels.map((channel) => {
      const available = channel === 'CAM_FRONT';
      return { channel, sample_data_id: `${frame.id}-${channel}`, timestamp_us: frame.timestamp_us + 1800,
        width: 640, height: 480, intrinsics: [[100, 0, 320], [0, 100, 240], [0, 0, 1]],
        ego_from_camera: identity, global_from_ego: identity, available,
        warning: available ? null : 'Missing RGB fixture',
        image_url: available ? `/api/v1${path}/cameras/${channel}/image` : null };
    });
    const detail: FrameDetail = { ...frame, lidar_sample_data_id: `${frame.id}-lidar`,
      global_from_ego: identity, ego_from_lidar: identity, pointcloud_url: `/api/v1${path}/pointcloud`, cameras };
    return route.fulfill({ json: detail });
  });

  await page.goto('/tests/e2e/fixtures/camera.html');
  const front = page.getByRole('article', { name: 'CAM_FRONT', exact: true });
  const canvas = front.locator('canvas');
  const image = front.getByRole('img', { name: 'CAM_FRONT' });
  await expect(page.getByRole('article')).toHaveCount(6);
  await expect(front.getByText('Δt +1.8 ms')).toBeVisible();
  await expect(page.getByText('Missing RGB fixture')).toHaveCount(5);
  await expect(canvas).toBeVisible();
  await page.getByRole('button', { name: 'Enlarge CAM_FRONT', exact: true }).click();
  await expect(page.getByRole('article')).toHaveCount(1);
  const zoom = page.getByRole('slider', { name: 'Camera zoom' });
  await zoom.focus();
  await zoom.press('End');
  await expect(zoom).toHaveValue('4');
  const viewport = front.getByLabel('Camera image. Drag or scroll to pan.');
  await viewport.scrollIntoViewIfNeeded();
  const initialScroll = await viewport.evaluate((el) => {
    el.scrollTop = (el.scrollHeight - el.clientHeight) / 2;
    el.scrollLeft = (el.scrollWidth - el.clientWidth) / 2;
    return el.scrollLeft;
  });
  expect(await canvas.boundingBox()).toEqual(await image.boundingBox());
  const visible = (await viewport.boundingBox())!;
  const x = visible.x + visible.width / 2;
  const y = visible.y + visible.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x - 20, y);
  await page.mouse.up();
  expect(await viewport.evaluate((el) => el.scrollLeft)).toBeGreaterThan(initialScroll);
  const zoomed = (await canvas.boundingBox())!;
  const clientX = zoomed.x + zoomed.width / 2;
  const clientY = zoomed.y + zoomed.height * (240 - 100 / 9) / 480;
  // Reproduce a post-drag click delivered to the canvas even when the pointer was captured.
  await canvas.dispatchEvent('click', { clientX, clientY });
  const track = front.getByRole('button', { name: 'track-fixture · keyframe' });
  await expect(track).toHaveAttribute('aria-pressed', 'false');
  await page.mouse.click(clientX, clientY);
  await expect(track).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: 'Show all cameras' }).click();
  await canvas.scrollIntoViewIfNeeded();
  const bounds = (await canvas.boundingBox())!;
  await canvas.click({ position: { x: bounds.width / 2, y: bounds.height * 230 / 480 } });
  await expect(front.getByRole('button', { name: 'track-fixture · keyframe' })).toHaveAttribute('aria-pressed', 'true');
  const original = await canvas.evaluate((el: HTMLCanvasElement) => el.toDataURL());

  await page.getByRole('button', { name: 'Move shared draft' }).click();
  await expect(front.getByRole('button', { name: 'track-fixture · draft' })).toHaveAttribute('aria-pressed', 'true');
  await expect.poll(() => canvas.evaluate((el: HTMLCanvasElement) => el.toDataURL())).not.toBe(original);
  await page.getByRole('checkbox', { name: 'Overlay' }).uncheck();
  await expect(canvas).toHaveCount(0);
  await page.getByRole('checkbox', { name: 'Overlay' }).check();
  await expect(canvas).toBeVisible();
  await page.getByRole('button', { name: 'Next', exact: true }).click();
  await expect(image).toHaveAttribute('src', /demo-001/);
  await expect(canvas).toHaveCount(0);
});
