import { useQuery } from '@tanstack/react-query';
import { getJson, getBinary } from '../../shared/api/client';
import type { FrameDetail, FrameSummary, Health, Scene } from '../../shared/types/dataset';

export const useHealth = () => useQuery({ queryKey: ['health'], queryFn: ({ signal }) => getJson<Health>('/health', signal) });
export const useScenes = () => useQuery({ queryKey: ['scenes'], queryFn: ({ signal }) => getJson<Scene[]>('/scenes', signal) });
export const useFrames = (sceneId: string | null) => useQuery({ queryKey: ['frames', sceneId], enabled: !!sceneId,
  queryFn: ({ signal }) => getJson<FrameSummary[]>(`/scenes/${encodeURIComponent(sceneId!)}/frames`, signal) });
export const useFrame = (frameId: string | undefined) => useQuery({ queryKey: ['frame', frameId], enabled: !!frameId,
  queryFn: ({ signal }) => getJson<FrameDetail>(`/frames/${encodeURIComponent(frameId!)}`, signal) });
export const usePointCloud = (frame: FrameDetail | undefined) => useQuery({ queryKey: ['points', frame?.id], enabled: !!frame,
  gcTime: 20_000, queryFn: ({ signal }) => getBinary(frame!.pointcloud_url, signal) });
