import { useEffect, useMemo, useRef, useState } from 'react';
import { Html, TransformControls } from '@react-three/drei';
import { useThree, type ThreeEvent } from '@react-three/fiber';
import {
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  EdgesGeometry,
  Group,
  LineBasicMaterial,
  LineDashedMaterial,
  LineSegments,
  Quaternion,
} from 'three';
import type { TransformControls as TransformControlsImpl } from 'three-stdlib';
import {
  clampPositiveSize,
  formatShortTrackId,
  resolveCuboidDisplayColor,
  SOURCE_BADGE_LABELS,
  type ColorByMode,
  type ResolvedFrameCuboid,
} from './cuboid.utils';
import {
  lidarCuboidToGlobal,
  quatToThree,
  threeToQuat,
  type FramePoseContext,
} from '../../shared/geometry/transforms';
import type { Cuboid } from '../../shared/types/annotation';
import type { EditorTool, OrientationVisibility } from '../../stores/workspace.store';

function createHeadingArrowGeometry(): BufferGeometry {
  const vertices = new Float32Array([
    0, 0, 0.51, 0.64, 0, 0.51,
    0.64, 0, 0.51, 0.36, 0.22, 0.51,
    0.64, 0, 0.51, 0.36, -0.22, 0.51,
    0.505, 0, -0.5, 0.505, 0, 0.5,
  ]);
  const geo = new BufferGeometry();
  geo.setAttribute('position', new BufferAttribute(vertices, 3));
  return geo;
}

function createSingleAxisGeometry(axis: 'y' | 'z'): BufferGeometry {
  const vertices =
    axis === 'y'
      ? new Float32Array([
          0, 0, 0.51, 0, 0.72, 0.51,
          0, 0.72, 0.51, 0.14, 0.5, 0.51,
          0, 0.72, 0.51, -0.14, 0.5, 0.51,
        ])
      : new Float32Array([
          0, 0, 0, 0, 0, 0.85,
          0, 0, 0.85, 0.14, 0, 0.65,
          0, 0, 0.85, -0.14, 0, 0.65,
        ]);
  const geo = new BufferGeometry();
  geo.setAttribute('position', new BufferAttribute(vertices, 3));
  return geo;
}

export function CuboidMesh3D({
  item,
  selected,
  locked,
  showLabel,
  wireframeOnly,
  colorBy = 'source',
  shapeOpacity = 0.14,
  selectedShapeOpacity = 0.26,
  outlinedBorders = true,
  orientationAxes = { x: true, y: false, z: false },
  onSelect,
}: {
  item: ResolvedFrameCuboid;
  selected: boolean;
  locked: boolean;
  showLabel: boolean;
  wireframeOnly: boolean;
  colorBy?: ColorByMode;
  shapeOpacity?: number;
  selectedShapeOpacity?: number;
  outlinedBorders?: boolean;
  orientationAxes?: OrientationVisibility;
  onSelect: (trackId: string) => void;
}) {
  const color = resolveCuboidDisplayColor(item, colorBy, selected);
  const outlineColor = outlinedBorders && !selected ? '#07131d' : color;
  const isPreview = item.source === 'preview';
  const [cx, cy, cz] = item.localCuboid.center;
  const [l, w, h] = item.localCuboid.size_lwh;
  const quaternion = useMemo(
    () => quatToThree(item.localCuboid.orientation_wxyz),
    [item.localCuboid.orientation_wxyz],
  );

  const boxGeometry = useMemo(() => new BoxGeometry(1, 1, 1), []);
  const edgesGeometry = useMemo(() => new EdgesGeometry(boxGeometry), [boxGeometry]);
  const arrowXGeo = useMemo(() => createHeadingArrowGeometry(), []);
  const arrowYGeo = useMemo(() => createSingleAxisGeometry('y'), []);
  const arrowZGeo = useMemo(() => createSingleAxisGeometry('z'), []);

  const edgeObject = useMemo(() => {
    const mat = isPreview
      ? new LineDashedMaterial({ color, dashSize: 0.14, gapSize: 0.09 })
      : new LineBasicMaterial({ color });
    const seg = new LineSegments(edgesGeometry, mat);
    if (isPreview) seg.computeLineDistances();
    seg.renderOrder = 2;
    return seg;
  }, [color, edgesGeometry, isPreview]);

  const arrowXObj = useMemo(() => {
    const seg = new LineSegments(arrowXGeo, new LineBasicMaterial({ color }));
    seg.renderOrder = 3;
    return seg;
  }, [arrowXGeo, color]);

  const arrowYObj = useMemo(() => {
    const seg = new LineSegments(arrowYGeo, new LineBasicMaterial({ color: '#4ade80' }));
    seg.renderOrder = 3;
    return seg;
  }, [arrowYGeo]);

  const arrowZObj = useMemo(() => {
    const seg = new LineSegments(arrowZGeo, new LineBasicMaterial({ color: '#38bdf8' }));
    seg.renderOrder = 3;
    return seg;
  }, [arrowZGeo]);

  useEffect(() => () => edgeObject.material.dispose(), [edgeObject]);
  useEffect(() => () => arrowXObj.material.dispose(), [arrowXObj]);
  useEffect(() => () => arrowYObj.material.dispose(), [arrowYObj]);
  useEffect(() => () => arrowZObj.material.dispose(), [arrowZObj]);

  useEffect(() => {
    return () => {
      edgesGeometry.dispose();
      boxGeometry.dispose();
      arrowXGeo.dispose();
      arrowYGeo.dispose();
      arrowZGeo.dispose();
    };
  }, [arrowXGeo, arrowYGeo, arrowZGeo, boxGeometry, edgesGeometry]);

  function handleClick(event: ThreeEvent<MouseEvent>) {
    event.stopPropagation();
    onSelect(item.trackId);
  }

  const fillOpacity = wireframeOnly
    ? 0.02
    : selected
      ? selectedShapeOpacity
      : isPreview
        ? Math.max(0.04, shapeOpacity * 0.6)
        : shapeOpacity;

  return (
    <group position={[cx, cy, cz]} quaternion={quaternion}>
      <group scale={[l, w, h]}>
        <mesh geometry={boxGeometry} onClick={handleClick}>
          <meshBasicMaterial
            color={color}
            transparent
            opacity={fillOpacity}
            depthWrite={false}
          />
        </mesh>
        {outlinedBorders && (
          <mesh geometry={boxGeometry} scale={[1.004, 1.004, 1.004]}>
            <meshBasicMaterial
              color={outlineColor}
              wireframe
              transparent
              opacity={0.28}
              depthWrite={false}
            />
          </mesh>
        )}
        <primitive object={edgeObject} />
        {orientationAxes.x && <primitive object={arrowXObj} />}
        {orientationAxes.y && <primitive object={arrowYObj} />}
        {orientationAxes.z && <primitive object={arrowZObj} />}
      </group>
      {showLabel && (
        <Html
          position={[0, 0, h / 2 + 0.35]}
          center
          style={{ pointerEvents: 'none', userSelect: 'none' }}
        >
          <div className={`cuboid-tag cuboid-tag-${item.source}${selected ? ' is-selected' : ''}`}>
            <span>{formatShortTrackId(item.trackId, item.classId)}</span>
            <em>{SOURCE_BADGE_LABELS[item.source]}</em>
            {locked && <strong>LOCK</strong>}
          </div>
        </Html>
      )}
    </group>
  );
}

export function ActiveCuboidGizmo({
  item,
  frame,
  tool,
  onTransformGlobal,
  onDraggingChange,
}: {
  item: ResolvedFrameCuboid;
  frame: FramePoseContext;
  tool: Extract<EditorTool, 'translate' | 'rotate' | 'scale'>;
  onTransformGlobal: (nextGlobal: Cuboid) => void;
  onDraggingChange: (dragging: boolean) => void;
}) {
  const [proxyGroup, setProxyGroup] = useState<Group | null>(null);
  const controlsRef = useRef<TransformControlsImpl>(null);
  const isDraggingRef = useRef(false);
  const baseSizeRef = useRef(item.localCuboid.size_lwh);
  const invalidate = useThree((s) => s.invalidate);

  useEffect(() => {
    if (!proxyGroup || isDraggingRef.current) return;
    baseSizeRef.current = item.localCuboid.size_lwh;
    proxyGroup.position.set(...item.localCuboid.center);
    proxyGroup.quaternion.copy(quatToThree(item.localCuboid.orientation_wxyz));
    proxyGroup.scale.set(1, 1, 1);
    invalidate();
  }, [invalidate, item.localCuboid, proxyGroup]);

  useEffect(() => {
    const controls = controlsRef.current;
    if (!controls || !proxyGroup) return;
    const onDrag = (event: { value?: unknown }) => {
      const dragging = Boolean(event.value);
      isDraggingRef.current = dragging;
      if (dragging) {
        baseSizeRef.current = item.localCuboid.size_lwh;
        proxyGroup.scale.set(1, 1, 1);
      } else {
        proxyGroup.scale.set(1, 1, 1);
      }
      onDraggingChange(dragging);
      invalidate();
    };
    const dispatcher = controls as unknown as {
      addEventListener: (type: string, listener: (e: { value?: unknown }) => void) => void;
      removeEventListener: (type: string, listener: (e: { value?: unknown }) => void) => void;
    };
    dispatcher.addEventListener('dragging-changed', onDrag);
    return () => dispatcher.removeEventListener('dragging-changed', onDrag);
  }, [invalidate, item.localCuboid.size_lwh, onDraggingChange, proxyGroup, tool]);

  function handleObjectChange() {
    if (!proxyGroup) return;
    const nextCenter: [number, number, number] = [
      proxyGroup.position.x,
      proxyGroup.position.y,
      proxyGroup.position.z,
    ];
    const nextQuat = threeToQuat(new Quaternion().copy(proxyGroup.quaternion));
    const [bl, bw, bh] = baseSizeRef.current;
    const nextSize: [number, number, number] =
      tool === 'scale'
        ? [
            clampPositiveSize(bl * Math.abs(proxyGroup.scale.x)),
            clampPositiveSize(bw * Math.abs(proxyGroup.scale.y)),
            clampPositiveSize(bh * Math.abs(proxyGroup.scale.z)),
          ]
        : [bl, bw, bh];

    const nextGlobal = lidarCuboidToGlobal(
      {
        center: nextCenter,
        size_lwh: nextSize,
        orientation_wxyz: nextQuat,
      },
      frame,
    );
    onTransformGlobal(nextGlobal);
    invalidate();
  }

  return (
    <>
      <group ref={setProxyGroup} />
      {proxyGroup && (
        <TransformControls
          ref={controlsRef}
          object={proxyGroup}
          mode={tool}
          space={tool === 'rotate' ? 'world' : 'local'}
          showX={tool !== 'rotate'}
          showY={tool !== 'rotate'}
          showZ
          size={0.75}
          onObjectChange={handleObjectChange}
        />
      )}
    </>
  );
}
