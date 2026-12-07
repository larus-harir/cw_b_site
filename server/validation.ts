import { books } from '../shared/scripture';
import { z } from 'zod';
import { catalog, kindList, type Kind } from '../shared/catalog';
import type { RecordInput } from '../shared/types';

export const id = z.uuid();
export const year = z.number().int().min(1900).max(9999);
export const date = z.iso.date();
export const tag = z.string().trim().normalize().min(1).max(50);
export const revision = z.number().int().positive();
export const visibility = z.enum(['public', 'unlisted']);
export const uniqueIds = (max: number) => z.array(id).max(max).refine(items => new Set(items).size === items.length);
const input = z.object({
  id, kind: z.enum(kindList), title: z.string().trim().max(300), body: z.string().max(250_000),
  year: year.nullable(), happened_on: date.nullable(), category_id: id.nullable(),
  pinned: z.boolean(), favorite: z.boolean(), tags: z.array(tag).max(20),
  links: uniqueIds(30), files: uniqueIds(20), album: uniqueIds(70),
  details: z.record(z.string(), z.union([z.string().max(12_000), z.number(), z.null()])),
}).strict();

export function validateRecord(value: unknown): RecordInput {
  const record = input.parse(value);
  const fields = catalog[record.kind].fields;
  for (const key of Object.keys(record.details)) {
    if (!fields.some(field => field.key === key)) throw new InputError('지원하지 않는 항목입니다.');
  }
  for (const field of fields) {
    const candidate = record.details[field.key];
    if (candidate === null || candidate === undefined || candidate === '') {
      record.details[field.key] = null;
      continue;
    }
    if (field.type === 'number') {
      record.details[field.key] = z.number().min(field.min ?? -1e12).max(field.max ?? 1e12).parse(candidate);
    } else {
      const text = z.string().trim().max(field.type === 'long' ? 12_000 : 2_000).parse(candidate);
      if (field.type === 'date') date.parse(text);
      if (field.type === 'relation') id.parse(text);
      if (field.type === 'url') z.url({ protocol: /^https?$/ }).parse(text);
      if (field.options && !field.options.includes(text)) throw new InputError('선택값을 확인해 주세요.');
      record.details[field.key] = text;
    }
  }
  const required: Partial<Record<Kind, string[]>> = {
    review: ['work_id'], goal_log: ['goal_id'],
    entry: ['tracker_id', 'value'], scripture: ['book', 'chapter'], space_entry: ['space_id'],
  };
  if (required[record.kind]?.some(key => record.details[key] == null)) throw new InputError('필수 연결 또는 수치를 입력해 주세요.');
  if (record.kind === 'study_note' && !record.details.project_id && !record.details.topic && !record.title) throw new InputError('학습 프로젝트 또는 탐구 주제를 입력해 주세요.');
  if ((record.kind === 'goal' || record.kind === 'reflection') && record.year === null) throw new InputError('연도를 선택해 주세요.');
  if (record.kind !== 'album' && record.album.length) throw new InputError('앨범에만 사진 순서를 지정할 수 있습니다.');
  if (record.links.includes(record.id)) throw new InputError('같은 기록을 연결할 수 없습니다.');
  if (record.kind === 'scripture' && (!Number.isInteger(record.details.chapter) || Number(record.details.chapter) > (books[String(record.details.book)] ?? 0))) throw new InputError('성경 권과 장 범위를 확인해 주세요.');
  record.tags = [...new Set(record.tags)];
  return record;
}

export class InputError extends Error { constructor(message: string, readonly status = 400) { super(message); } }
