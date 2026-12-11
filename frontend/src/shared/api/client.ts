const apiBase = (import.meta.env.VITE_API_BASE || '/api/v1').replace(/\/$/, '');
export function resourceUrl(path: string) {
  if (!path.startsWith('/api/v1/')) throw new Error('Expected same API resource path');
  return apiBase + path.slice('/api/v1'.length);
}
export async function getJson<T>(path: string, signal?: AbortSignal): Promise<T> {
  const response = await fetch(`${apiBase}${path}`, { signal });
  if (!response.ok) throw new Error(`API request failed (${response.status})`);
  return response.json() as Promise<T>;
}
export async function getBinary(path: string, signal?: AbortSignal): Promise<ArrayBuffer> {
  const response = await fetch(resourceUrl(path), { signal });
  if (!response.ok) throw new Error(`Point cloud request failed (${response.status})`);
  return response.arrayBuffer();
}
