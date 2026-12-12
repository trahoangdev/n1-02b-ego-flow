import { dirname, join } from 'node:path';
import { expect, test } from '@playwright/test';
import type { Annotation } from '../../src/shared/types/annotation';
import { cameraReferencePath, loadCameraReference } from '../cameraReference';

test('draws devkit-referenced edges on real RGB images', async ({ page }, testInfo) => {
  test.skip(!cameraReferencePath, 'Requires the offline nuScenes reference and the backend in nuScenes mode');
  const report = loadCameraReference();
  const frontCases = report.cases.filter(({ camera }) => camera.channel === 'CAM_FRONT');
  const samples = frontCases.map((item) => {
    const match = item.entries.flatMap((entry) => entry.segments.map((edge) => ({ entry, edge })))
      .find(({ edge: [a, b] }) => {
        const width = item.camera.width!;
        const height = item.camera.height!;
        return Math.hypot(a[0] - b[0], a[1] - b[1]) >= 10 &&
          [a, b].every(([u, v]) => u >= 20 && u <= width - 20 && v >= 20 && v <= height - 20);
      });
    if (!match) throw new Error('Missing an interior reference edge at F' + item.frame_index);
    const annotation: Annotation = {
      frame_id: item.frame_id, track_id: 'reference-' + item.frame_index,
      id: 'reference-annotation-' + item.frame_index, cuboid: match.entry.cuboid,
      source: 'keyframe', review_status: 'pending', revision: 1,
    };
    return { item, edge: match.edge, annotation };
  });
  expect(samples.length).toBeGreaterThanOrEqual(2);
  await page.addInitScript((annotations) => { window.cameraTestAnnotations = annotations; },
    samples.map((sample) => sample.annotation));
  await page.goto('/tests/e2e/fixtures/camera.html');
  const scenes = page.getByRole('combobox', { name: 'Scene' });
  // The option label also includes the number of frames, e.g. scene-0103 (40).
  const target = scenes.getByRole('option', { name: report.scene });
  await expect(target).toHaveCount(1);
  await scenes.selectOption((await target.getAttribute('value'))!);
  const cameraGrid = page.locator('.camera-grid');
  const images = cameraGrid.getByRole('img');
  const front = page.getByRole('article', { name: 'CAM_FRONT', exact: true });
  const canvas = front.locator('canvas');
  const timeline = page.getByRole('slider', { name: 'Frame' });
  const lastIndex = Number(await timeline.getAttribute('max'));
  for (const { item, edge, annotation } of samples) {
    if (item.frame_index === lastIndex) await timeline.press('End');
    else {
      await timeline.press('Home');
      for (let i = 0; i < item.frame_index; i++) await timeline.press('ArrowRight');
    }
    await expect(timeline).toHaveValue(String(item.frame_index));
    await expect(images).toHaveCount(6);
    await expect.poll(() => images.evaluateAll((elements, frameId) => elements.every((el) => {
      const image = el as HTMLImageElement;
      return image.complete && image.naturalWidth > 0 && image.src.includes('/frames/' + frameId + '/');
    }), item.frame_id)).toBe(true);
    await expect(canvas).toBeVisible();

    const [a, b] = edge;
    const u = (a[0] + b[0]) / 2;
    const v = (a[1] + b[1]) / 2;
    await expect.poll(() => canvas.evaluate((el: HTMLCanvasElement, [x, y]) => {
      return el.getContext('2d')!.getImageData(Math.floor(x), Math.floor(y), 1, 1).data[3];
    }, [u, v])).toBeGreaterThan(0);
    await canvas.scrollIntoViewIfNeeded();
    const bounds = (await canvas.boundingBox())!;
    await canvas.click({ position: {
      x: (u / item.camera.width!) * bounds.width, y: (v / item.camera.height!) * bounds.height,
    } });
    await expect(front.getByRole('button', { name: annotation.track_id + ' · keyframe' }))
      .toHaveAttribute('aria-pressed', 'true');
    const imagePath = join(dirname(cameraReferencePath!), 'frame-' + item.frame_index + '-client.png');
    await cameraGrid.screenshot({ path: imagePath });
    await testInfo.attach('real camera F' + item.frame_index, { path: imagePath, contentType: 'image/png' });
  }
});
