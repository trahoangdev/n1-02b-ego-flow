import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { getJson, requestJson } from '../../shared/api/client';
import type {
  FrameCuboidItem,
  KeyframeRecord,
  KeyframeWritePayload,
  PropagationResult,
  QcWarning,
  TrackCreatePayload,
  TrackSummary,
  TrackUpdatePayload,
  WarningUpdatePayload,
} from '../../shared/types/annotation';
import { isValidUuid } from '../../stores/workspace.store';

function normalizeTrackSummary(raw: Record<string, unknown>): TrackSummary {
  const id = String(raw.id ?? raw.track_id ?? '');
  return {
    id,
    workspace_id: String(raw.workspace_id ?? ''),
    scene_id: String(raw.scene_id ?? ''),
    class_id: String(raw.class_id ?? 'car'),
    start_frame: Number(raw.start_frame ?? 0),
    end_frame: raw.end_frame === null || raw.end_frame === undefined ? null : Number(raw.end_frame),
    revision: Number(raw.revision ?? raw.track_revision ?? 1),
    keyframe_indices: Array.isArray(raw.keyframe_indices)
      ? raw.keyframe_indices.map(Number)
      : undefined,
    keyframe_frame_ids: Array.isArray(raw.keyframe_frame_ids)
      ? raw.keyframe_frame_ids.map(String)
      : undefined,
  };
}

function normalizeWarning(raw: Record<string, unknown>): QcWarning {
  return {
    id: String(raw.id ?? raw.warning_id ?? ''),
    track_id: String(raw.track_id ?? ''),
    frame_id: String(raw.frame_id ?? ''),
    annotation_id: raw.annotation_id ? String(raw.annotation_id) : null,
    annotation_revision: Number(raw.annotation_revision ?? 1),
    point_count: Number(raw.point_count ?? 0),
    reason: String(raw.reason ?? 'Low LiDAR point count'),
    status: (raw.status as QcWarning['status']) ?? 'unread',
  };
}

export function useWorkspaceTracks(workspaceId: string, sceneId: string | null) {
  const valid = Boolean(sceneId && isValidUuid(workspaceId));
  return useQuery({
    queryKey: ['tracks', workspaceId, sceneId],
    enabled: valid,
    queryFn: async ({ signal }) => {
      const rows = await getJson<Record<string, unknown>[]>(
        `/workspaces/${encodeURIComponent(workspaceId)}/tracks`,
        signal,
      );
      return rows.map(normalizeTrackSummary);
    },
  });
}

export function useTrackKeyframes(trackId: string | null) {
  const valid = Boolean(trackId && isValidUuid(trackId));
  return useQuery({
    queryKey: ['keyframes', trackId],
    enabled: valid,
    queryFn: ({ signal }) =>
      getJson<KeyframeRecord[]>(`/tracks/${encodeURIComponent(trackId!)}/keyframes`, signal),
  });
}

/**
 * Queries ALL eligible tracks (official annotations + transient Previews) at the viewed frame.
 * Never filters by selectedTrackId and never uses previous-frame placeholderData (architecture.md §3).
 */
export function useFrameAnnotations(
  workspaceId: string,
  sceneId: string | null,
  frameId: string | undefined,
) {
  const valid = Boolean(sceneId && frameId && isValidUuid(workspaceId));
  return useQuery({
    queryKey: ['frame-annotations', workspaceId, sceneId, frameId],
    enabled: valid,
    queryFn: ({ signal }) =>
      getJson<FrameCuboidItem[]>(
        `/workspaces/${encodeURIComponent(workspaceId)}/frames/${encodeURIComponent(frameId!)}/annotations`,
        signal,
      ),
  });
}

export function useWorkspaceWarnings(workspaceId: string, sceneId: string | null) {
  const valid = Boolean(sceneId && isValidUuid(workspaceId));
  return useQuery({
    queryKey: ['warnings', workspaceId, sceneId],
    enabled: valid,
    queryFn: async ({ signal }) => {
      const rows = await getJson<Record<string, unknown>[]>(
        `/workspaces/${encodeURIComponent(workspaceId)}/warnings`,
        signal,
      );
      return rows.map(normalizeWarning);
    },
  });
}

export function useCreateTrack(workspaceId: string, sceneId: string | null) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (payload: TrackCreatePayload) => {
      const raw = await requestJson<Record<string, unknown>>('POST', '/tracks', payload);
      return normalizeTrackSummary(raw);
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['tracks', workspaceId, sceneId] });
      void qc.invalidateQueries({ queryKey: ['frame-annotations', workspaceId, sceneId] });
      void qc.invalidateQueries({ queryKey: ['warnings', workspaceId, sceneId] });
    },
  });
}

export function useConfirmKeyframe(workspaceId: string, sceneId: string | null) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({
      trackId,
      frameId,
      payload,
    }: {
      trackId: string;
      frameId: string;
      payload: KeyframeWritePayload;
    }) =>
      requestJson<PropagationResult>(
        'PUT',
        `/tracks/${encodeURIComponent(trackId)}/keyframes/${encodeURIComponent(frameId)}`,
        payload,
      ),
    onSuccess: (_result, vars) => {
      void qc.invalidateQueries({ queryKey: ['tracks', workspaceId, sceneId] });
      void qc.invalidateQueries({ queryKey: ['keyframes', vars.trackId] });
      void qc.invalidateQueries({ queryKey: ['frame-annotations', workspaceId, sceneId] });
      void qc.invalidateQueries({ queryKey: ['warnings', workspaceId, sceneId] });
    },
  });
}

export function useDeleteKeyframe(workspaceId: string, sceneId: string | null) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({
      trackId,
      frameId,
      expectedTrackRevision,
    }: {
      trackId: string;
      frameId: string;
      expectedTrackRevision: number;
    }) =>
      requestJson<PropagationResult>(
        'DELETE',
        `/tracks/${encodeURIComponent(trackId)}/keyframes/${encodeURIComponent(frameId)}?expected_track_revision=${expectedTrackRevision}`,
      ),
    onSuccess: (_result, vars) => {
      void qc.invalidateQueries({ queryKey: ['tracks', workspaceId, sceneId] });
      void qc.invalidateQueries({ queryKey: ['keyframes', vars.trackId] });
      void qc.invalidateQueries({ queryKey: ['frame-annotations', workspaceId, sceneId] });
      void qc.invalidateQueries({ queryKey: ['warnings', workspaceId, sceneId] });
    },
  });
}

export function useUpdateTrack(workspaceId: string, sceneId: string | null) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ trackId, payload }: { trackId: string; payload: TrackUpdatePayload }) =>
      requestJson<PropagationResult>('PATCH', `/tracks/${encodeURIComponent(trackId)}`, payload),
    onSuccess: (_result, vars) => {
      void qc.invalidateQueries({ queryKey: ['tracks', workspaceId, sceneId] });
      void qc.invalidateQueries({ queryKey: ['keyframes', vars.trackId] });
      void qc.invalidateQueries({ queryKey: ['frame-annotations', workspaceId, sceneId] });
      void qc.invalidateQueries({ queryKey: ['warnings', workspaceId, sceneId] });
    },
  });
}

export function useDeleteTrack(workspaceId: string, sceneId: string | null) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({
      trackId,
      expectedTrackRevision,
    }: {
      trackId: string;
      expectedTrackRevision: number;
    }) =>
      requestJson<unknown>(
        'DELETE',
        `/tracks/${encodeURIComponent(trackId)}?expected_track_revision=${expectedTrackRevision}`,
      ),
    onSuccess: (_result, vars) => {
      void qc.invalidateQueries({ queryKey: ['tracks', workspaceId, sceneId] });
      qc.removeQueries({ queryKey: ['keyframes', vars.trackId] });
      void qc.invalidateQueries({ queryKey: ['frame-annotations', workspaceId, sceneId] });
      void qc.invalidateQueries({ queryKey: ['warnings', workspaceId, sceneId] });
    },
  });
}

export function useUpdateWarning(workspaceId: string, sceneId: string | null) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ warningId, payload }: { warningId: string; payload: WarningUpdatePayload }) =>
      requestJson<Record<string, unknown>>(
        'PATCH',
        `/warnings/${encodeURIComponent(warningId)}`,
        payload,
      ),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['warnings', workspaceId, sceneId] });
    },
  });
}

export function useExportWorkspace(workspaceId: string) {
  return useMutation({
    mutationFn: () =>
      requestJson<Record<string, unknown>>(
        'POST',
        `/workspaces/${encodeURIComponent(workspaceId)}/export`,
      ),
  });
}
