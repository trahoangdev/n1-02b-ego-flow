import { useMemo, useState } from 'react';
import { ApiError } from '../../shared/api/client';
import {
  extractCuboidLocalPoints,
  fitLocalCuboidToEnclosedPoints,
  lidarCuboidToGlobal,
  setFrameYawPreservingTilt,
  snapLocalCuboidToGround,
} from '../../shared/geometry/transforms';
import {
  NUSCENES_CLASSES,
  type Cuboid,
  type NuScenesClass,
  type TrackSummary,
} from '../../shared/types/annotation';
import type { FrameDetail } from '../../shared/types/dataset';
import {
  clampPositiveSize,
  formatShortTrackId,
  presetSizeForClass,
  SOURCE_BADGE_LABELS,
  type ResolvedFrameCuboid,
} from './cuboid.utils';

const RAD2DEG = 180 / Math.PI;
const DEG2RAD = Math.PI / 180;

export function ObjectDetailsPanel({
  selectedItem,
  selectedTrack,
  knownKeyframeCount,
  frame,
  currentFrameIndex,
  positions,
  locked,
  mutationError,
  mutationBusy,
  onEditGeometry,
  onChangeDraftClass,
  onConfirmKeyframe,
  onDiscardDraft,
  onDeleteKeyframe,
  onSetEndFrame,
  onReloadWorkspace,
}: {
  selectedItem: ResolvedFrameCuboid | null;
  selectedTrack: TrackSummary | null;
  knownKeyframeCount: number | null;
  frame: FrameDetail | undefined;
  currentFrameIndex: number;
  positions?: Float32Array;
  locked: boolean;
  mutationError: Error | null;
  mutationBusy: boolean;
  onEditGeometry: (trackId: string, nextGlobal: Cuboid) => void;
  onChangeDraftClass: (classId: NuScenesClass) => void;
  onConfirmKeyframe: () => void;
  onDiscardDraft: () => void;
  onDeleteKeyframe: () => void;
  onSetEndFrame: (endFrame: number | null) => void;
  onReloadWorkspace: () => void;
}) {
  const [showGlobalCoords, setShowGlobalCoords] = useState(false);

  const insidePointsCount = useMemo(() => {
    if (!selectedItem || !positions || positions.length === 0) return null;
    return extractCuboidLocalPoints(positions, selectedItem.localCuboid, 0).insideCount;
  }, [positions, selectedItem]);

  if (!selectedItem && !selectedTrack) {
    return (
      <section className="panel sidebar-section" aria-label="Object details">
        <h2>Object Details</h2>
        <p className="empty-compact">
          No track selected. Select a cuboid in 3D / Track list or click <strong>+ Track</strong>.
        </p>
      </section>
    );
  }

  const isConfirmedKeyframe =
    selectedItem?.baseSource === 'keyframe' && !selectedItem.isDirtyDraft;
  const isLastRemainingKeyframe = isConfirmedKeyframe && knownKeyframeCount === 1;

  function updateLocalField(
    kind: 'x' | 'y' | 'z' | 'l' | 'w' | 'h' | 'yaw_deg',
    rawValue: number,
  ) {
    if (!selectedItem || !frame || locked || !Number.isFinite(rawValue)) return;
    const local = selectedItem.localCuboid;
    const center: [number, number, number] = [...local.center];
    const sizeLwh: [number, number, number] = [...local.size_lwh];
    let orientationWxyz = local.orientation_wxyz;

    switch (kind) {
      case 'x':
        center[0] = rawValue;
        break;
      case 'y':
        center[1] = rawValue;
        break;
      case 'z':
        center[2] = rawValue;
        break;
      case 'l':
        sizeLwh[0] = clampPositiveSize(rawValue);
        break;
      case 'w':
        sizeLwh[1] = clampPositiveSize(rawValue);
        break;
      case 'h':
        sizeLwh[2] = clampPositiveSize(rawValue);
        break;
      case 'yaw_deg':
        orientationWxyz = setFrameYawPreservingTilt(local.orientation_wxyz, rawValue * DEG2RAD);
        break;
    }

    const nextGlobal = lidarCuboidToGlobal(
      { center, size_lwh: sizeLwh, orientation_wxyz: orientationWxyz },
      frame,
    );
    onEditGeometry(selectedItem.trackId, nextGlobal);
  }

  function applyPresetDimensions(nextClassId: NuScenesClass) {
    onChangeDraftClass(nextClassId);
    if (!selectedItem || !frame || locked) return;
    const preset = presetSizeForClass(nextClassId);
    const nextGlobal = lidarCuboidToGlobal(
      {
        center: selectedItem.localCuboid.center,
        size_lwh: preset,
        orientation_wxyz: selectedItem.localCuboid.orientation_wxyz,
      },
      frame,
    );
    onEditGeometry(selectedItem.trackId, nextGlobal);
  }

  const apiErr = mutationError instanceof ApiError ? mutationError : null;
  const conflictKeyframes =
    apiErr?.details && Array.isArray(apiErr.details.keyframes)
      ? (apiErr.details.keyframes as string[])
      : null;

  return (
    <section className="panel sidebar-section" aria-label="Object details">
      <header className="section-header">
        <h2>
          Object Details{' '}
          <span>
            {formatShortTrackId(
              selectedItem?.trackId ?? selectedTrack!.id,
              selectedItem?.classId ?? selectedTrack?.class_id,
            )}
          </span>
        </h2>
        {selectedItem && (
          <span className={`badge badge-${selectedItem.source}`}>
            {SOURCE_BADGE_LABELS[selectedItem.source]}
          </span>
        )}
      </header>

      {/* Explicit distinction between selected cuboid vs confirmed keyframe (Proposal §6.3) */}
      <div className="detail-status-box">
        {selectedItem ? (
          <>
            <div>
              <strong>Status at F{currentFrameIndex}:</strong>{' '}
              {isConfirmedKeyframe
                ? 'Confirmed Keyframe (anchor)'
                : selectedItem.isDirtyDraft
                  ? `Unconfirmed Draft (from ${selectedItem.baseSource})`
                  : selectedItem.source === 'preview'
                    ? `Transient Ego-compensated Preview (from ${selectedItem.sourceFrameId ?? 'anchor'})`
                    : `Generated ${selectedItem.source} label`}
            </div>
            <div className="detail-metrics">
              {insidePointsCount !== null && (
                <span>
                  LiDAR points inside: <strong>{insidePointsCount}</strong>
                </span>
              )}
              {selectedTrack && <span>Track rev: {selectedTrack.revision}</span>}
              {selectedItem.reviewStatus && <span>Review: {selectedItem.reviewStatus}</span>}
            </div>
          </>
        ) : (
          <div>
            Track <strong>{selectedTrack?.id.slice(0, 8)}</strong> has no cuboid or eligible
            Preview at Frame {currentFrameIndex} (outside lifespan or before start_frame F
            {selectedTrack?.start_frame}).
          </div>
        )}
      </div>

      {mutationError && (
        <div
          role="alert"
          className={`status-banner ${apiErr?.isNotImplemented ? 'status-pending' : 'status-error'}`}
        >
          <div>
            <strong>
              {apiErr?.isNotImplemented
                ? `HTTP 501 · ${apiErr.task ?? 'Backend pending'}`
                : apiErr?.isConflict
                  ? `Conflict (409${apiErr.code ? ` · ${apiErr.code}` : ''})`
                  : 'Action failed'}
              :
            </strong>{' '}
            {mutationError.message}
          </div>
          {conflictKeyframes && conflictKeyframes.length > 0 && (
            <div>Conflicting anchors after end_frame: {conflictKeyframes.join(', ')}</div>
          )}
          {apiErr?.isConflict && (
            <button type="button" className="btn-ghost btn-xs" onClick={onReloadWorkspace}>
              Reload Workspace State
            </button>
          )}
        </div>
      )}

      {selectedItem && (
        <>
          <div className="detail-row">
            <label htmlFor="cuboid-class-select">Class</label>
            <select
              id="cuboid-class-select"
              aria-label="Cuboid class"
              value={selectedItem.classId}
              disabled={locked || (!selectedItem.isNewTrackDraft && Boolean(selectedTrack))}
              onChange={(e) => onChangeDraftClass(e.target.value as NuScenesClass)}
            >
              {NUSCENES_CLASSES.map((cls) => (
                <option key={cls} value={cls}>
                  {cls}
                </option>
              ))}
            </select>
            <button
              type="button"
              className="btn-ghost btn-xs"
              disabled={locked}
              title="Apply standard nuScenes LWH preset for class"
              onClick={() => applyPresetDimensions(selectedItem.classId as NuScenesClass)}
            >
              Preset LWH
            </button>
          </div>

          <div className="coord-header">
            <span>Local LiDAR Frame (meters, yaw deg)</span>
            <button
              type="button"
              className="btn-ghost btn-xs"
              onClick={() => setShowGlobalCoords((v) => !v)}
            >
              {showGlobalCoords ? 'Hide Global' : 'Show Global'}
            </button>
          </div>

          <div className="numeric-grid">
            <label>
              X (fwd)
              <input
                aria-label="Center X"
                type="number"
                step="0.05"
                disabled={locked}
                value={Number(selectedItem.localCuboid.center[0].toFixed(3))}
                onChange={(e) => updateLocalField('x', Number(e.target.value))}
              />
            </label>
            <label>
              Y (left)
              <input
                aria-label="Center Y"
                type="number"
                step="0.05"
                disabled={locked}
                value={Number(selectedItem.localCuboid.center[1].toFixed(3))}
                onChange={(e) => updateLocalField('y', Number(e.target.value))}
              />
            </label>
            <label>
              Z (up)
              <input
                aria-label="Center Z"
                type="number"
                step="0.05"
                disabled={locked}
                value={Number(selectedItem.localCuboid.center[2].toFixed(3))}
                onChange={(e) => updateLocalField('z', Number(e.target.value))}
              />
            </label>
            <label>
              L (len)
              <input
                aria-label="Size L"
                type="number"
                min="0.1"
                step="0.05"
                disabled={locked}
                value={Number(selectedItem.localCuboid.size_lwh[0].toFixed(3))}
                onChange={(e) => updateLocalField('l', Number(e.target.value))}
              />
            </label>
            <label>
              W (wid)
              <input
                aria-label="Size W"
                type="number"
                min="0.1"
                step="0.05"
                disabled={locked}
                value={Number(selectedItem.localCuboid.size_lwh[1].toFixed(3))}
                onChange={(e) => updateLocalField('w', Number(e.target.value))}
              />
            </label>
            <label>
              H (hgt)
              <input
                aria-label="Size H"
                type="number"
                min="0.1"
                step="0.05"
                disabled={locked}
                value={Number(selectedItem.localCuboid.size_lwh[2].toFixed(3))}
                onChange={(e) => updateLocalField('h', Number(e.target.value))}
              />
            </label>
          </div>

          <div className="yaw-row">
            <label htmlFor="cuboid-yaw-input">Yaw (°)</label>
            <input
              id="cuboid-yaw-input"
              aria-label="Yaw degrees"
              type="number"
              step="1"
              disabled={locked}
              value={Number((selectedItem.localCuboid.yaw_rad * RAD2DEG).toFixed(2))}
              onChange={(e) => updateLocalField('yaw_deg', Number(e.target.value))}
            />
            <button
              type="button"
              className="btn-ghost btn-xs"
              disabled={locked}
              title="Flip heading 180 degrees"
              onClick={() =>
                updateLocalField('yaw_deg', selectedItem.localCuboid.yaw_rad * RAD2DEG + 180)
              }
            >
              Flip 180°
            </button>
          </div>

          <div className="cvat-refine-row">
            <button
              type="button"
              className="btn-ghost btn-xs"
              disabled={locked || !frame}
              title="Snap bottom face (-H/2) onto local LiDAR ground plane"
              onClick={() => {
                if (!frame) return;
                const groundZ = -frame.ego_from_lidar.translation[2];
                const snapped = snapLocalCuboidToGround(selectedItem.localCuboid, groundZ, frame);
                onEditGeometry(selectedItem.trackId, snapped);
              }}
            >
              Snap Ground
            </button>
            <button
              type="button"
              className="btn-ghost btn-xs"
              disabled={
                locked ||
                !frame ||
                !positions ||
                insidePointsCount === null ||
                insidePointsCount < 3
              }
              title="Tighten cuboid bounds around currently enclosed LiDAR points (requires ≥ 3 points)"
              onClick={() => {
                if (!frame || !positions) return;
                const fitted = fitLocalCuboidToEnclosedPoints(
                  positions,
                  selectedItem.localCuboid,
                  frame,
                );
                if (fitted) onEditGeometry(selectedItem.trackId, fitted);
              }}
            >
              Fit Points
            </button>
          </div>

          {showGlobalCoords && (
            <pre className="global-readout" data-testid="global-cuboid-readout">
              {`global center: [${selectedItem.globalCuboid.center.map((n) => n.toFixed(3)).join(', ')}]\n` +
                `size_lwh:      [${selectedItem.globalCuboid.size_lwh.map((n) => n.toFixed(3)).join(', ')}]\n` +
                `quat_wxyz:     [${selectedItem.globalCuboid.orientation_wxyz.map((n) => n.toFixed(4)).join(', ')}]`}
            </pre>
          )}

          <div className="action-buttons">
            <button
              type="button"
              className="btn-primary"
              disabled={locked || mutationBusy}
              onClick={onConfirmKeyframe}
            >
              {selectedItem.isNewTrackDraft ? 'Create Track & Set Keyframe' : 'Set Keyframe (K)'}
            </button>

            {selectedItem.isDraft && (
              <button
                type="button"
                className="btn-ghost"
                disabled={mutationBusy}
                onClick={onDiscardDraft}
              >
                Discard Draft
              </button>
            )}

            {selectedItem.baseSource === 'keyframe' && !selectedItem.isNewTrackDraft && (
              <button
                type="button"
                className="btn-danger"
                disabled={locked || mutationBusy || isLastRemainingKeyframe}
                title={
                  isLastRemainingKeyframe
                    ? 'Cannot delete the sole keyframe of a track; use Delete Track instead'
                    : 'Remove this confirmed keyframe and recompute affected segment'
                }
                onClick={onDeleteKeyframe}
              >
                Delete Keyframe
              </button>
            )}
          </div>

          {isLastRemainingKeyframe && (
            <p className="hint-text">
              Sole confirmed anchor on this track: deleting the last keyframe is blocked (Invariant
              #5). Use <strong>Delete</strong> in Objects &amp; Tracks to remove the whole track.
            </p>
          )}
        </>
      )}

      {selectedTrack && (
        <div className="lifecycle-bar">
          <span>
            Lifespan: F{selectedTrack.start_frame} →{' '}
            {selectedTrack.end_frame !== null ? `F${selectedTrack.end_frame}` : 'open'}
          </span>
          <div className="inline-controls">
            <button
              type="button"
              className="btn-ghost btn-xs"
              disabled={
                mutationBusy ||
                currentFrameIndex < selectedTrack.start_frame ||
                selectedTrack.end_frame === currentFrameIndex
              }
              onClick={() => onSetEndFrame(currentFrameIndex)}
            >
              End Track at F{currentFrameIndex}
            </button>
            {selectedTrack.end_frame !== null && (
              <button
                type="button"
                className="btn-ghost btn-xs"
                disabled={mutationBusy}
                onClick={() => onSetEndFrame(null)}
              >
                Clear End
              </button>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
