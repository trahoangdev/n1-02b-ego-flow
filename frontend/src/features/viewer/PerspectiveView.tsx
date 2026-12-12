import { useEffect, useMemo, useRef, useState } from 'react';
import { Canvas, useThree, type ThreeEvent } from '@react-three/fiber';
import { Html, OrbitControls } from '@react-three/drei';
import { BufferAttribute, BufferGeometry, LineBasicMaterial, LineSegments } from 'three';
import type { OrbitControls as OrbitControlsImpl } from 'three-stdlib';
import { PointCloud } from './PointCloud';
import { ActiveCuboidGizmo, CuboidMesh3D } from '../cuboid/CuboidMesh3D';
import type { ColorByMode, ResolvedFrameCuboid } from '../cuboid/cuboid.utils';
import { buildCameraFrustumsInLidar } from '../../shared/geometry/transforms';
import type { PointColorMode } from '../../shared/geometry/pointcloud';
import type { Cuboid } from '../../shared/types/annotation';
import type { FrameDetail, Vec3 } from '../../shared/types/dataset';
import type {
  CameraPreset3D,
  EditorTool,
  OrientationVisibility,
} from '../../stores/workspace.store';

function SceneInvalidator({ deps }: { deps: readonly unknown[] }) {
  const invalidate = useThree((s) => s.invalidate);
  useEffect(() => {
    invalidate();
  }, [deps, invalidate]);
  return null;
}

function CameraFrustumsLayer({ frame }: { frame: FrameDetail }) {
  const frustums = useMemo(() => buildCameraFrustumsInLidar(frame, 10), [frame]);
  const lineObject = useMemo(() => {
    if (frustums.length === 0) return null;
    const verts: number[] = [];
    for (const f of frustums) {
      const o = f.originLidar;
      const [c0, c1, c2, c3] = f.cornersLidar;
      // 4 pyramid rays + far rectangle
      verts.push(...o, ...c0, ...o, ...c1, ...o, ...c2, ...o, ...c3);
      verts.push(...c0, ...c1, ...c1, ...c2, ...c2, ...c3, ...c3, ...c0);
    }
    const geo = new BufferGeometry();
    geo.setAttribute('position', new BufferAttribute(new Float32Array(verts), 3));
    const mat = new LineBasicMaterial({ color: '#38bdf8', transparent: true, opacity: 0.45 });
    return new LineSegments(geo, mat);
  }, [frustums]);

  useEffect(() => {
    return () => {
      if (lineObject) {
        lineObject.geometry.dispose();
        lineObject.material.dispose();
      }
    };
  }, [lineObject]);

  if (!lineObject) return null;

  return (
    <group>
      <primitive object={lineObject} />
      {frustums.map((f) => {
        const mid: Vec3 = [
          (f.cornersLidar[0][0] + f.cornersLidar[2][0]) / 2,
          (f.cornersLidar[0][1] + f.cornersLidar[2][1]) / 2,
          (f.cornersLidar[0][2] + f.cornersLidar[2][2]) / 2,
        ];
        return (
          <Html
            key={f.channel}
            position={mid}
            center
            style={{ pointerEvents: 'none', userSelect: 'none' }}
          >
            <span className="frustum-tag">{f.channel.replace('CAM_', '')}</span>
          </Html>
        );
      })}
    </group>
  );
}

function CameraController({
  controlsRef,
  selectedItem,
  focusNonce,
  resetCameraNonce,
  cameraPresetRequest,
}: {
  controlsRef: React.RefObject<OrbitControlsImpl | null>;
  selectedItem: ResolvedFrameCuboid | null;
  focusNonce: number;
  resetCameraNonce: number;
  cameraPresetRequest?: { preset: CameraPreset3D; nonce: number };
}) {
  const { camera, invalidate } = useThree();

  useEffect(() => {
    if (focusNonce <= 0 || !selectedItem || !controlsRef.current) return;
    const [cx, cy, cz] = selectedItem.localCuboid.center;
    const offset = camera.position.clone().sub(controlsRef.current.target);
    controlsRef.current.target.set(cx, cy, cz);
    camera.position.set(cx + offset.x, cy + offset.y, cz + offset.z);
    controlsRef.current.update();
    invalidate();
  }, [camera, controlsRef, focusNonce, invalidate, selectedItem]);

  useEffect(() => {
    if (resetCameraNonce <= 0 || !controlsRef.current) return;
    camera.position.set(-15, -24, 17);
    camera.up.set(0, 0, 1);
    controlsRef.current.target.set(8, 0, 0);
    controlsRef.current.update();
    invalidate();
  }, [camera, controlsRef, invalidate, resetCameraNonce]);

  useEffect(() => {
    if (!cameraPresetRequest || cameraPresetRequest.nonce <= 0 || !controlsRef.current) return;
    const [tx, ty, tz] = selectedItem ? selectedItem.localCuboid.center : [10, 0, 0];
    controlsRef.current.target.set(tx, ty, tz);
    camera.up.set(0, 0, 1);
    switch (cameraPresetRequest.preset) {
      case 'chase':
        camera.position.set(tx - 16, ty, tz + 6);
        break;
      case 'top':
        camera.position.set(tx - 0.01, ty, tz + 36);
        break;
      case 'side':
        camera.position.set(tx, ty - 24, tz + 3);
        break;
      case 'iso':
      default:
        camera.position.set(tx - 18, ty - 22, tz + 16);
        break;
    }
    controlsRef.current.update();
    invalidate();
  }, [camera, cameraPresetRequest, controlsRef, invalidate, selectedItem]);

  return null;
}

export function PerspectiveView({
  buffer,
  positions,
  intensities,
  frame,
  cuboids = [],
  selectedTrackId = null,
  activeTool = 'select',
  pointSize = 0.085,
  pointColorMode = 'height',
  colorBy = 'source',
  shapeOpacity = 0.14,
  selectedShapeOpacity = 0.26,
  outlinedBorders = true,
  orientationAxes = { x: true, y: false, z: false },
  showCameraFrustums = false,
  showLabels = true,
  wireframeOnly = false,
  hiddenTrackIds = {},
  lockedTrackIds = {},
  focusNonce = 0,
  resetCameraNonce = 0,
  cameraPresetRequest,
  onSelectTrack,
  onPick3DPoint,
  onDoubleClick3DPoint,
  onTransformSelectedGlobal,
  onRequestCameraPreset,
}: {
  buffer?: ArrayBuffer;
  positions?: Float32Array;
  intensities?: Float32Array;
  frame?: FrameDetail;
  cuboids?: readonly ResolvedFrameCuboid[];
  selectedTrackId?: string | null;
  activeTool?: EditorTool;
  pointSize?: number;
  pointColorMode?: PointColorMode;
  colorBy?: ColorByMode;
  shapeOpacity?: number;
  selectedShapeOpacity?: number;
  outlinedBorders?: boolean;
  orientationAxes?: OrientationVisibility;
  showCameraFrustums?: boolean;
  showLabels?: boolean;
  wireframeOnly?: boolean;
  hiddenTrackIds?: Record<string, boolean>;
  lockedTrackIds?: Record<string, boolean>;
  focusNonce?: number;
  resetCameraNonce?: number;
  cameraPresetRequest?: { preset: CameraPreset3D; nonce: number };
  onSelectTrack?: (trackId: string | null) => void;
  onPick3DPoint?: (lidarPoint: Vec3, source: 'point' | 'ground') => void;
  onDoubleClick3DPoint?: (lidarPoint: Vec3, source: 'point' | 'ground') => void;
  onTransformSelectedGlobal?: (trackId: string, nextGlobal: Cuboid) => void;
  onRequestCameraPreset?: (preset: CameraPreset3D) => void;
}) {
  const controlsRef = useRef<OrbitControlsImpl | null>(null);
  const [gizmoDragging, setGizmoDragging] = useState(false);

  const visibleCuboids = cuboids.filter((c) => !hiddenTrackIds[c.trackId]);
  const selectedItem = visibleCuboids.find((c) => c.trackId === selectedTrackId) ?? null;
  const isPickMode = activeTool === 'draw' || activeTool === 'recenter';
  const isGizmoTool =
    activeTool === 'translate' || activeTool === 'rotate' || activeTool === 'scale';
  const groundZ = frame ? -frame.ego_from_lidar.translation[2] : -1.5;

  function handleGroundClick(event: ThreeEvent<MouseEvent>) {
    if (!isPickMode || !onPick3DPoint) return;
    event.stopPropagation();
    onPick3DPoint([event.point.x, event.point.y, groundZ], 'ground');
  }

  function handleGroundDoubleClick(event: ThreeEvent<MouseEvent>) {
    if (!onDoubleClick3DPoint) return;
    event.stopPropagation();
    onDoubleClick3DPoint([event.point.x, event.point.y, groundZ], 'ground');
  }

  return (
    <div className="perspective-stage">
      {onRequestCameraPreset && (
        <div className="cvat-cam-overlay" aria-label="3D camera presets">
          <button
            type="button"
            className="btn-ghost btn-xs"
            title="Isometric 3D camera"
            onClick={() => onRequestCameraPreset('iso')}
          >
            Iso
          </button>
          <button
            type="button"
            className="btn-ghost btn-xs"
            title="Driver chase view behind ego"
            onClick={() => onRequestCameraPreset('chase')}
          >
            Chase
          </button>
          <button
            type="button"
            className="btn-ghost btn-xs"
            title="Top-down BEV 3D camera"
            onClick={() => onRequestCameraPreset('top')}
          >
            Top
          </button>
          <button
            type="button"
            className="btn-ghost btn-xs"
            title="Lateral side 3D camera"
            onClick={() => onRequestCameraPreset('side')}
          >
            Side
          </button>
        </div>
      )}
      <Canvas
        camera={{ position: [-15, -24, 17], up: [0, 0, 1], fov: 55, near: 0.1, far: 1000 }}
        dpr={[1, 1.5]}
        frameloop="demand"
        onPointerMissed={() => {
          if (activeTool === 'select' && onSelectTrack) onSelectTrack(null);
        }}
        fallback={<p>WebGL unavailable.</p>}
      >
        <SceneInvalidator
          deps={[
            buffer,
            positions,
            intensities,
            frame?.id,
            cuboids,
            selectedTrackId,
            activeTool,
            pointSize,
            pointColorMode,
            colorBy,
            shapeOpacity,
            selectedShapeOpacity,
            outlinedBorders,
            orientationAxes,
            showCameraFrustums,
            showLabels,
            wireframeOnly,
            hiddenTrackIds,
            lockedTrackIds,
          ]}
        />
        <CameraController
          controlsRef={controlsRef}
          selectedItem={selectedItem}
          focusNonce={focusNonce}
          resetCameraNonce={resetCameraNonce}
          cameraPresetRequest={cameraPresetRequest}
        />
        <color attach="background" args={['#08121b']} />
        <gridHelper
          args={[100, 50, '#365068', '#1a2d3f']}
          rotation={[Math.PI / 2, 0, 0]}
          position={[0, 0, groundZ]}
        />
        <axesHelper args={[2.5]} />
        {showCameraFrustums && frame && <CameraFrustumsLayer frame={frame} />}
        <PointCloud
          buffer={buffer}
          positions={positions}
          intensities={intensities}
          pointSize={pointSize}
          colorMode={pointColorMode}
          groundZ={groundZ}
          interactive={isPickMode}
          onPickPoint={(pt) => onPick3DPoint?.(pt, 'point')}
          onDoubleClickPoint={
            onDoubleClick3DPoint ? (pt) => onDoubleClick3DPoint(pt, 'point') : undefined
          }
        />
        <mesh
          position={[0, 0, groundZ]}
          onClick={isPickMode ? handleGroundClick : undefined}
          onDoubleClick={onDoubleClick3DPoint ? handleGroundDoubleClick : undefined}
        >
          <planeGeometry args={[240, 240]} />
          <meshBasicMaterial transparent opacity={0} depthWrite={false} />
        </mesh>
        {visibleCuboids.map((item) => (
          <CuboidMesh3D
            key={item.trackId}
            item={item}
            selected={item.trackId === selectedTrackId}
            locked={Boolean(lockedTrackIds[item.trackId])}
            showLabel={showLabels}
            wireframeOnly={wireframeOnly}
            colorBy={colorBy}
            shapeOpacity={shapeOpacity}
            selectedShapeOpacity={selectedShapeOpacity}
            outlinedBorders={outlinedBorders}
            orientationAxes={orientationAxes}
            onSelect={(id) => onSelectTrack?.(id)}
          />
        ))}
        {frame &&
          selectedItem &&
          isGizmoTool &&
          !lockedTrackIds[selectedItem.trackId] &&
          onTransformSelectedGlobal && (
            <ActiveCuboidGizmo
              item={selectedItem}
              frame={frame}
              tool={activeTool}
              onTransformGlobal={(nextGlobal) =>
                onTransformSelectedGlobal(selectedItem.trackId, nextGlobal)
              }
              onDraggingChange={setGizmoDragging}
            />
          )}
        <OrbitControls ref={controlsRef} makeDefault enabled={!gizmoDragging} target={[8, 0, 0]} />
      </Canvas>
    </div>
  );
}
