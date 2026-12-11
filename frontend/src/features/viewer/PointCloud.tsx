import { useMemo } from 'react';
import { decodePositions } from '../../shared/geometry/pointcloud';

export function PointCloud({ buffer }: { buffer: ArrayBuffer }) {
  const positions = useMemo(() => decodePositions(buffer), [buffer]);
  return <points>
    <bufferGeometry>
      <bufferAttribute attach="attributes-position" args={[positions, 3]} />
    </bufferGeometry>
    <pointsMaterial size={0.085} color="#80dcd1" sizeAttenuation />
  </points>;
}
