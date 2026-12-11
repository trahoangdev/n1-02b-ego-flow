import { describe, expect, it } from 'vitest';
import { decodePositions } from '../../src/shared/geometry/pointcloud';
import { toXyzw, fromXyzw } from '../../src/shared/geometry/quaternion';
import { useWorkspaceStore } from '../../src/stores/workspace.store';

describe('wire format', () => {
  it('decodes XYZ from XYZI little endian', () => {
    const b = new ArrayBuffer(16); const v = new DataView(b);
    [1, -2, 3, 0.5].forEach((x, i) => v.setFloat32(i * 4, x, true));
    expect(Array.from(decodePositions(b))).toEqual([1, -2, 3]);
    expect(() => decodePositions(new ArrayBuffer(3))).toThrow();
  });
  it('converts quaternion order without changing rotation', () => {
    expect(fromXyzw(toXyzw([1, 0, 0, 0]))).toEqual([1, 0, 0, 0]);
  });
  it('keeps selected track when moving frames in same scene', () => {
    const store = useWorkspaceStore.getState();
    store.selectScene('scene-a'); store.selectTrack('track-a'); store.goToFrame(4);
    expect(useWorkspaceStore.getState().selectedTrackId).toBe('track-a');
    store.selectScene('scene-b'); expect(useWorkspaceStore.getState().selectedTrackId).toBeNull();
  });
});
