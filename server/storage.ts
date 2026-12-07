import type { Env } from './auth';
import { InputError } from './validation';

export const storageWarning = 8_000_000_000;
export const imageCapacity = 9_000_000_000;
const refreshInterval = 15 * 60 * 1000;
// Keep room for D1 and file requests within the Worker subrequest limit.
const pageBudget = 35;
type Usage = { bytes: number; objects: number; revision: number; measured_at: string | null };

async function readUsage(db: D1Database) {
  const row = await db.prepare('SELECT bytes,objects,revision,measured_at FROM r2_usage WHERE singleton=1').first<Usage>();
  if (!row) throw new InputError('R2 저장 용량 초기화가 필요합니다.', 503);
  return row;
}

export async function measureStorage(env: Env, force = false) {
  const current = await readUsage(env.DB);
  if (!force && current.measured_at && Date.now() - Date.parse(current.measured_at) < refreshInterval) return current;
  let cursor: string | undefined;
  let bytes = 0;
  let objects = 0;
  for (let page = 0; page < pageBudget; page++) {
    const listing: R2Objects = await env.FILES.list({ cursor, limit: 1000 });
    objects += listing.objects.length;
    for (const object of listing.objects) bytes += object.size;
    if (!listing.truncated) {
      // Include ongoing reservations even if their objects were visible during listing.
      // A write that starts or finishes during listing invalidates this update.
      await env.DB.prepare(`UPDATE r2_usage SET bytes=?+pending_bytes, objects=?+pending_objects,
        measured_at=?, revision=revision+1 WHERE singleton=1 AND revision=?`)
        .bind(bytes, objects, new Date().toISOString(), current.revision).run();
      const updated = await readUsage(env.DB);
      if (updated.measured_at) return updated;
      break;
    }
    cursor = listing.cursor;
  }
  if (!force && current.measured_at) return readUsage(env.DB);
  throw new InputError('R2 전체 사용량을 이 요청에서 확인할 수 없습니다.', 503);
}

export async function withStorageWrite<T>(
  env: Env, bytes: number, objects: number, image: boolean, write: () => Promise<T>,
): Promise<T> {
  const current = await readUsage(env.DB);
  if (!current.measured_at || (image && Date.now() - Date.parse(current.measured_at) >= refreshInterval)) {
    await measureStorage(env);
  }
  const reserved = await env.DB.prepare(`UPDATE r2_usage SET bytes=bytes+?1, objects=objects+?2,
    pending_bytes=pending_bytes+?1, pending_objects=pending_objects+?2, revision=revision+1
    WHERE singleton=1 AND measured_at IS NOT NULL AND (?3=0 OR (bytes < ?4 AND bytes+?1 <= ?4))`)
    .bind(bytes, objects, Number(image), imageCapacity).run();
  if (!reserved.meta.changes) throw new InputError('R2 이미지 저장 한도(9GB)에 도달했거나 이 이미지로 한도를 초과합니다.', 413);
  try {
    return await write();
  } finally {
    await env.DB.prepare(`UPDATE r2_usage SET pending_bytes=pending_bytes-?, pending_objects=pending_objects-?,
      revision=revision+1 WHERE singleton=1`).bind(bytes, objects).run();
  }
}
