import { beforeEach, describe, expect, it } from 'vitest';
import fixture from '../../../contracts/fixtures/geometry.json';
import {
  computeTrackTimelineStates,
  createDefaultGlobalCuboidAtLidar,
  resolveFrameCuboids,
  resolveFrameCuboidsSafe,
} from '../../src/features/cuboid/cuboid.utils';
import type { Annotation, Preview, TrackSummary } from '../../src/shared/types/annotation';
import type { FrameDetail } from '../../src/shared/types/dataset';
import { isValidUuid, useWorkspaceStore } from '../../src/stores/workspace.store';

const demoFrame0: FrameDetail = {
  id: 'demo-000',
  scene_id: 'demo-scene',
  frame_index: 0,
  timestamp_us: 0,
  lidar_sample_data_id: 'lidar-0',
  global_from_ego: { translation: [0, 0, 0], rotation_wxyz: [1, 0, 0, 0] },
  ego_from_lidar: { translation: [0, 0, 1.5], rotation_wxyz: [1, 0, 0, 0] },
  pointcloud_url: '/api/v1/frames/demo-000/pointcloud',
  cameras: [],
};

describe('T03 track timeline, preview resolution, and draft navigation guard', () => {
  beforeEach(() => {
    useWorkspaceStore.getState().selectScene('demo-scene');
    useWorkspaceStore.getState().discardDraft();
    useWorkspaceStore.getState().selectTrack(null);
  });

  it('computes bounded interpolation/extrapolation timeline cells matching geometry.json segments', () => {
    for (const seg of fixture.segments) {
      const cells = computeTrackTimelineStates(13, {
        start_frame: seg.anchors[0],
        end_frame: null,
        keyframe_indices: seg.anchors,
      });
      const interp = cells
        .map((s, idx) => (s === 'interpolated' ? idx : -1))
        .filter((i) => i >= 0);
      const extrap = cells
        .map((s, idx) => (s === 'extrapolated' ? idx : -1))
        .filter((i) => i >= 0);
      expect(interp).toEqual(seg.interpolated);
      expect(extrap).toEqual(seg.extrapolated);
      // Unlabeled frames in lifespan are never labeled as preview on the timeline
      expect(cells).not.toContain('preview');
    }

    // TR-08 & TR-13: end_frame=6 clamps extrapolation to F5,F6 and marks F7..F12 outside
    const clamped = computeTrackTimelineStates(13, {
      start_frame: 2,
      end_frame: 6,
      keyframe_indices: [2, 4],
    });
    expect(clamped[0]).toBe('outside');
    expect(clamped[1]).toBe('outside');
    expect(clamped[2]).toBe('keyframe');
    expect(clamped[3]).toBe('interpolated');
    expect(clamped[4]).toBe('keyframe');
    expect(clamped[5]).toBe('extrapolated');
    expect(clamped[6]).toBe('extrapolated');
    expect(clamped[7]).toBe('outside');
  });

  it('prefers official annotations over Previews and renders all eligible tracks regardless of selection', () => {
    const cuboidA = createDefaultGlobalCuboidAtLidar(demoFrame0, 'car', [12, 0, -0.7]);
    const cuboidB = createDefaultGlobalCuboidAtLidar(demoFrame0, 'truck', [20, 3, -0.1]);

    const officialA: Annotation = {
      id: 'ann-1',
      track_id: 'track-1',
      frame_id: 'demo-000',
      source: 'keyframe',
      cuboid: cuboidA,
      review_status: 'pending',
      revision: 1,
    };
    const duplicatePreviewA: Preview = {
      track_id: 'track-1',
      target_frame_id: 'demo-000',
      source_frame_id: 'demo-000',
      source: 'preview',
      cuboid: cuboidB,
    };
    const previewB: Preview = {
      track_id: 'track-2',
      target_frame_id: 'demo-000',
      source_frame_id: 'demo-000',
      source: 'preview',
      cuboid: cuboidB,
    };
    const tracks: TrackSummary[] = [
      { id: 'track-1', workspace_id: 'w', scene_id: 'demo-scene', class_id: 'car', start_frame: 0, end_frame: null, revision: 1 },
      { id: 'track-2', workspace_id: 'w', scene_id: 'demo-scene', class_id: 'truck', start_frame: 0, end_frame: null, revision: 1 },
    ];

    const resolved = resolveFrameCuboids(
      demoFrame0,
      [duplicatePreviewA, officialA, previewB],
      tracks,
      null,
    );
    expect(resolved).toHaveLength(2);
    expect(resolved.find((c) => c.trackId === 'track-1')?.source).toBe('keyframe');
    expect(resolved.find((c) => c.trackId === 'track-2')?.source).toBe('preview');
  });

  it('guards dirty draft on frame navigation and never auto-saves', () => {
    const store = useWorkspaceStore.getState();
    expect(isValidUuid(store.workspaceId)).toBe(true);

    const cuboid = createDefaultGlobalCuboidAtLidar(demoFrame0, 'car');
    const draftId = store.startNewTrackDraft({ frameId: 'demo-000', cuboid, classId: 'car' });
    expect(useWorkspaceStore.getState().selectedTrackId).toBe(draftId);
    expect(useWorkspaceStore.getState().draft?.dirty).toBe(true);

    // Attempting to navigate with dirty draft pauses for user confirmation instead of jumping or saving
    useWorkspaceStore.getState().requestFrameChange(4, 13);
    expect(useWorkspaceStore.getState().frameIndex).toBe(0);
    expect(useWorkspaceStore.getState().pendingNavigationFrame).toBe(4);

    // Cancel keeps user on F0 with draft intact
    useWorkspaceStore.getState().cancelPendingNavigation();
    expect(useWorkspaceStore.getState().frameIndex).toBe(0);
    expect(useWorkspaceStore.getState().draft?.track_id).toBe(draftId);

    // Confirming discard drops unconfirmed draft and navigates to F4
    useWorkspaceStore.getState().requestFrameChange(4, 13);
    useWorkspaceStore.getState().confirmDiscardAndNavigate();
    expect(useWorkspaceStore.getState().frameIndex).toBe(4);
    expect(useWorkspaceStore.getState().draft).toBeNull();
  });

  it('captures corrupted pose metadata cleanly instead of throwing or copying stale LiDAR coords', () => {
    const brokenFrame: FrameDetail = {
      ...demoFrame0,
      global_from_ego: { translation: [0, 0, 0], rotation_wxyz: [0, 0, 0, 0] },
    };
    const cuboid = createDefaultGlobalCuboidAtLidar(demoFrame0, 'car');
    const preview: Preview = {
      track_id: 'track-1',
      target_frame_id: 'demo-000',
      source_frame_id: 'demo-000',
      source: 'preview',
      cuboid,
    };
    const res = resolveFrameCuboidsSafe(brokenFrame, [preview], [], null);
    expect(res.cuboids).toEqual([]);
    expect(res.metadataError).toMatch(/Invalid or missing frame ego\/LiDAR pose metadata/);
  });

  it('supports CVAT Undo/Redo draft history and bulk hide/lock controls', () => {
    const store = useWorkspaceStore.getState();
    const c0 = createDefaultGlobalCuboidAtLidar(demoFrame0, 'car', [10, 0, -0.7]);
    const c1 = createDefaultGlobalCuboidAtLidar(demoFrame0, 'car', [15, 2, -0.7]);

    store.startNewTrackDraft({ frameId: 'demo-000', cuboid: c0, classId: 'car' });
    useWorkspaceStore.getState().updateDraftCuboid(c1);
    expect(useWorkspaceStore.getState().draftUndoStack).toHaveLength(1);
    expect(useWorkspaceStore.getState().draft?.cuboid.center[0]).toBeCloseTo(15, 5);

    useWorkspaceStore.getState().undoDraft();
    expect(useWorkspaceStore.getState().draft?.cuboid.center[0]).toBeCloseTo(10, 5);
    expect(useWorkspaceStore.getState().draftRedoStack).toHaveLength(1);

    useWorkspaceStore.getState().redoDraft();
    expect(useWorkspaceStore.getState().draft?.cuboid.center[0]).toBeCloseTo(15, 5);

    // Bulk hide & lock
    useWorkspaceStore.getState().setAllTracksHidden(['t1', 't2'], true);
    expect(useWorkspaceStore.getState().hiddenTrackIds).toEqual({ t1: true, t2: true });
    useWorkspaceStore.getState().setAllTracksLocked(['t1', 't2'], true);
    expect(useWorkspaceStore.getState().lockedTrackIds).toEqual({ t1: true, t2: true });
  });
});
