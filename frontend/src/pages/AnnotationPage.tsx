import { useCallback, useEffect, useMemo, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import {
  useConfirmKeyframe,
  useCreateTrack,
  useDeleteKeyframe,
  useDeleteTrack,
  useExportWorkspace,
  useFrameAnnotations,
  useTrackKeyframes,
  useUpdateTrack,
  useWorkspaceTracks,
  useWorkspaceWarnings,
} from '../features/annotations/annotations.api';
import { CameraPanel, type CameraDraft } from '../features/camera/CameraPanel';
import { ControlsSidebar } from '../features/cuboid/ControlsSidebar';
import {
  createDefaultGlobalCuboidAtLidar,
  presetSizeForClass,
  resolveFrameCuboidsSafe,
} from '../features/cuboid/cuboid.utils';
import { ObjectDetailsPanel } from '../features/cuboid/ObjectDetailsPanel';
import {
  useFrame,
  useFrames,
  useHealth,
  usePointCloud,
  useScenes,
} from '../features/dataset/dataset.api';
import { reconcileWarnings, jumpIndex } from '../features/qc/warnings';
import { QcNotificationsPanel } from '../features/qc/QcNotificationsPanel';
import { FrameNavigator } from '../features/timeline/FrameNavigator';
import { TrackManagerPanel } from '../features/tracks/TrackManagerPanel';
import { OrthographicViews } from '../features/viewer/OrthographicViews';
import { PerspectiveView } from '../features/viewer/PerspectiveView';
import { AppearancePanel } from '../features/workspace/AppearancePanel';
import { ShortcutsModal, StatisticsModal } from '../features/workspace/WorkspaceModals';
import { ApiError } from '../shared/api/client';
import { decodePointCloud } from '../shared/geometry/pointcloud';
import { lidarCuboidToGlobal } from '../shared/geometry/transforms';
import type {
  Cuboid,
  FrameCuboidItem,
  NuScenesClass,
  TrackSummary,
  WorkspaceDraft,
} from '../shared/types/annotation';
import type { Vec3 } from '../shared/types/dataset';
import { isValidUuid, useWorkspaceStore } from '../stores/workspace.store';

export function AnnotationPage({
  cuboids: externalCuboids,
  draft: externalDraft,
}: {
  cuboids?: readonly FrameCuboidItem[];
  draft?: CameraDraft | null;
} = {}) {
  const queryClient = useQueryClient();
  const {
    sceneId,
    workspaceId,
    frameIndex,
    selectedTrackId,
    activeTool,
    defaultClassId,
    pointSize,
    pointColorMode,
    colorBy,
    shapeOpacity,
    selectedShapeOpacity,
    outlinedBorders,
    orientationAxes,
    focusedObjectPadding,
    showCameraFrustums,
    showLabels,
    wireframeOnly,
    hiddenTrackIds,
    lockedTrackIds,
    pinnedTrackIds,
    tracksOrdering,
    frameStep,
    playbackFps,
    isPlaying,
    draft: storeDraft,
    draftUndoStack,
    draftRedoStack,
    pendingNavigationFrame,
    pendingQc,
    requestQcJump,
    focusNonce,
    resetCameraNonce,
    cameraPresetRequest,
    selectScene,
    setWorkspaceId,
    requestFrameChange,
    confirmDiscardAndNavigate,
    cancelPendingNavigation,
    selectTrack,
    setActiveTool,
    setDefaultClassId,
    setPointSize,
    setPointColorMode,
    setColorBy,
    setShapeOpacity,
    setSelectedShapeOpacity,
    toggleOutlinedBorders,
    setOrientationAxisVisible,
    setFocusedObjectPadding,
    toggleShowCameraFrustums,
    toggleShowLabels,
    toggleWireframeOnly,
    toggleTrackHidden,
    toggleTrackLocked,
    toggleTrackPinned,
    setAllTracksHidden,
    setAllTracksLocked,
    setTracksOrdering,
    setFrameStep,
    setPlaybackFps,
    setIsPlaying,
    togglePlaying,
    requestFocusSelected,
    requestResetCamera,
    requestCameraPreset,
    startNewTrackDraft,
    startEditDraft,
    updateDraftCuboid,
    undoDraft,
    redoDraft,
    discardDraft,
  } = useWorkspaceStore();

  const [workspaceInput, setWorkspaceInput] = useState(workspaceId);
  const [actionError, setActionError] = useState<Error | null>(null);
  const [exportMessage, setExportMessage] = useState<string | null>(null);
  const [activeModal, setActiveModal] = useState<'shortcuts' | 'stats' | null>(null);

  useEffect(() => {
    setWorkspaceInput(workspaceId);
  }, [workspaceId]);

  const health = useHealth();
  const scenes = useScenes();
  useEffect(() => {
    if (!sceneId && scenes.data?.[0]) selectScene(scenes.data[0].id);
  }, [sceneId, scenes.data, selectScene]);

  const frames = useFrames(sceneId);
  const frameCount = frames.data?.length ?? 0;
  const currentSummary = frames.data?.[frameIndex];
  const frame = useFrame(currentSummary?.id);
  const points = usePointCloud(frame.data);

  // CVAT Player sequence playback timer (pauses automatically at end of scene or if dirty draft exists)
  useEffect(() => {
    if (!isPlaying || frameCount <= 1) return;
    if (frameIndex >= frameCount - 1) {
      setIsPlaying(false);
      return;
    }
    const timer = window.setTimeout(
      () => {
        requestFrameChange(frameIndex + 1, frameCount);
      },
      Math.max(80, Math.round(1000 / playbackFps)),
    );
    return () => window.clearTimeout(timer);
  }, [frameCount, frameIndex, isPlaying, playbackFps, requestFrameChange, setIsPlaying]);

  // Decode binary XYZI into shared Float32Arrays once per frame (never React per-point state).
  const decodedCloud = useMemo(() => {
    if (!points.data || points.data.byteLength === 0) return undefined;
    try {
      return decodePointCloud(points.data);
    } catch {
      return undefined;
    }
  }, [points.data]);

  const decodedPositions = decodedCloud?.positions;
  const decodedIntensities = decodedCloud?.intensities;

  const tracksQuery = useWorkspaceTracks(workspaceId, sceneId);
  const frameAnnotationsQuery = useFrameAnnotations(workspaceId, sceneId, frame.data?.id);
  const selectedTrackKeyframesQuery = useTrackKeyframes(selectedTrackId);
  const warningsQuery = useWorkspaceWarnings(workspaceId, sceneId);

  const createTrack = useCreateTrack(workspaceId, sceneId);
  const confirmKeyframe = useConfirmKeyframe(workspaceId, sceneId);
  const deleteKeyframe = useDeleteKeyframe(workspaceId, sceneId);
  const updateTrack = useUpdateTrack(workspaceId, sceneId);
  const deleteTrack = useDeleteTrack(workspaceId, sceneId);
  const exportWorkspace = useExportWorkspace(workspaceId);

  const effectiveDraft: WorkspaceDraft | null = useMemo(() => {
    if (externalDraft) {
      return {
        frame_id: externalDraft.frame_id,
        track_id: externalDraft.track_id,
        class_id: 'car',
        cuboid: externalDraft.cuboid,
        is_new_track: false,
        dirty: true,
        base_source: 'keyframe',
      };
    }
    return storeDraft;
  }, [externalDraft, storeDraft]);

  const serverFrameItems = externalCuboids ?? frameAnnotationsQuery.data ?? [];
  const tracks = tracksQuery.data ?? [];

  const { cuboids: resolvedCuboids, metadataError } = useMemo(
    () => resolveFrameCuboidsSafe(frame.data, serverFrameItems, tracks, effectiveDraft),
    [effectiveDraft, frame.data, serverFrameItems, tracks],
  );

  // Filter visible items for 6-RGB CameraPanel so eye toggle hides consistently across 3D and 2D
  const visibleCameraCuboids = useMemo(
    () => serverFrameItems.filter((item) => !hiddenTrackIds[item.track_id]),
    [hiddenTrackIds, serverFrameItems],
  );

  const visibleCameraDraft: CameraDraft | null = useMemo(() => {
    if (!effectiveDraft || hiddenTrackIds[effectiveDraft.track_id]) return null;
    return {
      frame_id: effectiveDraft.frame_id,
      track_id: effectiveDraft.track_id,
      cuboid: effectiveDraft.cuboid,
    };
  }, [effectiveDraft, hiddenTrackIds]);

  const selectedItem = useMemo(
    () => resolvedCuboids.find((c) => c.trackId === selectedTrackId) ?? null,
    [resolvedCuboids, selectedTrackId],
  );

  const selectedTrack = useMemo(
    () => tracks.find((t) => t.id === selectedTrackId) ?? null,
    [selectedTrackId, tracks],
  );

  const knownKeyframeCount = useMemo((): number | null => {
    if (selectedTrackKeyframesQuery.data) return selectedTrackKeyframesQuery.data.length;
    if (selectedTrack?.keyframe_indices) return selectedTrack.keyframe_indices.length;
    if (selectedTrack?.keyframe_frame_ids) return selectedTrack.keyframe_frame_ids.length;
    return null;
  }, [
    selectedTrack?.keyframe_frame_ids,
    selectedTrack?.keyframe_indices,
    selectedTrackKeyframesQuery.data,
  ]);

  const handleQuickSpawnBox = useCallback(() => {
    if (!frame.data) return;
    setActionError(null);
    try {
      const cuboid = createDefaultGlobalCuboidAtLidar(frame.data, defaultClassId);
      startNewTrackDraft({ frameId: frame.data.id, cuboid, classId: defaultClassId });
    } catch (err) {
      setActionError(
        err instanceof Error ? err : new Error('Invalid frame ego/LiDAR pose metadata'),
      );
    }
  }, [defaultClassId, frame.data, startNewTrackDraft]);

  const handleEditGeometry = useCallback(
    (trackId: string, nextGlobal: Cuboid) => {
      if (!frame.data || lockedTrackIds[trackId]) return;
      setActionError(null);
      if (storeDraft && storeDraft.frame_id === frame.data.id && storeDraft.track_id === trackId) {
        updateDraftCuboid(nextGlobal);
        return;
      }
      const existing = resolvedCuboids.find((c) => c.trackId === trackId);
      const baseSource =
        existing && existing.baseSource !== 'new' ? existing.baseSource : 'keyframe';
      startEditDraft({
        frameId: frame.data.id,
        trackId,
        classId: existing?.classId ?? defaultClassId,
        cuboid: nextGlobal,
        baseSource,
        dirty: true,
      });
    },
    [
      defaultClassId,
      frame.data,
      lockedTrackIds,
      resolvedCuboids,
      startEditDraft,
      storeDraft,
      updateDraftCuboid,
    ],
  );

  const spawnAt3DPoint = useCallback(
    (lidarPoint: Vec3, source: 'point' | 'ground') => {
      if (!frame.data) return;
      const [, , presetH] = presetSizeForClass(defaultClassId);
      const z = source === 'ground' ? lidarPoint[2] + presetH / 2 : lidarPoint[2];
      const cuboid = createDefaultGlobalCuboidAtLidar(frame.data, defaultClassId, [
        lidarPoint[0],
        lidarPoint[1],
        z,
      ]);
      startNewTrackDraft({ frameId: frame.data.id, cuboid, classId: defaultClassId });
    },
    [defaultClassId, frame.data, startNewTrackDraft],
  );

  const handlePick3DPoint = useCallback(
    (lidarPoint: Vec3, source: 'point' | 'ground') => {
      if (!frame.data) return;
      setActionError(null);
      try {
        if (activeTool === 'draw') {
          spawnAt3DPoint(lidarPoint, source);
          return;
        }
        if (activeTool === 'recenter' && selectedItem && !lockedTrackIds[selectedItem.trackId]) {
          const nextZ =
            source === 'ground'
              ? lidarPoint[2] + selectedItem.localCuboid.size_lwh[2] / 2
              : lidarPoint[2];
          const nextGlobal = lidarCuboidToGlobal(
            {
              center: [lidarPoint[0], lidarPoint[1], nextZ],
              size_lwh: selectedItem.localCuboid.size_lwh,
              orientation_wxyz: selectedItem.localCuboid.orientation_wxyz,
            },
            frame.data,
          );
          handleEditGeometry(selectedItem.trackId, nextGlobal);
          setActiveTool('translate');
        }
      } catch (err) {
        setActionError(
          err instanceof Error ? err : new Error('Invalid frame ego/LiDAR pose metadata'),
        );
      }
    },
    [
      activeTool,
      frame.data,
      handleEditGeometry,
      lockedTrackIds,
      selectedItem,
      setActiveTool,
      spawnAt3DPoint,
    ],
  );

  // CVAT MouseInteraction.DOUBLE_CLICK: double-click anywhere in 3D canvas while in Draw/Cursor spawns box
  const handleDoubleClick3DPoint = useCallback(
    (lidarPoint: Vec3, source: 'point' | 'ground') => {
      if (!frame.data) return;
      if (activeTool !== 'draw' && activeTool !== 'select') return;
      setActionError(null);
      try {
        spawnAt3DPoint(lidarPoint, source);
      } catch (err) {
        setActionError(
          err instanceof Error ? err : new Error('Invalid frame ego/LiDAR pose metadata'),
        );
      }
    },
    [activeTool, frame.data, spawnAt3DPoint],
  );

  const handleCycleTrack = useCallback(
    (direction: 1 | -1) => {
      const candidateIds = [
        ...new Set([...tracks.map((t) => t.id), ...resolvedCuboids.map((c) => c.trackId)]),
      ];
      if (candidateIds.length === 0) return;
      const curIdx = selectedTrackId ? candidateIds.indexOf(selectedTrackId) : -1;
      const nextIdx =
        curIdx < 0
          ? 0
          : (curIdx + direction + candidateIds.length) % candidateIds.length;
      selectTrack(candidateIds[nextIdx]);
    },
    [resolvedCuboids, selectTrack, selectedTrackId, tracks],
  );

  const handleConfirmKeyframe = useCallback(async () => {
    if (!frame.data || !selectedItem) return;
    setActionError(null);
    try {
      if (selectedItem.isNewTrackDraft) {
        const created = await createTrack.mutateAsync({
          workspace_id: workspaceId,
          frame_id: frame.data.id,
          class_id: selectedItem.classId,
          cuboid: selectedItem.globalCuboid,
        });
        discardDraft();
        selectTrack(created.id);
      } else {
        await confirmKeyframe.mutateAsync({
          trackId: selectedItem.trackId,
          frameId: frame.data.id,
          payload: {
            cuboid: selectedItem.globalCuboid,
            expected_track_revision: selectedTrack?.revision ?? 1,
          },
        });
        discardDraft();
      }
    } catch (err) {
      setActionError(err instanceof Error ? err : new Error('Failed to confirm keyframe'));
    }
  }, [
    confirmKeyframe,
    createTrack,
    discardDraft,
    frame.data,
    selectTrack,
    selectedItem,
    selectedTrack?.revision,
    workspaceId,
  ]);

  const handleDeleteKeyframe = useCallback(async () => {
    if (!frame.data || !selectedItem || selectedItem.isNewTrackDraft) return;
    setActionError(null);
    try {
      await deleteKeyframe.mutateAsync({
        trackId: selectedItem.trackId,
        frameId: frame.data.id,
        expectedTrackRevision: selectedTrack?.revision ?? 1,
      });
      discardDraft();
    } catch (err) {
      setActionError(err instanceof Error ? err : new Error('Failed to delete keyframe'));
    }
  }, [deleteKeyframe, discardDraft, frame.data, selectedItem, selectedTrack?.revision]);

  const handleSetEndFrame = useCallback(
    async (endFrame: number | null) => {
      if (!selectedTrack) return;
      setActionError(null);
      try {
        await updateTrack.mutateAsync({
          trackId: selectedTrack.id,
          payload: {
            end_frame: endFrame,
            expected_track_revision: selectedTrack.revision,
          },
        });
      } catch (err) {
        setActionError(err instanceof Error ? err : new Error('Failed to update track end_frame'));
      }
    },
    [selectedTrack, updateTrack],
  );

  const handleDeleteTrack = useCallback(
    async (track: TrackSummary) => {
      setActionError(null);
      try {
        await deleteTrack.mutateAsync({
          trackId: track.id,
          expectedTrackRevision: track.revision,
        });
        if (selectedTrackId === track.id) {
          discardDraft();
          selectTrack(null);
        }
      } catch (err) {
        setActionError(err instanceof Error ? err : new Error('Failed to delete track'));
      }
    },
    [deleteTrack, discardDraft, selectTrack, selectedTrackId],
  );

  const warnings = useMemo(
    () => reconcileWarnings(
      warningsQuery.data ?? [],
      frame.data?.id,
      frameAnnotationsQuery.isSuccess && frameAnnotationsQuery.dataUpdatedAt >= warningsQuery.dataUpdatedAt
        ? frameAnnotationsQuery.data : undefined,
    ),
    [warningsQuery.data, warningsQuery.dataUpdatedAt, frame.data?.id, frameAnnotationsQuery.data,
      frameAnnotationsQuery.isSuccess, frameAnnotationsQuery.dataUpdatedAt],
  );

  // Keep retired rows out of the timeline after leaving this frame. The next GET
  // remains authoritative. Never let older frame data override a newer QC response.
  useEffect(() => {
    const previous = warningsQuery.data;
    if (!previous || !warnings.some((row, index) => row !== previous[index])) return;
    queryClient.setQueryData<typeof previous>(['warnings', workspaceId, sceneId],
      (rows) => rows === previous ? warnings : rows);
  }, [queryClient, sceneId, workspaceId, warnings, warningsQuery.data]);

  // A refresh can retire a warning while the draft confirmation is open.
  const qcTargetExpired = pendingQc !== null && (
    warningsQuery.isError || !warnings.some((warning) =>
      warning.id === pendingQc.warningId && warning.track_id === pendingQc.trackId &&
      jumpIndex(warning, frames.data?.[pendingNavigationFrame ?? -1],
        tracks.find((track) => track.id === warning.track_id)) !== null,
    )
  );

  const handleReloadWorkspace = useCallback(() => {
    setActionError(null);
    void queryClient.invalidateQueries({ queryKey: ['tracks', workspaceId, sceneId] });
    void queryClient.invalidateQueries({ queryKey: ['frame-annotations', workspaceId, sceneId] });
    void queryClient.invalidateQueries({ queryKey: ['warnings', workspaceId, sceneId] });
    if (selectedTrackId) {
      void queryClient.invalidateQueries({ queryKey: ['keyframes', selectedTrackId] });
    }
  }, [queryClient, sceneId, selectedTrackId, workspaceId]);

  const handleExport = useCallback(async () => {
    setExportMessage(null);
    try {
      const result = await exportWorkspace.mutateAsync();
      const blob = new Blob([JSON.stringify(result, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `egoflow-export-${sceneId ?? 'scene'}.json`;
      a.click();
      URL.revokeObjectURL(url);
      setExportMessage('Official annotations exported (Previews excluded).');
    } catch (err) {
      if (err instanceof ApiError && err.isNotImplemented) {
        setExportMessage(`Export pending backend (${err.task ?? 'T07'} · HTTP 501).`);
      } else {
        setExportMessage(err instanceof Error ? err.message : 'Export failed');
      }
    }
  }, [exportWorkspace, sceneId]);

  const datasetError =
    health.error || scenes.error || frames.error || frame.error || points.error;
  const frameAnnPending =
    frameAnnotationsQuery.error instanceof ApiError &&
    frameAnnotationsQuery.error.isNotImplemented;
  const frameAnnError =
    !externalCuboids && frameAnnotationsQuery.error && !frameAnnPending
      ? frameAnnotationsQuery.error
      : null;

  const mutationBusy =
    createTrack.isPending ||
    confirmKeyframe.isPending ||
    deleteKeyframe.isPending ||
    updateTrack.isPending ||
    deleteTrack.isPending;

  const pointCount = points.data ? points.data.byteLength / 16 : 0;

  return (
    <div className="workspace cvat-workspace">
      <header className="topbar">
        <div className="topbar-left">
          <strong className="brand">EgoFlow</strong>
          <span className="tag">3D Workspace · CVAT Track Mode</span>
          <label className="topbar-field">
            Scene
            <select
              aria-label="Scene"
              value={sceneId ?? ''}
              onChange={(e) => selectScene(e.target.value)}
            >
              <option value="" disabled>
                Select scene
              </option>
              {scenes.data?.map((scene) => (
                <option key={scene.id} value={scene.id}>
                  {scene.name} ({scene.frame_count})
                </option>
              ))}
            </select>
          </label>
          <label className="topbar-field">
            Workspace UUID
            <input
              aria-label="Workspace UUID"
              className={`workspace-uuid-input${isValidUuid(workspaceInput) ? '' : ' is-invalid'}`}
              value={workspaceInput}
              onChange={(e) => {
                const next = e.target.value.trim();
                setWorkspaceInput(next);
                if (isValidUuid(next)) setWorkspaceId(next);
              }}
            />
          </label>
        </div>

        <div className="topbar-right">
          {/* CVAT LeftGroup Undo / Redo draft stack */}
          <button
            type="button"
            className="btn-ghost btn-xs"
            title="Undo local draft geometry edit (Ctrl+Z)"
            disabled={draftUndoStack.length === 0}
            onClick={undoDraft}
          >
            ↶ Undo{draftUndoStack.length > 0 ? ` (${draftUndoStack.length})` : ''}
          </button>
          <button
            type="button"
            className="btn-ghost btn-xs"
            title="Redo local draft geometry edit (Ctrl+Y)"
            disabled={draftRedoStack.length === 0}
            onClick={redoDraft}
          >
            ↷ Redo{draftRedoStack.length > 0 ? ` (${draftRedoStack.length})` : ''}
          </button>
          <button
            type="button"
            className="btn-ghost btn-xs"
            title="Workspace statistics"
            onClick={() => setActiveModal((m) => (m === 'stats' ? null : 'stats'))}
          >
            Stats
          </button>
          <button
            type="button"
            className="btn-ghost btn-xs"
            title="Keyboard shortcuts (?)"
            onClick={() => setActiveModal((m) => (m === 'shortcuts' ? null : 'shortcuts'))}
          >
            Shortcuts ?
          </button>
          <button type="button" className="btn-ghost btn-xs" onClick={handleReloadWorkspace}>
            Reload
          </button>
          <button
            type="button"
            className="btn-ghost btn-xs"
            disabled={exportWorkspace.isPending}
            onClick={handleExport}
          >
            Export JSON
          </button>
          <span className="tag">
            {health.data ? `API online · ${health.data.dataset_mode}` : 'API not connected'}
          </span>
        </div>
      </header>

      {pendingNavigationFrame !== null && (
        <div role="alert" className="draft-guard-banner" data-testid="draft-navigation-guard">
          <span>
            Unconfirmed cuboid draft on <strong>Frame {frameIndex}</strong>. Navigating frames
            never auto-saves keyframes.
          </span>
          <div className="inline-controls">
            {qcTargetExpired ? <span>QC target unavailable. Your draft is unchanged.</span> : (
              <button type="button" className="btn-danger btn-xs" onClick={confirmDiscardAndNavigate}>
                Discard Draft &amp; Go to Frame {pendingNavigationFrame}
              </button>
            )}
            <button type="button" className="btn-ghost btn-xs" onClick={cancelPendingNavigation}>
              Stay on Frame {frameIndex}
            </button>
          </div>
        </div>
      )}

      {exportMessage && (
        <aside className="notice" role="status">
          {exportMessage}
        </aside>
      )}

      {datasetError && (
        <div role="alert" className="error">
          {datasetError.message}. Check backend and dataset configuration.
        </div>
      )}
      {metadataError && (
        <div role="alert" className="error" data-testid="metadata-error-alert">
          Metadata error: {metadataError}
        </div>
      )}
      {frameAnnError && (
        <div role="alert" className="error">
          Frame annotations error: {frameAnnError.message}
        </div>
      )}

      <main className="cvat-body-grid">
        <ControlsSidebar
          activeTool={activeTool}
          hasSelection={Boolean(selectedItem)}
          canSpawnQuickBox={Boolean(frame.data)}
          frameStep={frameStep}
          onSelectTool={setActiveTool}
          onQuickSpawnBox={handleQuickSpawnBox}
          onFocusSelected={requestFocusSelected}
          onResetCamera={requestResetCamera}
          onStepFrame={(delta) => requestFrameChange(frameIndex + delta, frameCount)}
          onConfirmKeyframeShortcut={() => {
            void handleConfirmKeyframe();
          }}
          onUndoDraft={undoDraft}
          onRedoDraft={redoDraft}
          onTogglePlaying={togglePlaying}
          onCycleTrack={handleCycleTrack}
          onToggleHideSelected={() => {
            if (selectedTrackId) toggleTrackHidden(selectedTrackId);
          }}
          onToggleLockSelected={() => {
            if (selectedTrackId) toggleTrackLocked(selectedTrackId);
          }}
          onToggleShortcutsHelp={() =>
            setActiveModal((m) => (m === 'shortcuts' ? null : 'shortcuts'))
          }
        />

        <div className="main-column">
          <section className="panel viewer-panel">
            <header className="viewer-header">
              <h2>
                3D Perspective{' '}
                <span>
                  LiDAR · meters · Z up · tool: {activeTool} · pts: {pointColorMode}
                </span>
              </h2>
              <div className="viewer-badges">
                <span>{resolvedCuboids.length} cuboids on frame</span>
                {frameAnnPending && (
                  <span className="tag-warn" title="GET frame annotations returned HTTP 501">
                    Preview API 501 (T04 pending)
                  </span>
                )}
              </div>
            </header>
            <div className="viewer" data-testid="viewer">
              {decodedPositions && frame.data ? (
                <PerspectiveView
                  positions={decodedPositions}
                  intensities={decodedIntensities}
                  frame={frame.data}
                  cuboids={resolvedCuboids}
                  selectedTrackId={selectedTrackId}
                  activeTool={activeTool}
                  pointSize={pointSize}
                  pointColorMode={pointColorMode}
                  colorBy={colorBy}
                  shapeOpacity={shapeOpacity}
                  selectedShapeOpacity={selectedShapeOpacity}
                  outlinedBorders={outlinedBorders}
                  orientationAxes={orientationAxes}
                  showCameraFrustums={showCameraFrustums}
                  showLabels={showLabels}
                  wireframeOnly={wireframeOnly}
                  hiddenTrackIds={hiddenTrackIds}
                  lockedTrackIds={lockedTrackIds}
                  focusNonce={focusNonce}
                  resetCameraNonce={resetCameraNonce}
                  cameraPresetRequest={cameraPresetRequest}
                  onSelectTrack={selectTrack}
                  onPick3DPoint={handlePick3DPoint}
                  onDoubleClick3DPoint={handleDoubleClick3DPoint}
                  onTransformSelectedGlobal={handleEditGeometry}
                  onRequestCameraPreset={requestCameraPreset}
                />
              ) : (
                <div className="empty">
                  {datasetError ? 'Point cloud unavailable' : 'Loading frame…'}
                </div>
              )}
            </div>
            <div className="meta">
              {frame.data
                ? `${frame.data.id} · ${frame.data.timestamp_us} µs · ${pointCount} points · ego [${frame.data.global_from_ego.translation
                    .map((n) => n.toFixed(2))
                    .join(', ')}]`
                : 'No frame loaded'}
            </div>
          </section>

          <OrthographicViews
            selectedItem={selectedItem}
            positions={decodedPositions}
            frame={frame.data}
            locked={Boolean(selectedItem && lockedTrackIds[selectedItem.trackId])}
            colorBy={colorBy}
            focusedObjectPadding={focusedObjectPadding}
            onTransformSelectedGlobal={handleEditGeometry}
          />

          {frame.data && (
            <CameraPanel
              cameras={frame.data.cameras}
              frameId={frame.data.id}
              lidarTimestamp={frame.data.timestamp_us}
              cuboids={visibleCameraCuboids}
              draft={visibleCameraDraft}
              selectedTrackId={selectedTrackId}
              onSelectTrack={selectTrack}
            />
          )}
        </div>

        <aside className="sidebar">
          <QcNotificationsPanel
            key={workspaceId + '/' + sceneId}
            workspaceId={workspaceId}
            sceneId={sceneId}
            warnings={warnings}
            warningsError={externalCuboids ? null : warningsQuery.error}
            loading={warningsQuery.isPending}
            refreshing={warningsQuery.isFetching}
            tracks={tracks}
            frames={frames.data ?? []}
            frameIndex={frameIndex}
            selectedTrackId={selectedTrackId}
            onRefresh={() => {
              void warningsQuery.refetch();
              void tracksQuery.refetch();
              if (frame.data) void frameAnnotationsQuery.refetch();
            }}
            onJumpToWarning={requestQcJump}
          />

          <TrackManagerPanel
            tracks={tracks}
            tracksError={externalCuboids ? null : tracksQuery.error}
            tracksLoading={tracksQuery.isLoading}
            frameCuboids={resolvedCuboids}
            currentFrameIndex={frameIndex}
            frames={frames.data ?? []}
            selectedTrackId={selectedTrackId}
            selectedTrackKeyframes={selectedTrackKeyframesQuery.data ?? []}
            draft={effectiveDraft}
            defaultClassId={defaultClassId}
            hiddenTrackIds={hiddenTrackIds}
            lockedTrackIds={lockedTrackIds}
            pinnedTrackIds={pinnedTrackIds}
            tracksOrdering={tracksOrdering}
            deletePending={deleteTrack.isPending}
            onSelectTrack={selectTrack}
            onSelectDefaultClass={setDefaultClassId}
            onQuickSpawnBox={handleQuickSpawnBox}
            onToggleHidden={toggleTrackHidden}
            onToggleLocked={toggleTrackLocked}
            onTogglePinned={toggleTrackPinned}
            onSetAllHidden={setAllTracksHidden}
            onSetAllLocked={setAllTracksLocked}
            onChangeOrdering={setTracksOrdering}
            onJumpToFrame={(idx) => requestFrameChange(idx, frameCount)}
            onDeleteTrack={(track) => {
              void handleDeleteTrack(track);
            }}
          />

          <ObjectDetailsPanel
            selectedItem={selectedItem}
            selectedTrack={selectedTrack}
            knownKeyframeCount={knownKeyframeCount}
            frame={frame.data}
            currentFrameIndex={frameIndex}
            positions={decodedPositions}
            locked={Boolean(selectedItem && lockedTrackIds[selectedItem.trackId])}
            mutationError={actionError}
            mutationBusy={mutationBusy}
            onEditGeometry={handleEditGeometry}
            onChangeDraftClass={(cls: NuScenesClass) => {
              if (storeDraft && storeDraft.track_id === selectedTrackId) {
                updateDraftCuboid(storeDraft.cuboid, cls);
              }
              setDefaultClassId(cls);
            }}
            onConfirmKeyframe={() => {
              void handleConfirmKeyframe();
            }}
            onDiscardDraft={discardDraft}
            onDeleteKeyframe={() => {
              void handleDeleteKeyframe();
            }}
            onSetEndFrame={(endFrame) => {
              void handleSetEndFrame(endFrame);
            }}
            onReloadWorkspace={handleReloadWorkspace}
          />

          <AppearancePanel
            colorBy={colorBy}
            pointColorMode={pointColorMode}
            pointSize={pointSize}
            shapeOpacity={shapeOpacity}
            selectedShapeOpacity={selectedShapeOpacity}
            outlinedBorders={outlinedBorders}
            orientationAxes={orientationAxes}
            focusedObjectPadding={focusedObjectPadding}
            showCameraFrustums={showCameraFrustums}
            showLabels={showLabels}
            wireframeOnly={wireframeOnly}
            onChangeColorBy={setColorBy}
            onChangePointColorMode={setPointColorMode}
            onChangePointSize={setPointSize}
            onChangeShapeOpacity={setShapeOpacity}
            onChangeSelectedShapeOpacity={setSelectedShapeOpacity}
            onToggleOutlinedBorders={toggleOutlinedBorders}
            onChangeOrientationAxis={setOrientationAxisVisible}
            onChangeFocusedObjectPadding={setFocusedObjectPadding}
            onToggleCameraFrustums={toggleShowCameraFrustums}
            onToggleShowLabels={toggleShowLabels}
            onToggleWireframeOnly={toggleWireframeOnly}
          />
        </aside>
      </main>

      <footer className="panel footer-timeline">
        <FrameNavigator
          index={frameIndex}
          count={frameCount}
          onChange={(idx) => requestFrameChange(idx, frameCount)}
          frames={frames.data ?? []}
          selectedTrack={selectedTrack}
          selectedTrackKeyframes={selectedTrackKeyframesQuery.data ?? []}
          warnings={warnings}
          frameStep={frameStep}
          playbackFps={playbackFps}
          isPlaying={isPlaying}
          onTogglePlaying={togglePlaying}
          onChangeFrameStep={setFrameStep}
          onChangePlaybackFps={setPlaybackFps}
        />
      </footer>

      {activeModal === 'shortcuts' && <ShortcutsModal onClose={() => setActiveModal(null)} />}
      {activeModal === 'stats' && (
        <StatisticsModal
          sceneId={sceneId}
          frameIndex={frameIndex}
          frameCount={frameCount}
          pointCount={pointCount}
          tracks={tracks}
          frameCuboids={resolvedCuboids}
          warnings={warnings}
          onClose={() => setActiveModal(null)}
        />
      )}
    </div>
  );
}
