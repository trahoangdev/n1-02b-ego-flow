import { beforeEach, describe, expect, it } from 'vitest';
import { isOpenWarning, jumpIndex, reconcileWarnings } from '../../src/features/qc/warnings';
import type { Annotation, QcWarning, TrackSummary } from '../../src/shared/types/annotation';
import { useWorkspaceStore } from '../../src/stores/workspace.store';

const frame = { id: 'f2', frame_index: 2, scene_id: 's', timestamp_us: 2 };
const track: TrackSummary = {
  id: 'car', scene_id: 's', workspace_id: 'w', class_id: 'car',
  start_frame: 1, end_frame: 2, revision: 10,
};
const warning: QcWarning = {
  id: 'w1', track_id: 'car', frame_id: 'f2', annotation_id: 'a', annotation_revision: 3,
  point_count: 2, reason: 'Low point count', status: 'unread',
};
const annotation: Annotation = {
  id: 'a', track_id: 'car', frame_id: 'f2', revision: 3, source: 'interpolated',
  review_status: 'pending',
  cuboid: { coordinate_system: 'global', center: [0, 0, 1], size_lwh: [4, 2, 1], orientation_wxyz: [1, 0, 0, 0] },
};

describe('T06b · QC queue', () => {
  it('counts only warnings that still need review', () => {
    expect(['unread', 'acknowledged', 'resolved', 'obsolete'].filter((status) =>
      isOpenWarning({ ...warning, status: status as QcWarning['status'] }),
    )).toEqual(['unread', 'acknowledged']);
  });

  it('uses the official annotation ID and revision, ignoring track revision and unloaded frames', () => {
    expect(reconcileWarnings([warning], 'f2', [annotation])).toEqual([warning]);
    expect(reconcileWarnings([warning], 'f2')).toEqual([warning]);
    expect(reconcileWarnings([warning], 'f1', [])).toEqual([warning]);
    for (const items of [[], [{ ...annotation, id: 'new' }], [{ ...annotation, revision: 4 }]]) {
      expect(reconcileWarnings([warning], 'f2', items)[0].status).toBe('obsolete');
    }
    expect(reconcileWarnings([warning], 'f2', [{
      source: 'preview', track_id: 'car', target_frame_id: 'f2', source_frame_id: 'f1',
      cuboid: annotation.cuboid,
    }])[0].status).toBe('obsolete');
    expect(reconcileWarnings([{ ...warning, annotation_id: null }])[0].status).toBe('obsolete');
  });

  it('rejects obsolete, missing, cross-scene and outside targets', () => {
    expect(jumpIndex(warning, frame, track)).toBe(2);
    expect(jumpIndex({ ...warning, status: 'obsolete' }, frame, track)).toBeNull();
    expect(jumpIndex(warning, undefined, track)).toBeNull();
    expect(jumpIndex(warning, frame, undefined)).toBeNull();
    expect(jumpIndex(warning, frame, { ...track, scene_id: 'other' })).toBeNull();
    expect(jumpIndex(warning, frame, { ...track, end_frame: 1 })).toBeNull();
  });
});

describe('TR-09 · atomic selection', () => {
  const state = useWorkspaceStore.getState;
  beforeEach(() => {
    useWorkspaceStore.setState(useWorkspaceStore.getInitialState());
    state().selectScene('s');
    state().selectTrack('old');
    state().toggleTrackHidden('car');
  });

  it('pauses playback, reveals the target and preserves locks', () => {
    state().toggleTrackLocked('car');
    state().setIsPlaying(true);
    state().requestQcJump(2, 'car', 'w1');
    expect(state()).toMatchObject({
      frameIndex: 2, selectedTrackId: 'car', isPlaying: false, draft: null,
      hiddenTrackIds: { car: false }, lockedTrackIds: { car: true },
    });
  });

  it.each([0, 2])('holds both coordinates until discard is confirmed at F%i', (index) => {
    state().startEditDraft({ trackId: 'old', classId: 'car', cuboid: annotation.cuboid,
      frameId: 'f0', baseSource: 'keyframe', dirty: true });
    const draft = state().draft;
    state().requestQcJump(index, 'car', 'w1');
    state().cancelPendingNavigation();
    expect(state().draft).toBe(draft);
    expect(state()).toMatchObject({ selectedTrackId: 'old', frameIndex: 0, hiddenTrackIds: { car: true } });
    state().requestQcJump(index, 'car', 'w1');
    state().confirmDiscardAndNavigate();
    expect(state()).toMatchObject({ selectedTrackId: 'car', frameIndex: index, draft: null, pendingQc: null });
  });

  it('drops a pending QC target on workspace change', () => {
    state().startNewTrackDraft({ frameId: 'f0', cuboid: annotation.cuboid });
    state().requestQcJump(2, 'car', 'w1');
    state().setWorkspaceId('other');
    state().confirmDiscardAndNavigate();
    expect(state()).toMatchObject({ selectedTrackId: null, frameIndex: 0, pendingQc: null });
  });
});
