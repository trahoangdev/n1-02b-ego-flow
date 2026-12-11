import { useEffect } from 'react';
import { useHealth, useScenes, useFrames, useFrame, usePointCloud } from '../features/dataset/dataset.api';
import { PerspectiveView } from '../features/viewer/PerspectiveView';
import { CameraPanel } from '../features/camera/CameraPanel';
import { FrameNavigator } from '../features/timeline/FrameNavigator';
import { useWorkspaceStore } from '../stores/workspace.store';
import type { Annotation, Preview } from '../shared/types/annotation';
import type { CameraDraft } from '../features/camera/CameraPanel';

export function AnnotationPage({ cuboids, draft }: {
  cuboids?: readonly (Annotation | Preview)[]; draft?: CameraDraft | null;
}) {
  const { sceneId, frameIndex, selectScene, goToFrame, selectedTrackId, selectTrack } = useWorkspaceStore();
  const health = useHealth();
  const scenes = useScenes();
  useEffect(() => {
    if (!sceneId && scenes.data?.[0]) selectScene(scenes.data[0].id);
  }, [sceneId, scenes.data, selectScene]);
  const frames = useFrames(sceneId);
  const current = frames.data?.[frameIndex];
  const frame = useFrame(current?.id);
  const points = usePointCloud(frame.data);
  const error = health.error || scenes.error || frames.error || frame.error || points.error;
  return <div className="workspace">
    <header className="topbar">
      <div><strong className="brand">EgoFlow</strong><span className="tag">N1-02B · Starter v0.1</span></div>
      <label>Scene <select aria-label="Scene" value={sceneId ?? ''} onChange={(e) => selectScene(e.target.value)}>
        <option value="" disabled>Select scene</option>
        {scenes.data?.map((scene) => <option key={scene.id} value={scene.id}>{scene.name}</option>)}
      </select></label>
      <span className="tag">{health.data ? `API online · ${health.data.dataset_mode}` : 'API not connected'}</span>
    </header>
    <aside className="notice">Read-only dataset browser. Camera overlays use shared frame cuboids when supplied by the annotation workspace.</aside>
    {error && <div role="alert" className="error">{error.message}. Check backend and dataset configuration.</div>}
    <main className="workspace-grid">
      <div className="main-column">
        <section className="panel"><h2>3D perspective <span>LiDAR · meters · Z up</span></h2>
          <div className="viewer" data-testid="viewer">{points.data && frame.data ? <PerspectiveView key={frame.data.id} buffer={points.data} /> : <div className="empty">{error ? 'Point cloud unavailable' : 'Loading frame…'}</div>}</div>
          <div className="meta">{frame.data ? `${frame.data.id} · ${frame.data.timestamp_us} µs · ${points.data ? points.data.byteLength / 16 : 0} points` : 'No frame loaded'}</div>
        </section>
        <section className="ortho-grid">{['Top / BEV', 'Front', 'Side'].map((name) => <div className="panel" key={name}><h2>{name}</h2><div className="empty">T03 · Orthographic editor pending</div></div>)}</section>
        {frame.data && <CameraPanel cameras={frame.data.cameras} frameId={frame.data.id}
          lidarTimestamp={frame.data.timestamp_us} cuboids={cuboids} draft={draft}
          selectedTrackId={selectedTrackId} onSelectTrack={selectTrack} />}
      </div>
      <aside className="sidebar">
        <section className="panel"><h2>Track manager</h2><p className="empty">T02 / T03 · Persistent track list pending</p></section>
        <section className="panel"><h2>Object details</h2><p className="empty">T03 / T04 · Cuboid editor and Set Keyframe pending</p></section>
        <section className="panel"><h2>QC notifications</h2><p className="empty">T06 · Review queue pending</p></section>
        <section className="panel"><h2>Save &amp; export</h2><p className="empty">T07 · No annotation writes enabled</p></section>
      </aside>
    </main>
    <footer className="panel"><FrameNavigator index={frameIndex} count={frames.data?.length ?? 0} onChange={goToFrame} /></footer>
  </div>;
}
