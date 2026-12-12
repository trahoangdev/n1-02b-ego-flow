import type { Annotation, FrameCuboidItem, QcWarning, TrackSummary } from '../../shared/types/annotation';
import type { FrameSummary } from '../../shared/types/dataset';

export function isOpenWarning(warning: QcWarning) {
  return warning.status === 'unread' || warning.status === 'acknowledged';
}

// Compare annotation revisions only. A track revision can change on a different frame.
export function reconcileWarnings(
  warnings: readonly QcWarning[],
  frameId?: string,
  items?: readonly FrameCuboidItem[],
): QcWarning[] {
  const labels = new Map<string, Annotation>();
  for (const item of items ?? []) {
    if (item.source !== 'preview' && item.frame_id === frameId) labels.set(item.track_id, item);
  }
  return warnings.map((warning) => {
    if (warning.status === 'obsolete') return warning;
    const label = labels.get(warning.track_id);
    const stale = !warning.annotation_id || (items !== undefined && warning.frame_id === frameId &&
      (!label || label.id !== warning.annotation_id || label.revision !== warning.annotation_revision));
    return stale ? { ...warning, status: 'obsolete' } : warning;
  });
}

export function jumpIndex(
  warning: QcWarning,
  frame: FrameSummary | undefined,
  track: TrackSummary | undefined,
): number | null {
  if (warning.status === 'obsolete' || !warning.annotation_id || !frame || !track ||
      frame.id !== warning.frame_id || track.id !== warning.track_id ||
      track.scene_id !== frame.scene_id || frame.frame_index < track.start_frame ||
      (track.end_frame !== null && frame.frame_index > track.end_frame)) return null;
  return frame.frame_index;
}
