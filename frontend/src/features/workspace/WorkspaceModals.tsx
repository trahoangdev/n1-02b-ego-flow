import { isOpenWarning } from '../qc/warnings';
import type { QcWarning, TrackSummary } from '../../shared/types/annotation';
import type { ResolvedFrameCuboid } from '../cuboid/cuboid.utils';

export function ShortcutsModal({ onClose }: { onClose: () => void }) {
  const rows: [string, string][] = [
    ['V / Esc', 'Cursor / Select tool'],
    ['N (or Double-click 3D)', 'Draw / place new cuboid draft on point cloud'],
    ['W / E / S', '3D Gizmo: Move / Rotate Yaw / Resize LWH'],
    ['C', 'Re-center selected cuboid on clicked 3D point'],
    ['K', 'Confirm Set Keyframe on selected cuboid'],
    ['Ctrl+Z / Ctrl+Y', 'Undo / Redo local draft geometry edits'],
    ['F / 0', 'Focus 3D camera on selected cuboid / Reset camera'],
    ['A / D (or ← / →)', 'Previous / Next frame'],
    ['[ / ]', 'Backward / Forward by configured frame step (Δ)'],
    ['Space', 'Play / Pause frame sequence'],
    ['Tab / Shift+Tab', 'Cycle through tracks in workspace'],
    ['H / L', 'Toggle Hide / Lock on selected track'],
    ['?', 'Toggle Keyboard Shortcuts dialog'],
  ];

  return (
    <div className="cvat-modal-backdrop" role="dialog" aria-label="Keyboard shortcuts" onClick={onClose}>
      <div className="cvat-modal" onClick={(e) => e.stopPropagation()}>
        <header className="section-header">
          <h2>CVAT 3D Keyboard Shortcuts</h2>
          <button type="button" className="btn-ghost btn-xs" onClick={onClose}>
            Close
          </button>
        </header>
        <table className="cvat-table">
          <thead>
            <tr>
              <th>Shortcut</th>
              <th>Action</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(([key, desc]) => (
              <tr key={key}>
                <td>
                  <kbd>{key}</kbd>
                </td>
                <td>{desc}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export function StatisticsModal({
  sceneId,
  frameIndex,
  frameCount,
  pointCount,
  tracks,
  frameCuboids,
  warnings,
  onClose,
}: {
  sceneId: string | null;
  frameIndex: number;
  frameCount: number;
  pointCount: number;
  tracks: readonly TrackSummary[];
  frameCuboids: readonly ResolvedFrameCuboid[];
  warnings: readonly QcWarning[];
  onClose: () => void;
}) {
  const byClass = new Map<string, number>();
  for (const t of tracks) {
    byClass.set(t.class_id, (byClass.get(t.class_id) ?? 0) + 1);
  }
  const bySource = { keyframe: 0, interpolated: 0, extrapolated: 0, preview: 0, draft: 0 };
  for (const c of frameCuboids) {
    bySource[c.source] += 1;
  }
  const activeWarnings = warnings.filter(isOpenWarning);

  return (
    <div className="cvat-modal-backdrop" role="dialog" aria-label="Workspace statistics" onClick={onClose}>
      <div className="cvat-modal" onClick={(e) => e.stopPropagation()}>
        <header className="section-header">
          <h2>Workspace Statistics · {sceneId ?? 'No scene'}</h2>
          <button type="button" className="btn-ghost btn-xs" onClick={onClose}>
            Close
          </button>
        </header>

        <div className="stats-grid">
          <div className="stat-box">
            <span>Persistent Tracks</span>
            <strong>{tracks.length}</strong>
          </div>
          <div className="stat-box">
            <span>Current Frame</span>
            <strong>
              F{frameIndex} / {Math.max(0, frameCount - 1)}
            </strong>
          </div>
          <div className="stat-box">
            <span>LiDAR Points</span>
            <strong>{pointCount.toLocaleString()}</strong>
          </div>
          <div className="stat-box">
            <span>Active QC Warnings</span>
            <strong>{activeWarnings.length}</strong>
          </div>
        </div>

        <h3>Current Frame Cuboids (F{frameIndex})</h3>
        <table className="cvat-table">
          <thead>
            <tr>
              <th>Keyframe</th>
              <th>Interpolated</th>
              <th>Extrapolated</th>
              <th>Transient Preview</th>
              <th>Unsaved Draft</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>{bySource.keyframe}</td>
              <td>{bySource.interpolated}</td>
              <td>{bySource.extrapolated}</td>
              <td>{bySource.preview}</td>
              <td>{bySource.draft}</td>
            </tr>
          </tbody>
        </table>

        {byClass.size > 0 && (
          <>
            <h3>Tracks by Class</h3>
            <table className="cvat-table">
              <thead>
                <tr>
                  <th>Class</th>
                  <th>Tracks</th>
                </tr>
              </thead>
              <tbody>
                {[...byClass.entries()].map(([cls, cnt]) => (
                  <tr key={cls}>
                    <td>{cls}</td>
                    <td>{cnt}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </>
        )}
      </div>
    </div>
  );
}
