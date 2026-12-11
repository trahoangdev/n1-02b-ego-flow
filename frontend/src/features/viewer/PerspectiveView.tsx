import { Canvas } from '@react-three/fiber';
import { OrbitControls } from '@react-three/drei';
import { PointCloud } from './PointCloud';

export function PerspectiveView({ buffer }: { buffer: ArrayBuffer }) {
  return <Canvas camera={{ position: [-15, -24, 17], up: [0, 0, 1], fov: 55, near: 0.1, far: 1000 }}
    dpr={[1, 1.5]} frameloop="demand" fallback={<p>WebGL unavailable.</p>}>
    <color attach="background" args={['#0a1520']} />
    <gridHelper args={[80, 40, '#40586b', '#23394b']} rotation={[Math.PI / 2, 0, 0]} position={[0, 0, -1.6]} />
    <axesHelper args={[3]} />
    <PointCloud buffer={buffer} />
    <OrbitControls makeDefault target={[8, 0, 0]} />
  </Canvas>;
}
