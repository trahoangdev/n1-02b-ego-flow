const apiBase = (import.meta.env.VITE_API_BASE || '/api/v1').replace(/\/$/, '');

export class ApiError extends Error {
  readonly status: number;
  readonly code: string | null;
  readonly task: string | null;
  readonly details: Record<string, unknown> | null;

  constructor(
    status: number,
    message: string,
    options?: { code?: string | null; task?: string | null; details?: Record<string, unknown> | null },
  ) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = options?.code ?? null;
    this.task = options?.task ?? null;
    this.details = options?.details ?? null;
  }

  get isNotImplemented(): boolean {
    return this.status === 501 || this.code === 'NOT_IMPLEMENTED';
  }

  get isConflict(): boolean {
    return this.status === 409;
  }
}

export function resourceUrl(path: string) {
  if (!path.startsWith('/api/v1/')) throw new Error('Expected same API resource path');
  return apiBase + path.slice('/api/v1'.length);
}

async function buildApiError(response: Response, fallbackPrefix: string): Promise<ApiError> {
  try {
    const body = (await response.json()) as { detail?: unknown };
    const detail = body?.detail;
    if (typeof detail === 'string') {
      return new ApiError(response.status, `${fallbackPrefix} (${response.status}): ${detail}`);
    }
    if (detail && typeof detail === 'object' && !Array.isArray(detail)) {
      const record = detail as Record<string, unknown>;
      const code = typeof record.code === 'string' ? record.code : null;
      const task = typeof record.task === 'string' ? record.task : null;
      const message =
        typeof record.message === 'string'
          ? record.message
          : code === 'NOT_IMPLEMENTED'
            ? `Endpoint pending implementation${task ? ` (${task})` : ''}`
            : `${fallbackPrefix} (${response.status})`;
      return new ApiError(response.status, message, { code, task, details: record });
    }
    if (Array.isArray(detail) && detail.length > 0) {
      const first = detail[0] as { msg?: string };
      const msg = typeof first?.msg === 'string' ? first.msg : 'Validation error';
      return new ApiError(response.status, `${fallbackPrefix} (${response.status}): ${msg}`, {
        code: 'VALIDATION_ERROR',
      });
    }
  } catch {
    // Non-JSON error body; fall through to status-only ApiError.
  }
  return new ApiError(response.status, `${fallbackPrefix} (${response.status})`);
}

export async function getJson<T>(path: string, signal?: AbortSignal): Promise<T> {
  const response = await fetch(`${apiBase}${path}`, { signal });
  if (!response.ok) throw await buildApiError(response, 'API request failed');
  return response.json() as Promise<T>;
}

export async function requestJson<T>(
  method: 'POST' | 'PUT' | 'PATCH' | 'DELETE',
  path: string,
  body?: unknown,
  signal?: AbortSignal,
): Promise<T> {
  const response = await fetch(`${apiBase}${path}`, {
    method,
    headers: body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
    body: body !== undefined ? JSON.stringify(body) : undefined,
    signal,
  });
  if (!response.ok) throw await buildApiError(response, 'API request failed');
  if (response.status === 204) return undefined as T;
  const text = await response.text();
  return (text ? JSON.parse(text) : undefined) as T;
}

export async function getBinary(path: string, signal?: AbortSignal): Promise<ArrayBuffer> {
  const response = await fetch(resourceUrl(path), { signal });
  if (!response.ok) throw await buildApiError(response, 'Point cloud request failed');
  return response.arrayBuffer();
}
