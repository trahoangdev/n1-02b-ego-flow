import { useState } from 'react';
import { resourceUrl } from '../../shared/api/client';
import type { CameraSample } from '../../shared/types/dataset';

function CameraView({ camera, lidarTimestamp }: { camera: CameraSample; lidarTimestamp: number }) {
  const [failed, setFailed] = useState(false);
  const delta = camera.timestamp_us === null ? null : (camera.timestamp_us - lidarTimestamp) / 1000;
  return <div className="camera-view">
    <header>{camera.channel.replace('CAM_', '')}{delta !== null && <small>{delta.toFixed(1)} ms</small>}</header>
    {camera.available && camera.image_url && !failed
      ? <img src={resourceUrl(camera.image_url)} alt={camera.channel} onError={() => setFailed(true)} />
      : <div className="empty">{failed ? 'Image load failed' : camera.warning ?? 'Image unavailable'}</div>}
  </div>;
}
export function CameraPanel({ cameras, lidarTimestamp, frameId }: { cameras: CameraSample[]; lidarTimestamp: number; frameId: string }) {
  return <section className="panel"><h2>RGB cameras <span>Overlay pending · T04P</span></h2>
    <div className="camera-grid">{cameras.map((camera) => <CameraView key={`${frameId}:${camera.channel}`} camera={camera} lidarTimestamp={lidarTimestamp} />)}</div>
  </section>;
}
