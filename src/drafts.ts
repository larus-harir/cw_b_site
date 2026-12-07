import { kindList } from '../shared/catalog';
import type { RecordInput } from '../shared/types';
import { editUrl, newUrl } from './navigation';

export const draftPrefix = 'cw_b_site:draft:';
export type WorkDraft = { id: string; creator: string };
export type Draft = { value: RecordInput; version: number | null; work?: WorkDraft; updatedAt?: string };
export type DraftEntry = { key: string; raw: string; value: Draft; href: string };
const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;

export function draftKey(recordId?: string, token?: string | null) {
  if (token && uuid.test(token)) return draftPrefix + (recordId ? recordId + ':' : 'new:') + token;
  return draftPrefix + (recordId ?? location.search);
}

function entry(key: string): DraftEntry | undefined {
  const raw = localStorage.getItem(key);
  if (!raw) return;
  try {
    const data: Draft = JSON.parse(raw);
    const value = data?.value;
    if (!value || !uuid.test(value.id) || !kindList.includes(value.kind) ||
      typeof value.title !== 'string' || typeof value.body !== 'string' ||
      !Array.isArray(value.files) || !Array.isArray(value.tags) || !Array.isArray(value.links) || !Array.isArray(value.album) ||
      !value.details || typeof value.details !== 'object' ||
      (data.version !== null && (!Number.isInteger(data.version) || data.version < 1))) return;
    const suffix = key.slice(draftPrefix.length);
    const [record, token] = suffix.split(':');
    const href = token && uuid.test(token)
      ? record === 'new' ? newUrl(value.kind, { draft: token }) : uuid.test(record) && record === value.id ? editUrl(record) + '?draft=' + token : undefined
      : !suffix || suffix.startsWith('?') ? '/app/new' + suffix
        : suffix === value.id ? editUrl(value.id) : undefined;
    return href ? { key, raw, value: data, href } : undefined;
  } catch { return undefined; }
}

export function readDraft(key: string) {
  try { return entry(key); }
  catch { return undefined; }
}

export function listDrafts() {
  try {
    return Object.keys(localStorage).filter(key => key.startsWith(draftPrefix))
      .flatMap(key => {
        const item = entry(key);
        return item ? [item] : [];
      }).sort((a,b) => (b.value.updatedAt ?? '').localeCompare(a.value.updatedAt ?? ''));
  } catch { return []; }
}

export function ownsDraft(key: string, raw: string | undefined) {
  return localStorage.getItem(key) === (raw ?? null);
}

export function clearDraft(key: string, raw: string | undefined) {
  try { if (raw && ownsDraft(key, raw)) localStorage.removeItem(key); }
  catch { /* Storage may be unavailable. */ }
}
