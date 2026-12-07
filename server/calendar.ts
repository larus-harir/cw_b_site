import { Hono } from 'hono';
import { z } from 'zod';
import { seoulDate } from '../shared/catalog';
import type { CalendarEvent } from '../shared/types';
import type { Env } from './auth';
import { date, id, InputError, revision } from './validation';

const time = z.string().regex(/^(?:[01][0-9]|2[0-3]):[0-5][0-9]$/);
const input = z.object({
  id, title: z.string().trim().min(1).max(300), start_on: date, end_on: date,
  start_time: time.nullable(), end_time: time.nullable(), location: z.string().trim().max(300),
  notes: z.string().max(12000), category: z.string().trim().max(80), related_id: id.nullable(),
}).strict().refine(event => event.end_on >= event.start_on &&
  (event.end_time === null || (event.start_time !== null && (
    event.end_on > event.start_on || event.end_time >= event.start_time))));

export const calendar = new Hono<{ Bindings: Env }>().get('/', async c => {
  const filter = z.object({ from: date.optional(), to: date.optional(), q: z.string().trim().max(120).optional(), related: id.optional(),
    offset: z.coerce.number().int().min(0).max(1000000).optional() }).parse(c.req.query());
  const query = filter.q?.normalize() ?? '';
  const from = filter.from ?? (query || filter.related ? '0000-01-01' : seoulDate());
  const to = filter.to ?? '9999-12-31';
  if (to < from) throw new InputError('종료일을 확인해 주세요.');
  const offset = filter.offset ?? 0;
  const { results } = await c.env.DB.prepare(`SELECT * FROM calendar_events WHERE end_on >= ? AND start_on <= ?
    AND (? = '' OR instr(lower(title || ' ' || location || ' ' || notes || ' ' || category),lower(?)) > 0)
    AND (? IS NULL OR related_id=?)
    ORDER BY start_on,start_time,id LIMIT 101 OFFSET ?`).bind(from, to, query, query, filter.related ?? null, filter.related ?? null, offset).all<CalendarEvent>();
  return c.json({ items: results.slice(0, 100), next: results.length > 100 ? offset + 100 : null });
}).get('/days', async c => {
  const { from, to } = z.object({ from: date, to: date }).parse(c.req.query());
  const span = (Date.parse(to) - Date.parse(from)) / 86400000;
  if (span < 0 || span > 42) throw new InputError('월간 달력 범위를 확인해 주세요.');
  const { results } = await c.env.DB.prepare(`WITH RECURSIVE days(day) AS (
    SELECT ?1 UNION ALL SELECT date(day,'+1 day') FROM days WHERE day < ?2
  ) SELECT day, count(e.id) AS count FROM days LEFT JOIN calendar_events e ON day BETWEEN e.start_on AND e.end_on
    GROUP BY day ORDER BY day`).bind(from, to).all<{ day: string; count: number }>();
  return c.json(Object.fromEntries(results.map(row => [row.day,row.count])));
}).put('/:id', async c => {
  if (!c.req.header('content-type')?.startsWith('application/json')) throw new InputError('JSON 요청이 필요합니다.', 415);
  const body = await c.req.json().catch(() => null);
  const { event, expected } = z.object({ event: input, expected: revision.nullable() }).parse(body);
  if (event.id !== id.parse(c.req.param('id'))) throw new InputError('일정 식별자가 일치하지 않습니다.');
  if (event.related_id && !await c.env.DB.prepare('SELECT 1 FROM records WHERE id=? AND deleted_at IS NULL')
    .bind(event.related_id).first()) throw new InputError('연결할 기록을 확인해 주세요.');
  const now = new Date().toISOString();
  const fields = [event.title,event.start_on,event.end_on,event.start_time,event.end_time,event.location,event.notes,event.category,event.related_id];
  const statement = expected === null
    ? c.env.DB.prepare(`INSERT INTO calendar_events(title,start_on,end_on,start_time,end_time,location,notes,category,related_id,updated_at,created_at,id)
        VALUES (?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(id) DO NOTHING RETURNING *`).bind(...fields, now, now, event.id)
    : c.env.DB.prepare(`UPDATE calendar_events SET title=?,start_on=?,end_on=?,start_time=?,end_time=?,location=?,notes=?,category=?,related_id=?,
        updated_at=?,version=version+1 WHERE id=? AND version=? RETURNING *`).bind(...fields, now, event.id, expected);
  const saved = await statement.first<CalendarEvent>();
  if (!saved) throw new InputError('다른 곳에서 변경된 일정입니다. 최신 일정을 다시 열어 주세요.', 409);
  return c.json(saved);
}).delete('/:id', async c => {
  const expected = revision.parse(Number(c.req.query('version')));
  const result = await c.env.DB.prepare('DELETE FROM calendar_events WHERE id=? AND version=?').bind(id.parse(c.req.param('id')), expected).run();
  if (result.meta.changes !== 1) throw new InputError('이미 삭제되었거나 변경된 일정입니다.', 409);
  return c.json({ ok: true });
});
