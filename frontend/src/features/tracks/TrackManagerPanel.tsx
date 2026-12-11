import { useMemo, useState } from 'react';
import { ApiError } from '../../shared/api/client';
import {
  NUSCENES_CLASSES,
  type KeyframeRecord,
  type NuScenesClass,
  type TrackSummary,
  type WorkspaceDraft,
} from '../../shared/types/annotation';
import type { FrameSummary } from '../../shared/types/dataset';
import {
  formatShortTrackId,
  SOURCE_BADGE_LABELS,
  type ResolvedFrameCuboid,
  type TracksOrdering,
} from '../cuboid/cuboid.utils';

const SOURCE_ORDER: Record<string, number> = {
  draft: 0,
  keyframe: 1,
  interpolated: 2,
  extrapolated: 3,
  preview: 4,
};

export function TrackManagerPanel({
  tracks,
  tracksError,
  tracksLoading,
  frameCuboids,
  currentFrameIndex,
  frames,
  selectedTrackId,
  selectedTrackKeyframes,
  draft,
  defaultClassId,
  hiddenTrackIds,
  lockedTrackIds,
  pinnedTrackIds,
  tracksOrdering,
  deletePending,
  onSelectTrack,
  onSelectDefaultClass,
  onQuickSpawnBox,
  onToggleHidden,
  onToggleLocked,
  onTogglePinned,
  onSetAllHidden,
  onSetAllLocked,
  onChangeOrdering,
  onJumpToFrame,
  onDeleteTrack,
}: {
  tracks: readonly TrackSummary[];
  tracksError: Error | null;
  tracksLoading: boolean;
  frameCuboids: readonly ResolvedFrameCuboid[];
  currentFrameIndex: number;
  frames: readonly FrameSummary[];
  selectedTrackId: string | null;
  selectedTrackKeyframes: readonly KeyframeRecord[];
  draft: WorkspaceDraft | null;
  defaultClassId: NuScenesClass;
  hiddenTrackIds: Record<string, boolean>;
  lockedTrackIds: Record<string, boolean>;
  pinnedTrackIds: Record<string, boolean>;
  tracksOrdering: TracksOrdering;
  deletePending: boolean;
  onSelectTrack: (trackId: string) => void;
  onSelectDefaultClass: (classId: NuScenesClass) => void;
  onQuickSpawnBox: () => void;
  onToggleHidden: (trackId: string) => void;
  onToggleLocked: (trackId: string) => void;
  onTogglePinned: (trackId: string) => void;
  onSetAllHidden: (trackIds: readonly string[], hidden: boolean) => void;
  onSetAllLocked: (trackIds: readonly string[], locked: boolean) => void;
  onChangeOrdering: (ordering: TracksOrdering) => void;
  onJumpToFrame: (frameIndex: number) => void;
  onDeleteTrack: (track: TrackSummary) => void;
}) {
  const [classFilter, setClassFilter] = useState<string>('all');
  const [search, setSearch] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const cuboidByTrack = useMemo(
    () => new Map(frameCuboids.map((c) => [c.trackId, c])),
    [frameCuboids],
  );
  const frameIndexById = useMemo(
    () => new Map(frames.map((f) => [f.id, f.frame_index])),
    [frames],
  );

  const filteredTracks = useMemo(() => {
    const q = search.trim().toLowerCase();
    const base = tracks.filter((t) => {
      if (classFilter !== 'all' && t.class_id !== classFilter) return false;
      if (!q) return true;
      return t.id.toLowerCase().includes(q) || t.class_id.toLowerCase().includes(q);
    });

    return [...base].sort((a, b) => {
      const pinDiff = Number(Boolean(pinnedTrackIds[b.id])) - Number(Boolean(pinnedTrackIds[a.id]));
      if (pinDiff !== 0) return pinDiff;
      if (tracksOrdering === 'id') return a.id.localeCompare(b.id);
      if (tracksOrdering === 'class') return a.class_id.localeCompare(b.class_id);
      if (tracksOrdering === 'source') {
        const sa = SOURCE_ORDER[cuboidByTrack.get(a.id)?.source ?? ''] ?? 9;
        const sb = SOURCE_ORDER[cuboidByTrack.get(b.id)?.source ?? ''] ?? 9;
        return sa - sb;
      }
      return 0;
    });
  }, [classFilter, cuboidByTrack, pinnedTrackIds, search, tracks, tracksOrdering]);

  const selectedKeyframesSorted = useMemo(() => {
    const selected = tracks.find((t) => t.id === selectedTrackId);
    const idxSet = new Set<number>(selected?.keyframe_indices ?? []);
    for (const kf of selectedTrackKeyframes) {
      const idx = kf.frame_index ?? frameIndexById.get(kf.frame_id);
      if (idx !== undefined) idxSet.add(idx);
    }
    return [...idxSet].sort((a, b) => a - b);
  }, [frameIndexById, selectedTrackId, selectedTrackKeyframes, tracks]);

  const allTrackIds = useMemo(() => filteredTracks.map((t) => t.id), [filteredTracks]);
  const allHidden = allTrackIds.length > 0 && allTrackIds.every((id) => hiddenTrackIds[id]);
  const allLocked = allTrackIds.length > 0 && allTrackIds.every((id) => lockedTrackIds[id]);

  const apiPending = tracksError instanceof ApiError && tracksError.isNotImplemented;

  return (
    <section className="panel sidebar-section" aria-label="Track manager">
      <header className="section-header">
        <h2>
          Objects &amp; Tracks <span>{tracks.length} persistent</span>
        </h2>
        <div className="inline-controls">
          <select
            aria-label="New track class"
            value={defaultClassId}
            onChange={(e) => onSelectDefaultClass(e.target.value as NuScenesClass)}
          >
            {NUSCENES_CLASSES.map((cls) => (
              <option key={cls} value={cls}>
                {cls}
              </option>
            ))}
          </select>
          <button
            type="button"
            className="btn-primary btn-xs"
            onClick={onQuickSpawnBox}
            disabled={frames.length === 0}
          >
            + Track
          </button>
        </div>
      </header>

      {/* CVAT ObjectsListHeader: filter, sort states ordering, bulk hide/lock */}
      <div className="track-filters">
        <input
          type="search"
          aria-label="Filter tracks"
          placeholder="Search Track ID / class…"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <select
          aria-label="Filter by class"
          value={classFilter}
          onChange={(e) => setClassFilter(e.target.value)}
        >
          <option value="all">All classes</option>
          {NUSCENES_CLASSES.map((cls) => (
            <option key={cls} value={cls}>
              {cls}
            </option>
          ))}
        </select>
      </div>

      <div className="cvat-objects-toolbar">
        <label className="topbar-field">
          Sort
          <select
            aria-label="Order tracks by"
            value={tracksOrdering}
            onChange={(e) => onChangeOrdering(e.target.value as TracksOrdering)}
          >
            <option value="default">Default</option>
            <option value="source">Frame status</option>
            <option value="class">Class</option>
            <option value="id">Track ID</option>
          </select>
        </label>
        <div className="inline-controls">
          <button
            type="button"
            className="btn-ghost btn-xs"
            disabled={allTrackIds.length === 0}
            aria-label={allHidden ? 'Show all tracks' : 'Hide all tracks'}
            title={allHidden ? 'Show all filtered tracks' : 'Hide all filtered tracks'}
            onClick={() => onSetAllHidden(allTrackIds, !allHidden)}
          >
            {allHidden ? 'Show All' : 'Hide All'}
          </button>
          <button
            type="button"
            className="btn-ghost btn-xs"
            disabled={allTrackIds.length === 0}
            aria-label={allLocked ? 'Unlock all tracks' : 'Lock all tracks'}
            title={allLocked ? 'Unlock all filtered tracks' : 'Lock all filtered tracks'}
            onClick={() => onSetAllLocked(allTrackIds, !allLocked)}
          >
            {allLocked ? 'Unlock All' : 'Lock All'}
          </button>
        </div>
      </div>

      {apiPending && (
        <p className="status-banner status-pending" role="status">
          Track API pending backend ({tracksError.task ?? 'T02'} · HTTP 501). Client draft editor
          active.
        </p>
      )}
      {tracksError && !apiPending && (
        <p className="status-banner status-error" role="alert">
          {tracksError.message}
        </p>
      )}

      <div className="track-list" role="list">
        {draft?.is_new_track && (
          <div
            role="listitem"
            className={`track-item is-draft${selectedTrackId === draft.track_id ? ' is-selected' : ''}`}
            onClick={() => onSelectTrack(draft.track_id)}
          >
            <div className="track-item-main">
              <strong>{formatShortTrackId(draft.track_id, draft.class_id)}</strong>
              <span className="badge badge-draft">NEW DRAFT*</span>
            </div>
            <div className="track-item-sub">
              <span>Unconfirmed · click Set Keyframe to mint Track ID</span>
            </div>
          </div>
        )}

        {filteredTracks.map((track) => {
          const selected = track.id === selectedTrackId;
          const onFrame = cuboidByTrack.get(track.id);
          const isOutside =
            currentFrameIndex < track.start_frame ||
            (track.end_frame !== null && currentFrameIndex > track.end_frame);
          const hidden = Boolean(hiddenTrackIds[track.id]);
          const locked = Boolean(lockedTrackIds[track.id]);
          const pinned = Boolean(pinnedTrackIds[track.id]);

          const firstKf = selected ? selectedKeyframesSorted[0] : undefined;
          const lastKf = selected
            ? selectedKeyframesSorted[selectedKeyframesSorted.length - 1]
            : undefined;
          const prevKf = selected
            ? [...selectedKeyframesSorted].reverse().find((k) => k < currentFrameIndex)
            : undefined;
          const nextKf = selected
            ? selectedKeyframesSorted.find((k) => k > currentFrameIndex)
            : undefined;

          return (
            <div
              key={track.id}
              role="listitem"
              data-testid={`track-item-${track.id}`}
              className={`track-item${selected ? ' is-selected' : ''}${hidden ? ' is-hidden' : ''}`}
              onClick={() => onSelectTrack(track.id)}
            >
              <div className="track-item-main">
                <strong title={track.id}>{formatShortTrackId(track.id, track.class_id)}</strong>
                {onFrame ? (
                  <span className={`badge badge-${onFrame.source}`}>
                    {SOURCE_BADGE_LABELS[onFrame.source]}
                  </span>
                ) : isOutside ? (
                  <span className="badge badge-outside">OUTSIDE</span>
                ) : (
                  <span className="badge badge-outside">UNLABELED</span>
                )}
                <div className="track-item-icons" onClick={(e) => e.stopPropagation()}>
                  <button
                    type="button"
                    className="btn-icon"
                    aria-label={pinned ? `Unpin ${track.id}` : `Pin ${track.id}`}
                    aria-pressed={pinned}
                    title={pinned ? 'Unpin from top' : 'Pin track to top'}
                    onClick={() => onTogglePinned(track.id)}
                  >
                    {pinned ? '📌' : '📍'}
                  </button>
                  <button
                    type="button"
                    className="btn-icon"
                    aria-label={hidden ? `Show ${track.id}` : `Hide ${track.id}`}
                    aria-pressed={hidden}
                    title={hidden ? 'Show cuboid (H)' : 'Hide cuboid (H)'}
                    onClick={() => onToggleHidden(track.id)}
                  >
                    {hidden ? '🚫' : '👁'}
                  </button>
                  <button
                    type="button"
                    className="btn-icon"
                    aria-label={locked ? `Unlock ${track.id}` : `Lock ${track.id}`}
                    aria-pressed={locked}
                    title={locked ? 'Unlock edits (L)' : 'Lock edits (L)'}
                    onClick={() => onToggleLocked(track.id)}
                  >
                    {locked ? '🔒' : '🔓'}
                  </button>
                </div>
              </div>

              <div className="track-item-sub">
                <span>
                  F{track.start_frame}..{track.end_frame !== null ? `F${track.end_frame}` : 'open'}
                </span>
                <span>rev {track.revision}</span>
                {confirmDeleteId === track.id ? (
                  <span className="inline-confirm" onClick={(e) => e.stopPropagation()}>
                    <button
                      type="button"
                      className="btn-danger btn-xs"
                      disabled={deletePending}
                      onClick={() => {
                        setConfirmDeleteId(null);
                        onDeleteTrack(track);
                      }}
                    >
                      Confirm Delete
                    </button>
                    <button
                      type="button"
                      className="btn-ghost btn-xs"
                      onClick={() => setConfirmDeleteId(null)}
                    >
                      Cancel
                    </button>
                  </span>
                ) : (
                  <button
                    type="button"
                    className="btn-ghost btn-xs"
                    onClick={(e) => {
                      e.stopPropagation();
                      setConfirmDeleteId(track.id);
                    }}
                  >
                    Delete
                  </button>
                )}
              </div>

              {selected && selectedKeyframesSorted.length > 0 && (
                <div className="keyframe-chips" onClick={(e) => e.stopPropagation()}>
                  {/* CVAT ObjectItemButtons keyframe jump strip */}
                  <button
                    type="button"
                    className="btn-ghost btn-xs"
                    title="Jump to first keyframe"
                    disabled={firstKf === undefined || firstKf === currentFrameIndex}
                    onClick={() => firstKf !== undefined && onJumpToFrame(firstKf)}
                  >
                    |&lt;
                  </button>
                  <button
                    type="button"
                    className="btn-ghost btn-xs"
                    title="Jump to previous keyframe"
                    disabled={prevKf === undefined}
                    onClick={() => prevKf !== undefined && onJumpToFrame(prevKf)}
                  >
                    &lt;KF
                  </button>
                  <button
                    type="button"
                    className="btn-ghost btn-xs"
                    title="Jump to next keyframe"
                    disabled={nextKf === undefined}
                    onClick={() => nextKf !== undefined && onJumpToFrame(nextKf)}
                  >
                    KF&gt;
                  </button>
                  <button
                    type="button"
                    className="btn-ghost btn-xs"
                    title="Jump to last keyframe"
                    disabled={lastKf === undefined || lastKf === currentFrameIndex}
                    onClick={() => lastKf !== undefined && onJumpToFrame(lastKf)}
                  >
                    &gt;|
                  </button>
                  {selectedKeyframesSorted.map((kfIdx) => (
                    <button
                      key={kfIdx}
                      type="button"
                      className={`kf-chip${kfIdx === currentFrameIndex ? ' is-current' : ''}`}
                      onClick={() => onJumpToFrame(kfIdx)}
                    >
                      F{kfIdx}
                    </button>
                  ))}
                </div>
              )}
            </div>
          );
        })}

        {!tracksLoading && filteredTracks.length === 0 && !draft?.is_new_track && (
          <p className="empty-compact">
            No persisted tracks in workspace. Use <strong>+ Track</strong> or press <kbd>N</kbd> to
            draw.
          </p>
        )}
      </div>
    </section>
  );
}
