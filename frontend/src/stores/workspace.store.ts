import { create } from 'zustand';

type WorkspaceState = {
  sceneId: string | null; frameIndex: number; selectedTrackId: string | null;
  selectScene: (id: string) => void;
  goToFrame: (index: number) => void;
  selectTrack: (id: string | null) => void;
};
export const useWorkspaceStore = create<WorkspaceState>((set) => ({
  sceneId: null, frameIndex: 0, selectedTrackId: null,
  selectScene: (id) => set((state) => state.sceneId === id ? state :
    { sceneId: id, frameIndex: 0, selectedTrackId: null }),
  goToFrame: (index) => set({ frameIndex: Math.max(0, Math.trunc(index)) }),
  selectTrack: (id) => set({ selectedTrackId: id }),
}));
