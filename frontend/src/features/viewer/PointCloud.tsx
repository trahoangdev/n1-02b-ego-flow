import { useEffect, useMemo } from 'react';
import { BufferAttribute, BufferGeometry } from 'three';
import type { ThreeEvent } from '@react-three/fiber';
import {
  computePointCloudColors,
  decodePointCloud,
  type PointColorMode,
} from '../../shared/geometry/pointcloud';
import type { Vec3 } from '../../shared/types/dataset';

export function PointCloud({
  buffer,
  positions: externalPositions,
  intensities: externalIntensities,
  pointSize = 0.085,
  colorMode = 'height',
  groundZ = -1.5,
  interactive = false,
  onPickPoint,
  onDoubleClickPoint,
}: {
  buffer?: ArrayBuffer;
  positions?: Float32Array;
  intensities?: Float32Array;
  pointSize?: number;
  colorMode?: PointColorMode;
  groundZ?: number;
  interactive?: boolean;
  onPickPoint?: (point: Vec3) => void;
  onDoubleClickPoint?: (point: Vec3) => void;
}) {
  const decoded = useMemo(() => {
    if (externalPositions) {
      return { positions: externalPositions, intensities: externalIntensities };
    }
    if (buffer) {
      const d = decodePointCloud(buffer);
      return { positions: d.positions, intensities: d.intensities };
    }
    return { positions: new Float32Array(0), intensities: undefined };
  }, [buffer, externalIntensities, externalPositions]);

  const colors = useMemo(
    () => computePointCloudColors(decoded.positions, decoded.intensities, colorMode, groundZ),
    [colorMode, decoded.intensities, decoded.positions, groundZ],
  );

  const geometry = useMemo(() => {
    const geo = new BufferGeometry();
    geo.setAttribute('position', new BufferAttribute(decoded.positions, 3));
    geo.setAttribute('color', new BufferAttribute(colors, 3));
    geo.computeBoundingSphere();
    return geo;
  }, [colors, decoded.positions]);

  useEffect(() => {
    return () => {
      geometry.dispose();
    };
  }, [geometry]);

  function handleClick(event: ThreeEvent<MouseEvent>) {
    if (!interactive || !onPickPoint) return;
    event.stopPropagation();
    const p = event.point;
    onPickPoint([p.x, p.y, p.z]);
  }

  function handleDoubleClick(event: ThreeEvent<MouseEvent>) {
    if (!onDoubleClickPoint) return;
    event.stopPropagation();
    const p = event.point;
    onDoubleClickPoint([p.x, p.y, p.z]);
  }

  return (
    <points
      geometry={geometry}
      onClick={interactive ? handleClick : undefined}
      onDoubleClick={onDoubleClickPoint ? handleDoubleClick : undefined}
    >
      <pointsMaterial size={pointSize} vertexColors sizeAttenuation />
    </points>
  );
}
