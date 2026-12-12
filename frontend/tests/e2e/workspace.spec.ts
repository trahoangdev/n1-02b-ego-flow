import { test, expect } from '@playwright/test';

test('demo workspace loads, edits 3D/ortho cuboid draft, guards navigation, and surfaces honest 501', async ({
  page,
}) => {
  await page.goto('/');
  await expect(page.getByText('Frame 0 / 12')).toBeVisible();

  // Baseline navigation
  await page.getByRole('button', { name: 'Next', exact: true }).click();
  await expect(page.getByText('Frame 1 / 12')).toBeVisible();
  await expect(page.getByText('demo-001', { exact: false })).toBeVisible();
  await page.getByRole('button', { name: 'Previous', exact: true }).click();
  await expect(page.getByText('Frame 0 / 12')).toBeVisible();

  // T03a + T03d: Spawn new cuboid draft on demo scene and verify synchronized views
  await page.getByRole('button', { name: '+ Track' }).click();
  await expect(page.getByText('NEW DRAFT*')).toBeVisible();
  await expect(page.getByTestId('ortho-top')).toBeVisible();
  await expect(page.getByTestId('ortho-side')).toBeVisible();
  await expect(page.getByTestId('ortho-front')).toBeVisible();

  // Edit numeric X and L and verify global canonical readout updates synchronously
  await page.getByLabel('Center X').fill('14.5');
  await page.getByLabel('Size L').fill('5.2');
  await page.getByRole('button', { name: 'Show Global' }).click();
  await expect(page.getByTestId('global-cuboid-readout')).toContainText('14.500');
  await expect(page.getByTestId('global-cuboid-readout')).toContainText('5.200');

  // Drag cuboid center inside Top / BEV orthographic view and confirm Center X/Y update live
  const topCanvas = page.getByTestId('ortho-top').locator('canvas');
  const box = (await topCanvas.boundingBox())!;
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;
  await page.mouse.move(cx, cy);
  await page.mouse.down();
  await page.mouse.move(cx, cy - 25, { steps: 4 });
  await page.mouse.up();
  const updatedX = Number(await page.getByLabel('Center X').inputValue());
  expect(updatedX).toBeGreaterThan(14.6);

  // Dirty draft navigation guard blocks silent frame jump and never auto-saves
  await page.getByRole('button', { name: 'Next', exact: true }).click();
  await expect(page.getByTestId('draft-navigation-guard')).toBeVisible();
  await page.getByRole('button', { name: 'Stay on Frame 0' }).click();
  await expect(page.getByText('Frame 0 / 12')).toBeVisible();

  // T03c: Confirming against read-only starter backend surfaces honest HTTP 501 (never fakes save)
  await page.getByRole('button', { name: 'Create Track & Set Keyframe' }).click();
  await expect(
    page.getByRole('region', { name: 'Object details' }).getByRole('alert'),
  ).toContainText('HTTP 501 · T02');

  // Discard unconfirmed draft cleanly
  await page.getByRole('button', { name: 'Discard Draft' }).click();
  await expect(page.getByText('NEW DRAFT*')).toHaveCount(0);

  // CVAT extensions: Undo/Redo draft edits, Snap Ground, Frame Step (+4), Appearance & Shortcuts dialog
  await page.getByRole('button', { name: '+ Track' }).click();
  await page.getByLabel('Center Z').fill('2.5');
  await page.getByRole('button', { name: 'Snap Ground' }).click();
  expect(Number(await page.getByLabel('Center Z').inputValue())).toBeCloseTo(-0.7, 2);

  await page.getByRole('button', { name: /Undo/ }).click();
  await page.getByRole('button', { name: /Redo/ }).click();
  expect(Number(await page.getByLabel('Center Z').inputValue())).toBeCloseTo(-0.7, 2);
  await page.getByRole('button', { name: 'Discard Draft' }).click();

  // CVAT +4 frame step jump (F0 -> F4) and Appearance + Shortcuts modal
  await page.getByRole('button', { name: '+4' }).click();
  await expect(page.getByText('Frame 4 / 12')).toBeVisible();
  await page.getByLabel('Color cuboids by').selectOption('instance');
  await page.getByLabel('Point cloud color').selectOption('intensity');
  await page.getByRole('button', { name: 'Shortcuts ?' }).click();
  await expect(page.getByRole('dialog', { name: 'Keyboard shortcuts' })).toBeVisible();
  await page.getByRole('button', { name: 'Close' }).click();
});

test('full T03b/T03c/T03e workflow: all-track Preview, F0->F4->F7 propagation, 409 conflict, and QC jump', async ({
  page,
}) => {
  type StoredAnchor = {
    frameId: string;
    frameIndex: number;
    cuboid: {
      coordinate_system: 'global';
      center: [number, number, number];
      size_lwh: [number, number, number];
      orientation_wxyz: [number, number, number, number];
    };
    revision: number;
  };
  type StoredTrack = {
    id: string;
    workspace_id: string;
    scene_id: string;
    class_id: string;
    start_frame: number;
    end_frame: number | null;
    revision: number;
    anchors: Map<number, StoredAnchor>;
  };

  const tracks = new Map<string, StoredTrack>();
  let seq = 1;
  const warnings = [
    {
      id: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
      track_id: '11111111-1111-4111-8111-111111111111',
      frame_id: 'demo-002',
      annotation_id: '11111111-1111-4111-8111-111111111111-demo-002',
      annotation_revision: 1,
      point_count: 3,
      reason: 'Low LiDAR point density',
      status: 'unread',
    },
  ];

  const frameIdxOf = (frameId: string) => Number(frameId.replace('demo-', ''));
  const frameIdOf = (idx: number) => `demo-${String(idx).padStart(3, '0')}`;

  await page.route('**/api/v1/**', async (route) => {
    const url = new URL(route.request().url());
    const path = url.pathname;
    const method = route.request().method();

    // Pass dataset read routes straight through to real FastAPI demo backend
    if (
      path.endsWith('/health') ||
      path.endsWith('/scenes') ||
      path.includes('/scenes/') ||
      (path.includes('/frames/') && !path.includes('/workspaces/'))
    ) {
      await route.continue();
      return;
    }

    // GET /workspaces/{id}/tracks
    if (method === 'GET' && /\/workspaces\/[^/]+\/tracks$/.test(path)) {
      const list = [...tracks.values()].map((t) => ({
        id: t.id,
        workspace_id: t.workspace_id,
        scene_id: t.scene_id,
        class_id: t.class_id,
        start_frame: t.start_frame,
        end_frame: t.end_frame,
        revision: t.revision,
        keyframe_indices: [...t.anchors.keys()].sort((a, b) => a - b),
      }));
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(list) });
      return;
    }

    // POST /tracks
    if (method === 'POST' && path.endsWith('/tracks')) {
      const body = route.request().postDataJSON();
      const id =
        seq === 1
          ? '11111111-1111-4111-8111-111111111111'
          : '22222222-2222-4222-8222-222222222222';
      seq += 1;
      const idx = frameIdxOf(body.frame_id);
      const anchors = new Map<number, StoredAnchor>();
      anchors.set(idx, { frameId: body.frame_id, frameIndex: idx, cuboid: body.cuboid, revision: 1 });
      const created: StoredTrack = {
        id,
        workspace_id: body.workspace_id,
        scene_id: 'demo-scene',
        class_id: body.class_id,
        start_frame: idx,
        end_frame: null,
        revision: 1,
        anchors,
      };
      tracks.set(id, created);
      await route.fulfill({
        status: 201,
        contentType: 'application/json',
        body: JSON.stringify({ ...created, keyframe_indices: [idx] }),
      });
      return;
    }

    // GET /tracks/{id}/keyframes
    const kfListMatch = path.match(/\/tracks\/([^/]+)\/keyframes$/);
    if (method === 'GET' && kfListMatch) {
      const t = tracks.get(kfListMatch[1]);
      const list = t
        ? [...t.anchors.values()].map((a) => ({
            track_id: t.id,
            frame_id: a.frameId,
            frame_index: a.frameIndex,
            cuboid: a.cuboid,
            revision: a.revision,
            review_status: 'pending',
          }))
        : [];
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(list) });
      return;
    }

    // PUT /tracks/{id}/keyframes/{frameId}
    const kfPutMatch = path.match(/\/tracks\/([^/]+)\/keyframes\/([^/]+)$/);
    if (method === 'PUT' && kfPutMatch) {
      const t = tracks.get(kfPutMatch[1])!;
      const frameId = kfPutMatch[2];
      const body = route.request().postDataJSON();
      if (body.expected_track_revision !== t.revision) {
        await route.fulfill({
          status: 409,
          contentType: 'application/json',
          body: JSON.stringify({ detail: { code: 'STALE_REVISION', message: 'Track revision is stale' } }),
        });
        return;
      }
      const idx = frameIdxOf(frameId);
      t.anchors.set(idx, { frameId, frameIndex: idx, cuboid: body.cuboid, revision: 1 });
      t.start_frame = Math.min(t.start_frame, idx);
      t.revision += 1;
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          track_id: t.id,
          frame_id: frameId,
          track_revision: t.revision,
          action: 'updated',
          changed: [],
          retracted: [],
          qc_obsoleted: 0,
        }),
      });
      return;
    }

    // PATCH /tracks/{id}
    const trackPatchMatch = path.match(/\/tracks\/([^/]+)$/);
    if (method === 'PATCH' && trackPatchMatch) {
      const t = tracks.get(trackPatchMatch[1])!;
      const body = route.request().postDataJSON();
      if (body.end_frame !== null) {
        const after = [...t.anchors.keys()].filter((k) => k > body.end_frame);
        if (after.length > 0) {
          await route.fulfill({
            status: 409,
            contentType: 'application/json',
            body: JSON.stringify({
              detail: {
                code: 'KEYFRAME_AFTER_END',
                message: 'Confirmed keyframes exist after end_frame; resolve them first',
                keyframes: after.map(frameIdOf),
              },
            }),
          });
          return;
        }
      }
      t.end_frame = body.end_frame;
      t.revision += 1;
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          track_id: t.id,
          track_revision: t.revision,
          action: 'updated',
          changed: [],
          retracted: [],
          qc_obsoleted: 0,
        }),
      });
      return;
    }

    // GET /workspaces/{id}/frames/{frameId}/annotations
    const frameAnnMatch = path.match(/\/workspaces\/[^/]+\/frames\/([^/]+)\/annotations$/);
    if (method === 'GET' && frameAnnMatch) {
      const frameId = frameAnnMatch[1];
      const targetIdx = frameIdxOf(frameId);
      const out: unknown[] = [];

      for (const t of tracks.values()) {
        if (targetIdx < t.start_frame || (t.end_frame !== null && targetIdx > t.end_frame)) continue;
        const keys = [...t.anchors.keys()].sort((a, b) => a - b);
        const limit = t.end_frame !== null ? Math.min(12, t.end_frame) : 12;

        if (t.anchors.has(targetIdx)) {
          const a = t.anchors.get(targetIdx)!;
          out.push({
            id: `${t.id}-${frameId}`,
            track_id: t.id,
            frame_id: frameId,
            source: 'keyframe',
            cuboid: a.cuboid,
            review_status: 'pending',
            revision: a.revision,
          });
          continue;
        }

        if (keys.length >= 2) {
          const inInterp = targetIdx > keys[0] && targetIdx < keys[keys.length - 1];
          const horizon = Math.min(
            limit,
            keys[keys.length - 1] + (keys[keys.length - 1] - keys[keys.length - 2]),
          );
          const inExtrap = targetIdx > keys[keys.length - 1] && targetIdx <= horizon;
          if (inInterp || inExtrap) {
            const srcAnchor = t.anchors.get(keys[keys.length - 1])!;
            out.push({
              id: `${t.id}-${frameId}`,
              track_id: t.id,
              frame_id: frameId,
              source: inInterp ? 'interpolated' : 'extrapolated',
              cuboid: srcAnchor.cuboid,
              review_status: 'pending',
              revision: 1,
            });
            continue;
          }
        }

        const prevAnchorIdx = [...keys].reverse().find((k) => k <= targetIdx);
        if (prevAnchorIdx !== undefined) {
          const srcAnchor = t.anchors.get(prevAnchorIdx)!;
          out.push({
            track_id: t.id,
            target_frame_id: frameId,
            source_frame_id: srcAnchor.frameId,
            source: 'preview',
            cuboid: srcAnchor.cuboid,
          });
        }
      }
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(out) });
      return;
    }

    // GET /workspaces/{id}/warnings & PATCH /warnings/{id}
    if (method === 'GET' && path.endsWith('/warnings')) {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(warnings),
      });
      return;
    }
    const warnPatchMatch = path.match(/\/warnings\/([^/]+)$/);
    if (method === 'PATCH' && warnPatchMatch) {
      const body = route.request().postDataJSON();
      const target = warnings.find((w) => w.id === warnPatchMatch[1]);
      if (target) target.status = body.status;
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(target ?? {}),
      });
      return;
    }

    await route.continue();
  });

  await page.goto('/');
  await expect(page.getByText('Frame 0 / 12')).toBeVisible();

  // TR-01 & TR-02: Create Track 1 (car#11111111) and Track 2 (car#22222222) at F0 (1 anchor each -> no propagation)
  await page.getByRole('button', { name: '+ Track' }).click();
  await page.getByRole('button', { name: 'Create Track & Set Keyframe' }).click();
  await expect(page.getByTestId('track-item-11111111-1111-4111-8111-111111111111')).toBeVisible();

  await page.getByRole('button', { name: '+ Track' }).click();
  await page.getByRole('button', { name: 'Create Track & Set Keyframe' }).click();
  await expect(page.getByTestId('track-item-22222222-2222-4222-8222-222222222222')).toBeVisible();

  // Select Track 1 and jump directly to F4 -> TR-01 & TR-11: selection preserved, BOTH tracks show PREVIEW
  await page.getByTestId('track-item-11111111-1111-4111-8111-111111111111').click();
  await page.getByTestId('timeline-cell-4').click();
  await expect(page.getByText('Frame 4 / 12')).toBeVisible();
  await expect(page.getByText('2 cuboids on frame')).toBeVisible();
  await expect(page.getByTestId('timeline-cell-2')).toHaveAttribute('data-state', 'unlabeled');

  // TR-03: Confirm F4 on Track 1 -> F1..F3 interpolated, F5..F8 extrapolated, Track 2 unchanged
  await page.getByRole('button', { name: 'Set Keyframe (K)' }).click();
  await expect(page.getByTestId('timeline-cell-2')).toHaveAttribute('data-state', 'interpolated');
  await expect(page.getByTestId('timeline-cell-8')).toHaveAttribute('data-state', 'extrapolated');
  await expect(page.getByTestId('timeline-cell-9')).toHaveAttribute('data-state', 'unlabeled');

  // TR-12: Jump F12 (beyond F8 horizon) -> still shows transient Preview, F9..F12 remain unlabeled
  await page.getByTestId('timeline-cell-12').click();
  await expect(page.getByText('Transient Ego-compensated Preview', { exact: false })).toBeVisible();
  await expect(page.getByTestId('timeline-cell-12')).toHaveAttribute('data-state', 'unlabeled');

  // TR-04: Jump F7 and confirm keyframe -> F5..F6 interpolated, F8..F10 extrapolated
  await page.getByTestId('timeline-cell-7').click();
  await page.getByRole('button', { name: 'Set Keyframe (K)' }).click();
  await expect(page.getByTestId('timeline-cell-6')).toHaveAttribute('data-state', 'interpolated');
  await expect(page.getByTestId('timeline-cell-10')).toHaveAttribute('data-state', 'extrapolated');

  // TR-08: Attempt End Track at F5 while confirmed keyframe F7 exists -> 409 conflict surfaced, F7 NOT deleted
  await page.getByTestId('timeline-cell-5').click();
  await page.getByRole('button', { name: 'End Track at F5' }).click();
  await expect(page.getByText('KEYFRAME_AFTER_END', { exact: false })).toBeVisible();
  await expect(page.getByTestId('timeline-cell-7')).toHaveAttribute('data-state', 'keyframe');

  // TR-08 & TR-13: Set valid End Track at F8 -> F9..F12 become outside
  await page.getByTestId('timeline-cell-8').click();
  await page.getByRole('button', { name: 'End Track at F8' }).click();
  await expect(page.getByTestId('timeline-cell-9')).toHaveAttribute('data-state', 'outside');

  // TR-09: Click QC warning on F2 -> jumps to F2 & selects Track 1 WITHOUT turning F2 into keyframe
  await page.getByRole('button', { name: 'Jump' }).click();
  await expect(page.getByText('Frame 2 / 12')).toBeVisible();
  await expect(page.getByTestId('timeline-cell-2')).toHaveAttribute('data-state', 'interpolated');
  await page.getByRole('button', { name: 'Acknowledge' }).click();
  await expect(page.getByText('acknowledged')).toBeVisible();
});
