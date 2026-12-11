import { useEffect, useMemo, useRef, useState } from 'react';
import type { MouseEvent, PointerEvent } from 'react';
import { resourceUrl } from '../../shared/api/client';
import { hasCameraCalibration, projectCuboid } from '../../shared/geometry/projection';
import type { Pixel, Segment } from '../../shared/geometry/projection';
import type { Annotation, Cuboid, Preview } from '../../shared/types/annotation';
import type { CameraSample } from '../../shared/types/dataset';

type FrameCuboid = Annotation | Preview;
export type CameraDraft = { frame_id: string; track_id: string; cuboid: Cuboid };
type Overlay = { trackId: string; source: FrameCuboid['source'] | 'draft'; segments: Segment[] };
const NO_CUBOIDS: readonly FrameCuboid[] = [];
const COLORS = { keyframe: '#5eead4', interpolated: '#a5b4fc', extrapolated: '#fdba74',
  preview: '#e2e8f0', draft: '#fde047' };

function segmentDistance(p: Pixel, [a, b]: Segment) {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const length2 = dx * dx + dy * dy;
  const t = length2 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / length2)) : 0;
  return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy);
}

function OverlayCanvas({ width, height, overlays, selectedTrackId, onSelectTrack }: {
  width: number; height: number; overlays: Overlay[]; selectedTrackId: string | null;
  onSelectTrack: (id: string) => void;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const el = canvas.current!;
    const ctx = el.getContext('2d');
    if (!ctx) return;
    const draw = () => {
      const visibleWidth = el.getBoundingClientRect().width;
      if (visibleWidth === 0) return;
      const unit = width / visibleWidth;
      ctx.clearRect(0, 0, width, height);
      const ordered = [...overlays].sort((a, b) =>
        Number(a.trackId === selectedTrackId) - Number(b.trackId === selectedTrackId));
      for (const item of ordered) {
        const selected = item.trackId === selectedTrackId;
        ctx.beginPath();
        for (const [a, b] of item.segments) {
          ctx.moveTo(...a);
          ctx.lineTo(...b);
        }
        ctx.setLineDash(item.source === 'preview' ? [5 * unit, 4 * unit] : []);
        ctx.strokeStyle = '#07131d';
        ctx.lineWidth = (selected ? 5 : 3.5) * unit;
        ctx.stroke();
        ctx.strokeStyle = selected ? '#fde047' : COLORS[item.source];
        ctx.lineWidth = (selected ? 2.5 : 1.5) * unit;
        ctx.stroke();
        if (!selected) continue;
        const points = item.segments.flat();
        const left = Math.min(...points.map((p) => p[0]));
        const top = Math.min(...points.map((p) => p[1]));
        const label = `${item.trackId} · ${item.source}`;
        ctx.font = `${11 * unit}px system-ui`;
        const labelWidth = Math.min(width, ctx.measureText(label).width + 8 * unit);
        const x = Math.min(left, width - labelWidth);
        const y = Math.max(0, top - 18 * unit);
        ctx.fillStyle = 'rgba(7, 19, 29, 0.9)';
        ctx.fillRect(x, y, labelWidth, 16 * unit);
        ctx.fillStyle = '#fde047';
        ctx.fillText(label, x + 4 * unit, y + 12 * unit, Math.max(1, labelWidth - 8 * unit));
      }
    };
    draw();
    const observer = new ResizeObserver(draw);
    observer.observe(el);
    return () => observer.disconnect();
  }, [height, overlays, selectedTrackId, width]);

  function hit(event: MouseEvent<HTMLCanvasElement>) {
    const rect = event.currentTarget.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return;
    const pixel: Pixel = [
      (event.clientX - rect.left) * width / rect.width,
      (event.clientY - rect.top) * height / rect.height,
    ];
    let best: string | null = null;
    let distance = 7 * width / rect.width;
    for (const item of overlays) {
      for (const segment of item.segments) {
        const d = segmentDistance(pixel, segment);
        if (d < distance) {
          distance = d;
          best = item.trackId;
        }
      }
    }
    if (best !== null) onSelectTrack(best);
  }
  return <canvas ref={canvas} width={width} height={height} aria-label="Projected cuboid edges" onClick={hit} />;
}

function CameraView({ camera, lidarTimestamp, cuboids, selectedTrackId, onSelectTrack, showOverlay,
  expanded, onExpand }: {
  camera: CameraSample; lidarTimestamp: number;
  cuboids: ReadonlyMap<string, { cuboid: Cuboid; source: Overlay['source'] }>;
  selectedTrackId: string | null; onSelectTrack: (id: string) => void;
  showOverlay: boolean; expanded: boolean; onExpand: () => void;
}) {
  const [imageState, setImageState] = useState<'loading' | 'loaded' | 'error' | 'dimensions'>('loading');
  const [zoom, setZoom] = useState(1);
  const drag = useRef<{ x: number; y: number; left: number; top: number } | null>(null);
  const didPan = useRef(false);
  const delta = camera.timestamp_us === null ? null : (camera.timestamp_us - lidarTimestamp) / 1000;
  const calibrated = hasCameraCalibration(camera);
  const overlays = useMemo(() => {
    if (!showOverlay || imageState !== 'loaded' || !calibrated) return [];
    return [...cuboids].map(([trackId, { cuboid, source }]) => ({
      trackId, source, segments: projectCuboid(cuboid, camera),
    })).filter((item) => item.segments.length > 0);
  }, [camera, calibrated, cuboids, imageState, showOverlay]);
  function startPan(e: PointerEvent<HTMLDivElement>) {
    if (e.button !== 0 || !e.isPrimary) return;
    didPan.current = false;
    if (!expanded || zoom <= 1) return;
    drag.current = { x: e.clientX, y: e.clientY, left: e.currentTarget.scrollLeft, top: e.currentTarget.scrollTop };
  }
  function pan(e: PointerEvent<HTMLDivElement>) {
    if (!drag.current || !e.isPrimary || !(e.buttons & 1)) return;
    const { x, y, left, top } = drag.current;
    if (Math.hypot(e.clientX - x, e.clientY - y) < 4 && !e.currentTarget.hasPointerCapture(e.pointerId)) return;
    didPan.current = true;
    e.currentTarget.setPointerCapture(e.pointerId);
    e.currentTarget.scrollLeft = left + x - e.clientX;
    e.currentTarget.scrollTop = top + y - e.clientY;
  }

  const canShowImage = camera.available && camera.image_url && imageState !== 'error';
  return <article className="camera-view" aria-label={camera.channel}>
    <header>
      <strong>{camera.channel.replace('CAM_', '')}</strong>
      {delta !== null && <small title="Camera timestamp minus LiDAR timestamp">
        Δt {delta >= 0 ? '+' : ''}{delta.toFixed(1)} ms
      </small>}
      {camera.available && <button type="button" aria-label={expanded ? 'Show all cameras' : `Enlarge ${camera.channel}`}
        onClick={() => { setZoom(1); onExpand(); }}>{expanded ? 'Grid' : 'Enlarge'}</button>}
    </header>
    {expanded && canShowImage && <label className="camera-zoom">Zoom
      <input type="range" aria-label="Camera zoom" min={1} max={4} step={0.25} value={zoom}
        onChange={(event) => setZoom(Number(event.target.value))} />
      <span>{zoom}×</span>
    </label>}
    {canShowImage ? <div className={`camera-viewport${expanded ? ' camera-expanded' : ''}`}
      style={camera.width && camera.height ? { aspectRatio: `${camera.width} / ${camera.height}` } : undefined}
      tabIndex={expanded && zoom > 1 ? 0 : undefined}
      aria-label={expanded && zoom > 1 ? 'Camera image. Drag or scroll to pan.' : undefined}
      onPointerDown={startPan} onPointerMove={pan} onPointerUp={() => { drag.current = null; }}
      onClickCapture={(event) => { if (didPan.current) event.stopPropagation(); }}
      onPointerCancel={() => { drag.current = null; }}>
      <div className="camera-image" style={{ width: `${expanded ? zoom * 100 : 100}%` }}>
        <img src={resourceUrl(camera.image_url!)} alt={camera.channel} draggable={false}
          onLoad={(event) => setImageState(event.currentTarget.naturalWidth === camera.width
            && event.currentTarget.naturalHeight === camera.height ? 'loaded' : 'dimensions')}
          onError={() => setImageState('error')} />
        {overlays.length > 0 && <OverlayCanvas width={camera.width!} height={camera.height!}
          overlays={overlays} selectedTrackId={selectedTrackId} onSelectTrack={onSelectTrack} />}
      </div>
    </div> : <div className="empty">{imageState === 'error' ? 'Image load failed' : camera.warning ?? 'Image unavailable'}</div>}
    {overlays.length > 0 && <div className="camera-tracks" aria-label="Projected tracks">
      {overlays.map((item) => <button type="button" key={item.trackId}
        aria-pressed={selectedTrackId === item.trackId} onClick={() => onSelectTrack(item.trackId)}>
        {item.trackId} · {item.source}
      </button>)}
    </div>}
    {canShowImage && (!calibrated || imageState === 'dimensions') &&
      <p className="camera-warning">{imageState === 'dimensions'
        ? 'Image dimensions differ from calibration' : 'Camera calibration unavailable'}</p>}
  </article>;
}

export function CameraPanel({ cameras, lidarTimestamp, frameId, cuboids = NO_CUBOIDS, draft,
  selectedTrackId = null, onSelectTrack }: {
  cameras: CameraSample[]; lidarTimestamp: number; frameId: string;
  cuboids?: readonly FrameCuboid[]; draft?: CameraDraft | null;
  selectedTrackId?: string | null; onSelectTrack: (id: string) => void;
}) {
  const [expanded, setExpanded] = useState<string | null>(null);
  const [showOverlay, setShowOverlay] = useState(true);
  const tracked = useMemo(() => {
    const result = new Map<string, { cuboid: Cuboid; source: Overlay['source'] }>();
    for (const item of cuboids) {
      if (item.source === 'preview') {
        if (item.target_frame_id === frameId && !result.has(item.track_id)) result.set(item.track_id, item);
      } else if (item.frame_id === frameId) result.set(item.track_id, item);
    }
    if (draft?.frame_id === frameId) result.set(draft.track_id, { cuboid: draft.cuboid, source: 'draft' });
    return result;
  }, [cuboids, draft, frameId]);
  const openCamera = cameras.find((camera) => camera.channel === expanded && camera.available);
  return <section className="panel"><h2>RGB cameras
    <label className="camera-toggle"><input type="checkbox" checked={showOverlay}
      onChange={(event) => setShowOverlay(event.target.checked)} /> Overlay</label>
  </h2>
    <p className="camera-note">Cuboid pose is held fixed between LiDAR and camera timestamps.</p>
    <div className={openCamera ? undefined : 'camera-grid'}>
      {(openCamera ? [openCamera] : cameras).map((camera) => <CameraView
        key={`${frameId}:${camera.channel}:${camera.sample_data_id}:${camera.image_url}`}
        camera={camera} lidarTimestamp={lidarTimestamp} cuboids={tracked} selectedTrackId={selectedTrackId}
        onSelectTrack={onSelectTrack} showOverlay={showOverlay} expanded={openCamera === camera}
        onExpand={() => setExpanded(openCamera ? null : camera.channel)} />)}
    </div>
  </section>;
}
