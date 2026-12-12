import { useMemo, useState } from 'react';
import { ApiError } from '../../shared/api/client';
import type { QcWarning, TrackSummary, WarningUpdatePayload } from '../../shared/types/annotation';
import type { FrameSummary } from '../../shared/types/dataset';
import { useUpdateWarning } from '../annotations/annotations.api';
import { formatShortTrackId } from '../cuboid/cuboid.utils';
import { isOpenWarning, jumpIndex } from './warnings';
import './qc.css';

const filters = ['Open', 'Resolved', 'Obsolete'] as const;
type Filter = typeof filters[number];

function failureMessage(error: Error) {
  if (!(error instanceof ApiError)) return error.message;
  if (error.isConflict || error.status === 404) {
    return 'This warning changed or was removed. Check the refreshed queue.';
  }
  return error.message;
}

type Props = {
  warnings: readonly QcWarning[];
  warningsError: Error | null;
  loading: boolean;
  refreshing: boolean;
  workspaceId: string;
  sceneId: string | null;
  tracks: readonly TrackSummary[];
  frames: readonly FrameSummary[];
  frameIndex: number;
  selectedTrackId: string | null;
  onRefresh: () => void;
  onJumpToWarning: (frameIndex: number, trackId: string, warningId: string) => void;
};

export function QcNotificationsPanel({
  warnings, warningsError, loading, refreshing, workspaceId, sceneId,
  tracks, frames, frameIndex, selectedTrackId, onRefresh, onJumpToWarning,
}: Props) {
  const [filter, setFilter] = useState<Filter>('Open');
  const [expanded, setExpanded] = useState(true);
  const update = useUpdateWarning(workspaceId, sceneId);
  const framesById = useMemo(() => new Map(frames.map((f) => [f.id, f])), [frames]);
  const tracksById = useMemo(() => new Map(tracks.map((t) => [t.id, t])), [tracks]);
  const queues = useMemo(() => ({
    Open: warnings.filter(isOpenWarning),
    Resolved: warnings.filter((w) => w.status === 'resolved'),
    Obsolete: warnings.filter((w) => w.status === 'obsolete'),
  }), [warnings]);
  const unread = queues.Open.filter((w) => w.status === 'unread').length;
  const pendingApi = warningsError instanceof ApiError && warningsError.isNotImplemented;
  const busy = update.isPending || refreshing;
  const canReview = (warning: QcWarning) => {
    const frame = framesById.get(warning.frame_id);
    return frame?.scene_id === sceneId && isOpenWarning(warning);
  };

  function changeStatus(warning: QcWarning, status: WarningUpdatePayload['status']) {
    if (busy || !canReview(warning)) return;
    update.mutate({
      warningId: warning.id,
      payload: { status, expected_annotation_revision: warning.annotation_revision },
    });
  }

  return (
    <section className="panel sidebar-section qc-panel" aria-label="QC notifications"
      aria-busy={loading || busy}>
      <header className="qc-header">
        <h2>
          <button type="button" aria-expanded={expanded} aria-controls="qc-queue"
            onClick={() => setExpanded(!expanded)}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor"
              strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M18 9a6 6 0 0 0-12 0c0 6-2 6-2 8h16c0-2-2-2-2-8M10 20a2.5 2.5 0 0 0 4 0"/>
            </svg>
            QC Notifications
            <span aria-hidden="true">{expanded ? '▾' : '▸'}</span>
          </button>
        </h2>
        {!warningsError && !loading && <span className="qc-count" data-unread={unread > 0}
          aria-live="polite">{unread} unread</span>}
        <button type="button" className="btn-ghost btn-xs" disabled={busy || !sceneId}
          aria-label="Refresh QC warnings" title="Refresh QC warnings"
          onClick={() => { update.reset(); onRefresh(); }}>
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor"
            strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M20 10a8 8 0 1 0-1 7M20 4v6h-6"/>
          </svg>
        </button>
      </header>
      <div id="qc-queue" hidden={!expanded}>
        {loading ? <p className="status-banner status-pending" role="status">Loading QC warnings…</p>
        : warningsError ? (
          <p className={pendingApi ? 'status-banner status-pending' : 'status-banner status-error'}
            role={pendingApi ? 'status' : 'alert'}>
            {pendingApi ? 'QC service pending (HTTP 501).' : warningsError.message}
          </p>
        ) : (
          <>
            <div className="qc-filters" role="group" aria-label="Filter QC warnings">
              {filters.map((name) => (
                <button type="button" key={name} aria-pressed={filter === name}
                  onClick={() => setFilter(name)}>
                  {name} <span>{queues[name].length}</span>
                </button>
              ))}
            </div>
            {update.error && <p className="status-banner status-error" role="alert">
              {failureMessage(update.error)}
            </p>}
            <div className="qc-list" role="list" aria-label={filter + ' warnings'}>
              {queues[filter].map((warning) => {
                const frame = framesById.get(warning.frame_id);
                const track = tracksById.get(warning.track_id);
                const index = jumpIndex(warning, frame, track);
                const obsolete = warning.status === 'obsolete';
                const current = index === frameIndex && warning.track_id === selectedTrackId;
                const saving = update.isPending && update.variables.warningId === warning.id;
                const frameLabel = frame ? 'F' + frame.frame_index : warning.frame_id;
                const trackLabel = formatShortTrackId(warning.track_id, track?.class_id);
                return (
                  <div key={warning.id} role="listitem" data-testid={'qc-warning-' + warning.id}
                    className={'qc-row qc-' + warning.status} aria-current={current || undefined}>
                    <button type="button" className="qc-target" disabled={index === null}
                      title={warning.frame_id + ' · ' + warning.track_id}
                      aria-label={`${index === null ? 'Unavailable' : 'Jump to'} ${frameLabel} · ${trackLabel} · ${warning.reason}`}
                      onClick={() => index !== null && onJumpToWarning(index, warning.track_id, warning.id)}>
                      <span className="qc-identity">
                        <strong>{frameLabel}</strong>
                        <span className="qc-track">{trackLabel}</span>
                        <span className={'badge badge-qc-' + warning.status}>{warning.status}</span>
                      </span>
                      <span className="qc-reason">{warning.reason}</span>
                      <span className="qc-meta">
                        {warning.point_count} pts · Rev {warning.annotation_revision}
                        {!obsolete && <span>{index === null ? 'Target unavailable' : current ? 'Viewing' : 'Jump ↗'}</span>}
                      </span>
                    </button>
                    {canReview(warning) && (
                      <div className="qc-actions" role="group" aria-label={`Review ${frameLabel} · ${trackLabel}`}>
                        {saving ? <span role="status">Saving…</span> : <>
                          {warning.status === 'unread' && (
                            <button type="button" className="btn-primary btn-xs" disabled={busy}
                              onClick={() => changeStatus(warning, 'acknowledged')}>Acknowledge</button>
                          )}
                          <button type="button" className="btn-ghost btn-xs" disabled={busy}
                            onClick={() => changeStatus(warning, 'resolved')}>Resolve</button>
                        </>}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
            {queues[filter].length === 0 && <p className="empty-compact" role="status">
              {filter === 'Open' ? 'No open warnings. Labels still need review.'
                : `No ${filter.toLowerCase()} warnings.`}
            </p>}
          </>
        )}
      </div>
    </section>
  );
}
