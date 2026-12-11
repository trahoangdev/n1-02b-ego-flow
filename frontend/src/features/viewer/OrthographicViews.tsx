import { useEffect, useMemo, useRef, useState } from 'react';
import type { PointerEvent as ReactPointerEvent, WheelEvent as ReactWheelEvent } from 'react';
import { Vector3 } from 'three';
import {
  applyYawDeltaWxyz,
  extractCuboidLocalPoints,
  lidarCuboidToGlobal,
  quatToThree,
  type FramePoseContext,
  type LocalCuboid,
  type LocalPoint,
} from '../../shared/geometry/transforms';
import {
  clampPositiveSize,
  resolveCuboidDisplayColor,
  type ColorByMode,
  type ResolvedFrameCuboid,
} from '../cuboid/cuboid.utils';
import type { Cuboid } from '../../shared/types/annotation';

type OrthoPlane = 'top' | 'side' | 'front';

type DragMode =
  | 'move'
  | 'edge-left'
  | 'edge-right'
  | 'edge-top'
  | 'edge-bottom'
  | 'rotate';

type DragSnapshot = {
  pointerId: number;
  mode: DragMode;
  startClientX: number;
  startClientY: number;
  pxPerMeter: number;
  baseLocal: LocalCuboid;
};

const PLANE_META: Record<
  OrthoPlane,
  { title: string; subtitle: string; hLabel: string; vLabel: string }
> = {
  top: { title: 'Top / BEV', subtitle: '+X fwd ↑ · +Y left ←', hLabel: 'W', vLabel: 'L' },
  side: { title: 'Side', subtitle: '+X fwd → · +Z up ↑', hLabel: 'L', vLabel: 'H' },
  front: { title: 'Front', subtitle: '−Y right → · +Z up ↑', hLabel: 'W', vLabel: 'H' },
};

/**
 * Maps a cuboid-local point (x=fwd, y=left, z=up) to 2D ortho plane meters (u=right, v=up).
 */
function projectLocalPointToPlane(plane: OrthoPlane, p: LocalPoint): [number, number] {
  switch (plane) {
    case 'top':
      return [-p.y, p.x];
    case 'side':
      return [p.x, p.z];
    case 'front':
      return [-p.y, p.z];
  }
}

/**
 * Returns [horizontalSizeMeters, verticalSizeMeters] of the cuboid on the given ortho plane.
 */
function planeBoxDimensions(plane: OrthoPlane, sizeLwh: [number, number, number]): [number, number] {
  const [l, w, h] = sizeLwh;
  switch (plane) {
    case 'top':
      return [w, l];
    case 'side':
      return [l, h];
    case 'front':
      return [w, h];
  }
}

/**
 * Converts a 2D plane offset (du right, dv up) in meters into a 3D cuboid-local offset (dx, dy, dz).
 */
function planeDeltaToLocalVector(plane: OrthoPlane, du: number, dv: number): Vector3 {
  switch (plane) {
    case 'top':
      return new Vector3(dv, -du, 0);
    case 'side':
      return new Vector3(du, 0, dv);
    case 'front':
      return new Vector3(0, -du, dv);
  }
}

function OrthoCanvasCard({
  plane,
  item,
  localPoints,
  frame,
  locked,
  colorBy = 'source',
  focusedObjectPadding = 2.1,
  onTransformGlobal,
}: {
  plane: OrthoPlane;
  item: ResolvedFrameCuboid | null;
  localPoints: readonly LocalPoint[];
  frame?: FramePoseContext;
  locked: boolean;
  colorBy?: ColorByMode;
  focusedObjectPadding?: number;
  onTransformGlobal?: (trackId: string, nextGlobal: Cuboid) => void;
}) {
  const meta = PLANE_META[plane];
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const dragRef = useRef<DragSnapshot | null>(null);
  const [zoomScale, setZoomScale] = useState(1);
  const [hoverMode, setHoverMode] = useState<DragMode | null>(null);

  const spanMeters = useMemo(() => {
    if (!item) return 10;
    const [bw, bh] = planeBoxDimensions(plane, item.localCuboid.size_lwh);
    const baseSpan = Math.max(bw, bh, 2.0) * focusedObjectPadding;
    return Math.min(45, Math.max(2.0, baseSpan / zoomScale));
  }, [focusedObjectPadding, item, plane, zoomScale]);

  useEffect(() => {
    const el = canvasRef.current;
    if (!el) return;

    const paint = () => {
      const rect = el.getBoundingClientRect();
      const cssW = Math.max(120, Math.floor(rect.width || 240));
      const cssH = Math.max(110, Math.floor(rect.height || 165));
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const targetW = Math.floor(cssW * dpr);
      const targetH = Math.floor(cssH * dpr);
      if (el.width !== targetW || el.height !== targetH) {
        el.width = targetW;
        el.height = targetH;
      }
      const ctx = el.getContext('2d');
      if (!ctx) return;

      ctx.save();
      ctx.scale(dpr, dpr);
      ctx.fillStyle = '#07111a';
      ctx.fillRect(0, 0, cssW, cssH);

      const cx = cssW / 2;
      const cy = cssH / 2;
      const pxPerMeter = Math.min(cssW, cssH) / spanMeters;

      // Metric background grid (1 m minor, 5 m major)
      const halfCols = Math.ceil(cssW / 2 / pxPerMeter);
      const halfRows = Math.ceil(cssH / 2 / pxPerMeter);
      for (let gx = -halfCols; gx <= halfCols; gx++) {
        const sx = cx + gx * pxPerMeter;
        ctx.strokeStyle = gx === 0 ? '#274257' : gx % 5 === 0 ? '#182b3a' : '#101e2a';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(sx, 0);
        ctx.lineTo(sx, cssH);
        ctx.stroke();
      }
      for (let gy = -halfRows; gy <= halfRows; gy++) {
        const sy = cy - gy * pxPerMeter;
        ctx.strokeStyle = gy === 0 ? '#274257' : gy % 5 === 0 ? '#182b3a' : '#101e2a';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(0, sy);
        ctx.lineTo(cssW, sy);
        ctx.stroke();
      }

      if (!item) {
        ctx.fillStyle = '#7f95ab';
        ctx.font = '12px system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('Select or draw a cuboid to focus projection', cx, cy);
        ctx.restore();
        return;
      }

      // Draw projected LiDAR points in cuboid-local ROI
      for (let i = 0; i < localPoints.length; i++) {
        const pt = localPoints[i];
        const [u, v] = projectLocalPointToPlane(plane, pt);
        const sx = cx + u * pxPerMeter;
        const sy = cy - v * pxPerMeter;
        if (sx < -2 || sx > cssW + 2 || sy < -2 || sy > cssH + 2) continue;
        ctx.fillStyle = pt.inside ? '#6ef7e3' : 'rgba(125, 165, 194, 0.36)';
        const r = pt.inside ? 1.8 : 1.2;
        ctx.fillRect(sx - r / 2, sy - r / 2, r, r);
      }

      const [boxHorizM, boxVertM] = planeBoxDimensions(plane, item.localCuboid.size_lwh);
      const halfW = (boxHorizM * pxPerMeter) / 2;
      const halfH = (boxVertM * pxPerMeter) / 2;
      const stroke = resolveCuboidDisplayColor(item, colorBy, false);

      // Semi-transparent cuboid footprint
      ctx.fillStyle = 'rgba(253, 224, 71, 0.10)';
      ctx.fillRect(cx - halfW, cy - halfH, halfW * 2, halfH * 2);

      ctx.strokeStyle = stroke;
      ctx.lineWidth = 1.8;
      ctx.setLineDash(item.source === 'preview' ? [5, 4] : []);
      ctx.strokeRect(cx - halfW, cy - halfH, halfW * 2, halfH * 2);
      ctx.setLineDash([]);

      // Forward heading indicator (+X)
      if (plane === 'top') {
        const rotHandleY = cy - halfH - 18;
        ctx.strokeStyle = '#fde047';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(cx, cy);
        ctx.lineTo(cx, rotHandleY);
        ctx.stroke();

        // Rotation knob (CVAT 2DRotationHelper style)
        ctx.fillStyle = hoverMode === 'rotate' ? '#ffffff' : '#fde047';
        ctx.beginPath();
        ctx.arc(cx, rotHandleY, 4.5, 0, Math.PI * 2);
        ctx.fill();
      } else if (plane === 'side') {
        ctx.strokeStyle = '#fde047';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(cx, cy);
        ctx.lineTo(cx + halfW * 0.82, cy);
        ctx.lineTo(cx + halfW * 0.62, cy - 5);
        ctx.moveTo(cx + halfW * 0.82, cy);
        ctx.lineTo(cx + halfW * 0.62, cy + 5);
        ctx.stroke();
      }

      // Edge midpoint resize handles (CVAT 2DResizeHelper style)
      if (!locked) {
        const handles: [DragMode, number, number][] = [
          ['edge-left', cx - halfW, cy],
          ['edge-right', cx + halfW, cy],
          ['edge-top', cx, cy - halfH],
          ['edge-bottom', cx, cy + halfH],
        ];
        for (const [hMode, hx, hy] of handles) {
          ctx.fillStyle = hoverMode === hMode ? '#ffffff' : stroke;
          ctx.fillRect(hx - 3.5, hy - 3.5, 7, 7);
        }
      }

      // Metric dimension overlay readout
      ctx.fillStyle = '#b9cde0';
      ctx.font = '10.5px ui-monospace, SFMono-Regular, Consolas, monospace';
      ctx.textAlign = 'left';
      ctx.fillText(
        `${meta.hLabel}:${boxHorizM.toFixed(2)}m  ${meta.vLabel}:${boxVertM.toFixed(2)}m`,
        6,
        cssH - 6,
      );

      ctx.restore();
    };

    paint();
    const observer = new ResizeObserver(paint);
    observer.observe(el);
    return () => observer.disconnect();
  }, [colorBy, hoverMode, item, localPoints, locked, meta.hLabel, meta.vLabel, plane, spanMeters]);

  function detectHitMode(clientX: number, clientY: number): { mode: DragMode | null; pxPerMeter: number } {
    const el = canvasRef.current;
    if (!el || !item) return { mode: null, pxPerMeter: 1 };
    const rect = el.getBoundingClientRect();
    const cssW = Math.max(1, rect.width);
    const cssH = Math.max(1, rect.height);
    const pxPerMeter = Math.min(cssW, cssH) / spanMeters;
    const cx = cssW / 2;
    const cy = cssH / 2;
    const x = clientX - rect.left;
    const y = clientY - rect.top;

    const [boxHorizM, boxVertM] = planeBoxDimensions(plane, item.localCuboid.size_lwh);
    const halfW = (boxHorizM * pxPerMeter) / 2;
    const halfH = (boxVertM * pxPerMeter) / 2;

    if (plane === 'top' && Math.hypot(x - cx, y - (cy - halfH - 18)) <= 9) {
      return { mode: 'rotate', pxPerMeter };
    }
    const tol = 7;
    if (Math.abs(y - cy) <= halfH + tol) {
      if (Math.abs(x - (cx - halfW)) <= tol) return { mode: 'edge-left', pxPerMeter };
      if (Math.abs(x - (cx + halfW)) <= tol) return { mode: 'edge-right', pxPerMeter };
    }
    if (Math.abs(x - cx) <= halfW + tol) {
      if (Math.abs(y - (cy - halfH)) <= tol) return { mode: 'edge-top', pxPerMeter };
      if (Math.abs(y - (cy + halfH)) <= tol) return { mode: 'edge-bottom', pxPerMeter };
    }
    if (Math.abs(x - cx) <= halfW && Math.abs(y - cy) <= halfH) {
      return { mode: 'move', pxPerMeter };
    }
    return { mode: null, pxPerMeter };
  }

  function onPointerDown(event: ReactPointerEvent<HTMLCanvasElement>) {
    if (!item || !frame || locked || !onTransformGlobal || event.button !== 0) return;
    const { mode, pxPerMeter } = detectHitMode(event.clientX, event.clientY);
    if (!mode) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    dragRef.current = {
      pointerId: event.pointerId,
      mode,
      startClientX: event.clientX,
      startClientY: event.clientY,
      pxPerMeter,
      baseLocal: {
        center: [...item.localCuboid.center],
        size_lwh: [...item.localCuboid.size_lwh],
        orientation_wxyz: [...item.localCuboid.orientation_wxyz],
        yaw_rad: item.localCuboid.yaw_rad,
      },
    };
  }

  function onPointerMove(event: ReactPointerEvent<HTMLCanvasElement>) {
    const snap = dragRef.current;
    if (!snap) {
      if (!locked && item) setHoverMode(detectHitMode(event.clientX, event.clientY).mode);
      return;
    }
    if (!item || !frame || !onTransformGlobal) return;

    const el = event.currentTarget;
    const rect = el.getBoundingClientRect();
    const du = (event.clientX - snap.startClientX) / snap.pxPerMeter;
    const dv = -(event.clientY - snap.startClientY) / snap.pxPerMeter;

    const base = snap.baseLocal;
    let nextCenterVec = new Vector3(...base.center);
    let [nextL, nextW, nextH] = base.size_lwh;
    let nextQuat = base.orientation_wxyz;
    const baseRot = quatToThree(base.orientation_wxyz);

    if (snap.mode === 'rotate' && plane === 'top') {
      const cx = rect.left + rect.width / 2;
      const cy = rect.top + rect.height / 2;
      // Top plane: screen up (-dy) is +localX (0 rad), screen left (-dx) is +localY (+pi/2 rad)
      const angleFromUpCcw = Math.atan2(-(event.clientX - cx), -(event.clientY - cy));
      nextQuat = applyYawDeltaWxyz(base.orientation_wxyz, angleFromUpCcw);
    } else if (snap.mode === 'move') {
      const localShift = planeDeltaToLocalVector(plane, du, dv).applyQuaternion(baseRot);
      nextCenterVec = nextCenterVec.add(localShift);
    } else {
      // Single-edge resize keeping the opposite face anchored (CVAT 2DResizeHelper behavior)
      const [baseHoriz, baseVert] = planeBoxDimensions(plane, base.size_lwh);
      let nextHoriz = baseHoriz;
      let nextVert = baseVert;
      let shiftU = 0;
      let shiftV = 0;

      if (snap.mode === 'edge-right') {
        nextHoriz = clampPositiveSize(baseHoriz + du);
        shiftU = (nextHoriz - baseHoriz) / 2;
      } else if (snap.mode === 'edge-left') {
        nextHoriz = clampPositiveSize(baseHoriz - du);
        shiftU = -(nextHoriz - baseHoriz) / 2;
      } else if (snap.mode === 'edge-top') {
        nextVert = clampPositiveSize(baseVert + dv);
        shiftV = (nextVert - baseVert) / 2;
      } else if (snap.mode === 'edge-bottom') {
        nextVert = clampPositiveSize(baseVert - dv);
        shiftV = -(nextVert - baseVert) / 2;
      }

      if (plane === 'top') {
        nextW = nextHoriz;
        nextL = nextVert;
      } else if (plane === 'side') {
        nextL = nextHoriz;
        nextH = nextVert;
      } else {
        nextW = nextHoriz;
        nextH = nextVert;
      }

      const localShift = planeDeltaToLocalVector(plane, shiftU, shiftV).applyQuaternion(baseRot);
      nextCenterVec = nextCenterVec.add(localShift);
    }

    const nextGlobal = lidarCuboidToGlobal(
      {
        center: [nextCenterVec.x, nextCenterVec.y, nextCenterVec.z],
        size_lwh: [nextL, nextW, nextH],
        orientation_wxyz: nextQuat,
      },
      frame,
    );
    onTransformGlobal(item.trackId, nextGlobal);
  }

  function stopDrag() {
    dragRef.current = null;
  }

  function onWheel(event: ReactWheelEvent<HTMLCanvasElement>) {
    if (!item) return;
    event.preventDefault();
    const factor = event.deltaY < 0 ? 1.15 : 1 / 1.15;
    setZoomScale((prev) => Math.min(6, Math.max(0.35, prev * factor)));
  }

  const cursor = locked
    ? 'not-allowed'
    : hoverMode === 'rotate'
      ? 'grab'
      : hoverMode === 'move'
        ? 'move'
        : hoverMode === 'edge-left' || hoverMode === 'edge-right'
          ? 'ew-resize'
          : hoverMode === 'edge-top' || hoverMode === 'edge-bottom'
            ? 'ns-resize'
            : 'default';

  return (
    <div className="panel ortho-card" data-testid={`ortho-${plane}`}>
      <header className="ortho-header">
        <h2>
          {meta.title} <span>{meta.subtitle}</span>
        </h2>
        {item && (
          <button
            type="button"
            className="btn-ghost btn-xs"
            title="Reset orthographic zoom"
            onClick={() => setZoomScale(1)}
          >
            {zoomScale.toFixed(1)}×
          </button>
        )}
      </header>
      <canvas
        ref={canvasRef}
        className="ortho-canvas"
        aria-label={`${meta.title} orthographic projection`}
        style={{ cursor }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={stopDrag}
        onPointerCancel={stopDrag}
        onPointerLeave={() => {
          if (!dragRef.current) setHoverMode(null);
        }}
        onWheel={onWheel}
      />
    </div>
  );
}

export function OrthographicViews({
  selectedItem,
  positions,
  frame,
  locked = false,
  colorBy = 'source',
  focusedObjectPadding = 2.1,
  onTransformSelectedGlobal,
}: {
  selectedItem: ResolvedFrameCuboid | null;
  positions?: Float32Array;
  frame?: FramePoseContext;
  locked?: boolean;
  colorBy?: ColorByMode;
  focusedObjectPadding?: number;
  onTransformSelectedGlobal?: (trackId: string, nextGlobal: Cuboid) => void;
}) {
  const roi = useMemo(() => {
    if (!selectedItem || !positions || positions.length === 0) {
      return { points: [], insideCount: 0 };
    }
    return extractCuboidLocalPoints(positions, selectedItem.localCuboid, 3.5);
  }, [positions, selectedItem]);

  return (
    <section className="ortho-grid" aria-label="Synchronized orthographic projections">
      {(['top', 'side', 'front'] as const).map((plane) => (
        <OrthoCanvasCard
          key={plane}
          plane={plane}
          item={selectedItem}
          localPoints={roi.points}
          frame={frame}
          locked={locked}
          colorBy={colorBy}
          focusedObjectPadding={focusedObjectPadding}
          onTransformGlobal={onTransformSelectedGlobal}
        />
      ))}
    </section>
  );
}
