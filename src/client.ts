import { useEffect, useState } from 'react';
import type { RecordInput, RecordSummary } from '../shared/types';

export class RequestError extends Error {
  constructor(message: string, readonly status: number) { super(message); }
}
export async function request<T>(path: string, init?: RequestInit): Promise<T> {
  return (await fetchChecked(path, init)).json();
}
export async function fetchChecked(path: string, init?: RequestInit) {
  const response = await fetch(path, { ...init, credentials: 'same-origin' });
  if (!response.ok) {
    const error = await response.json().catch(() => ({})) as { error?: string };
    throw new RequestError(error.error ?? '요청을 처리할 수 없습니다.', response.status);
  }
  return response;
}
export const owner = '/api/owner';
export const json = (method: string, value: unknown): RequestInit => ({
  method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(value),
});
export function useLoad<T>(path?: string) {
  const [state, setState] = useState<{ path?: string; data?: T; error?: string; code?: number; loading: boolean }>({ path, loading: Boolean(path) });
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (!path) { setState({ loading: false }); return; }
    const controller = new AbortController();
    setState({ path, loading: true });
    request<T>(path, { signal: controller.signal })
      .then(data => { if (!controller.signal.aborted) setState({ path, data, loading: false }); })
      .catch(error => {
        if (!controller.signal.aborted) setState({ path, error: error.message, code: error.status, loading: false });
      });
    return () => controller.abort();
  }, [path, tick]);
  const current = state.path === path ? state : { loading: Boolean(path), data: undefined, error: undefined, code: undefined };
  return { ...current, refresh: () => setTick(value => value + 1) };
}

export type RecordPage = { items: RecordSummary[]; next: number | null };
export const listPath = (filters: Record<string, string | number | undefined>) => owner + '/records?' +
  new URLSearchParams(Object.entries(filters).filter((entry): entry is [string, string | number] => entry[1] !== undefined && entry[1] !== '')
    .map(([key, value]) => [key, String(value)]));
export const dateLabel = (value: string) => new Intl.DateTimeFormat('ko-KR', {
  timeZone: 'Asia/Seoul', year: 'numeric', month: 'short', day: 'numeric',
}).format(new Date(value.length === 10 ? value + 'T00:00:00+09:00' : value));
export const message = (error: unknown) => error instanceof Error ? error.message : '작업에 실패했습니다.';
export const assetUrl = (id: string, small = false) => `${owner}/files/${id}${small ? '?thumb=1' : ''}`;
export function download(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}
export function recordInput(record: RecordInput): RecordInput {
  const { id, kind, title, body, year, happened_on, category_id, pinned, favorite, details, tags, links, files, album } = record;
  return { id, kind, title, body, year, happened_on, category_id, pinned, favorite, details, tags, links, files, album };
}
