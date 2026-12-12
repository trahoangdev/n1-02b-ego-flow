import { isOpenWarning } from '../qc/warnings';
import { useMemo } from 'react';
import type { KeyframeRecord, QcWarning, TrackSummary } from '../../shared/types/annotation';
import type { FrameSummary } from '../../shared/types/dataset';
import { computeTrackTimelineStates, formatShortTrackId } from '../cuboid/cuboid.utils';

export function FrameNavigator({
  index,
  count,
  onChange,
  frames = [],
  selectedTrack = null,
  selectedTrackKeyframes = [],
  warnings = [],
  frameStep = 4,
  playbackFps = 2,
  isPlaying = false,
  onTogglePlaying,
  onChangeFrameStep,
  onChangePlaybackFps,
}: {
  index: number;
  count: number;
  onChange: (i: number) => void;
  frames?: readonly FrameSummary[];
  selectedTrack?: TrackSummary | null;
  selectedTrackKeyframes?: readonly KeyframeRecord[];
  warnings?: readonly QcWarning[];
  frameStep?: number;
  playbackFps?: number;
  isPlaying?: boolean;
  onTogglePlaying?: () => void;
  onChangeFrameStep?: (step: number) => void;
  onChangePlaybackFps?: (fps: number) => void;
}) {
  const frameIndexById = useMemo(
    () => new Map(frames.map((f) => [f.id, f.frame_index])),
    [frames],
  );

  const timelineCells = useMemo(
    () => computeTrackTimelineStates(count, selectedTrack, selectedTrackKeyframes, frameIndexById),
    [count, frameIndexById, selectedTrack, selectedTrackKeyframes],
  );

  const keyframeIndices = useMemo(() => {
    const out: number[] = [];
    timelineCells.forEach((state, idx) => {
      if (state === 'keyframe') out.push(idx);
    });
    return out;
  }, [timelineCells]);

  const warningFrames = useMemo(() => {
    const set = new Set<number>();
    for (const w of warnings) {
      if (!isOpenWarning(w)) continue;
      if (selectedTrack && w.track_id !== selectedTrack.id) continue;
      const idx = frameIndexById.get(w.frame_id);
      if (idx !== undefined) set.add(idx);
    }
    return set;
  }, [frameIndexById, selectedTrack, warnings]);

  if (count <= 0) return null;

  const prevKeyframe = [...keyframeIndices].reverse().find((k) => k < index);
  const nextKeyframe = keyframeIndices.find((k) => k > index);

  return (
    <div className="timeline-container">
      <div className="timeline">
        <button
          type="button"
          className="btn-xs"
          title="First frame"
          disabled={index <= 0}
          onClick={() => onChange(0)}
        >
          |&lt;
        </button>
        <button
          type="button"
          className="btn-xs"
          title={`Step backward ${frameStep} frames ([)`}
          disabled={index <= 0}
          onClick={() => onChange(Math.max(0, index - frameStep))}
        >
          −{frameStep}
        </button>
        <button
          type="button"
          className="btn-xs"
          title="Previous confirmed keyframe"
          disabled={prevKeyframe === undefined}
          onClick={() => prevKeyframe !== undefined && onChange(prevKeyframe)}
        >
          Prev KF
        </button>
        <button type="button" disabled={index <= 0} onClick={() => onChange(index - 1)}>
          Previous
        </button>

        {onTogglePlaying && (
          <button
            type="button"
            className={`btn-xs ${isPlaying ? 'btn-primary' : 'btn-ghost'}`}
            aria-label={isPlaying ? 'Pause playback' : 'Play sequence'}
            title="Play / Pause frame sequence (Space)"
            disabled={count <= 1}
            onClick={onTogglePlaying}
          >
            {isPlaying ? '⏸ Pause' : '▶ Play'}
          </button>
        )}

        <label htmlFor="frame-slider">
          Frame {index} / {count - 1}
        </label>
        <input
          id="frame-slider"
          aria-label="Frame"
          type="range"
          min={0}
          max={count - 1}
          value={index}
          onChange={(event) => onChange(Number(event.target.value))}
        />
        <input
          aria-label="Jump to frame index"
          className="frame-jump-input"
          type="number"
          min={0}
          max={count - 1}
          value={index}
          onChange={(event) => {
            const v = Number(event.target.value);
            if (Number.isFinite(v)) onChange(Math.min(count - 1, Math.max(0, Math.trunc(v))));
          }}
        />
        <button type="button" disabled={index >= count - 1} onClick={() => onChange(index + 1)}>
          Next
        </button>
        <button
          type="button"
          className="btn-xs"
          title="Next confirmed keyframe"
          disabled={nextKeyframe === undefined}
          onClick={() => nextKeyframe !== undefined && onChange(nextKeyframe)}
        >
          Next KF
        </button>
        <button
          type="button"
          className="btn-xs"
          title={`Step forward ${frameStep} frames (])`}
          disabled={index >= count - 1}
          onClick={() => onChange(Math.min(count - 1, index + frameStep))}
        >
          +{frameStep}
        </button>
        <button
          type="button"
          className="btn-xs"
          title="Last frame"
          disabled={index >= count - 1}
          onClick={() => onChange(count - 1)}
        >
          &gt;|
        </button>

        {onChangeFrameStep && (
          <label className="topbar-field" title="Keyframe-first jump step size">
            Δ
            <select
              aria-label="Frame step size"
              value={frameStep}
              onChange={(e) => onChangeFrameStep(Number(e.target.value))}
            >
              {[1, 2, 4, 5, 10].map((s) => (
                <option key={s} value={s}>
                  {s}f
                </option>
              ))}
            </select>
          </label>
        )}

        {onChangePlaybackFps && (
          <label className="topbar-field" title="Sequence playback speed">
            FPS
            <select
              aria-label="Playback FPS"
              value={playbackFps}
              onChange={(e) => onChangePlaybackFps(Number(e.target.value))}
            >
              {[1, 2, 4, 8].map((fps) => (
                <option key={fps} value={fps}>
                  {fps}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>

      <div className="timeline-strip-row">
        <span className="timeline-track-label">
          {selectedTrack
            ? `${formatShortTrackId(selectedTrack.id, selectedTrack.class_id)} timeline`
            : 'Scene frames'}
        </span>
        <div className="timeline-cells" role="group" aria-label="Track frame timeline">
          {timelineCells.map((cellState, idx) => {
            const hasWarn = warningFrames.has(idx);
            return (
              <button
                key={idx}
                type="button"
                data-testid={`timeline-cell-${idx}`}
                data-state={cellState}
                className={`timeline-cell state-${cellState}${idx === index ? ' is-current' : ''}${hasWarn ? ' has-warning' : ''}`}
                title={`F${idx} · ${cellState}${hasWarn ? ' · QC warning' : ''}`}
                onClick={() => onChange(idx)}
              >
                <span>{idx}</span>
              </button>
            );
          })}
        </div>
        <div className="timeline-legend">
          <span className="legend-kf">◆ Keyframe</span>
          <span className="legend-int">■ Interp</span>
          <span className="legend-ext">■ Extrap</span>
          <span className="legend-out">▨ Outside</span>
        </div>
      </div>
    </div>
  );
}
