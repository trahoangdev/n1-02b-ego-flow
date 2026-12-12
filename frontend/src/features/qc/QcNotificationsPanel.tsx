import { useMemo, useState } from 'react';
import { ApiError } from '../../shared/api/client';
import type { QcWarning, TrackSummary } from '../../shared/types/annotation';
import type { FrameSummary } from '../../shared/types/dataset';
import { formatShortTrackId } from '../cuboid/cuboid.utils';

export function QcNotificationsPanel({
  warnings,
  warningsError,
  tracks,
  frames,
  updateBusy,
  onJumpToWarning,
  onUpdateWarningStatus,
}: {
  warnings: readonly QcWarning[];
  warningsError: Error | null;
  tracks: readonly TrackSummary[];
  frames: readonly FrameSummary[];
  updateBusy: boolean;
  onJumpToWarning: (frameIndex: number, trackId: string) => void;
  onUpdateWarningStatus: (warning: QcWarning, status: 'acknowledged' | 'resolved') => void;
}) {
  const [showObsolete, setShowObsolete] = useState(false);

  const frameIndexById = useMemo(
    () => new Map(frames.map((f) => [f.id, f.frame_index])),
    [frames],
  );
  const trackById = useMemo(() => new Map(tracks.map((t) => [t.id, t])), [tracks]);

  const visibleWarnings = useMemo(
    () => warnings.filter((w) => (showObsolete ? true : w.status !== 'obsolete')),
    [showObsolete, warnings],
  );

  const unreadCount = useMemo(
    () => warnings.filter((w) => w.status === 'unread').length,
    [warnings],
  );

  const apiPending = warningsError instanceof ApiError && warningsError.isNotImplemented;

  return (
    <section className="panel sidebar-section" aria-label="QC notifications">
      <header className="section-header">
        <h2>
          QC Notifications{' '}
          <span>{unreadCount > 0 ? `${unreadCount} unread` : `${visibleWarnings.length} active`}</span>
        </h2>
        <label className="checkbox-inline">
          <input
            type="checkbox"
            checked={showObsolete}
            onChange={(e) => setShowObsolete(e.target.checked)}
          />
          Obsolete
        </label>
      </header>

      {apiPending && (
        <p className="status-banner status-pending" role="status">
          QC queue pending backend ({warningsError.task ?? 'T06'} · HTTP 501).
        </p>
      )}
      {warningsError && !apiPending && (
        <p className="status-banner status-error" role="alert">
          {warningsError.message}
        </p>
      )}

      <div className="qc-list" role="list">
        {visibleWarnings.map((warning) => {
          const frameIdx = frameIndexById.get(warning.frame_id);
          const track = trackById.get(warning.track_id);
          const isObsolete = warning.status === 'obsolete';

          return (
            <div
              key={warning.id}
              role="listitem"
              data-testid={`qc-warning-${warning.id}`}
              className={`qc-item qc-${warning.status}`}
            >
              <div
                className="qc-item-main"
                onClick={() => {
                  if (frameIdx !== undefined) onJumpToWarning(frameIdx, warning.track_id);
                }}
              >
                <strong>
                  {frameIdx !== undefined ? `F${frameIdx}` : warning.frame_id} ·{' '}
                  {formatShortTrackId(warning.track_id, track?.class_id)}
                </strong>
                <span className={`badge badge-qc-${warning.status}`}>{warning.status}</span>
              </div>
              <div className="qc-item-sub">
                <span>
                  {warning.point_count} pts · {warning.reason} (rev {warning.annotation_revision})
                </span>
              </div>
              {!isObsolete && (
                <div className="qc-actions">
                  {frameIdx !== undefined && (
                    <button
                      type="button"
                      className="btn-ghost btn-xs"
                      onClick={() => onJumpToWarning(frameIdx, warning.track_id)}
                    >
                      Jump
                    </button>
                  )}
                  {warning.status === 'unread' && (
                    <button
                      type="button"
                      className="btn-ghost btn-xs"
                      disabled={updateBusy}
                      onClick={() => onUpdateWarningStatus(warning, 'acknowledged')}
                    >
                      Acknowledge
                    </button>
                  )}
                  {warning.status !== 'resolved' && (
                    <button
                      type="button"
                      className="btn-ghost btn-xs"
                      disabled={updateBusy}
                      onClick={() => onUpdateWarningStatus(warning, 'resolved')}
                    >
                      Resolve
                    </button>
                  )}
                </div>
              )}
            </div>
          );
        })}

        {!apiPending && visibleWarnings.length === 0 && (
          <p className="empty-compact">
            No active QC warnings. Note: 0 warnings does not guarantee label accuracy (Invariant #9).
          </p>
        )}
      </div>
    </section>
  );
}
