import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Providers } from '../../../src/app/providers';
import { AnnotationPage } from '../../../src/pages/AnnotationPage';
import type { Annotation } from '../../../src/shared/types/annotation';
import '../../../src/styles/index.css';

declare global {
  interface Window {
    cameraTestAnnotations?: Annotation[];
  }
}

const box: Annotation = {
  id: 'annotation', track_id: 'track-fixture', frame_id: 'demo-000', source: 'keyframe',
  cuboid: { coordinate_system: 'global', center: [0, 0, 10], size_lwh: [4, 2, 2], orientation_wxyz: [1, 0, 0, 0] },
  revision: 1, review_status: 'pending',
};

function Fixture() {
  const [edit, setEdit] = useState(false);
  const offlineAnnotations = window.cameraTestAnnotations;
  return <Providers>
    {offlineAnnotations ? <p>Offline nuScenes camera test</p>
      : <button type="button" onClick={() => setEdit(true)}>Move shared draft</button>}
    <AnnotationPage cuboids={offlineAnnotations ?? [box]} draft={edit ? {
      frame_id: box.frame_id, track_id: box.track_id,
      cuboid: { ...box.cuboid, center: [4, 0, 10], size_lwh: [3, 2, 2], orientation_wxyz: [0, 0, 0, 1] },
    } : undefined} />
  </Providers>;
}

createRoot(document.getElementById('root')!).render(<Fixture />);
