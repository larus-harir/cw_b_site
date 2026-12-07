import { catalog, type Kind } from '../shared/catalog';
import { books } from '../shared/scripture';
import type { RecordInput } from '../shared/types';

export const requiredFields: Partial<Record<Kind, string[]>> = {
  review: ['work_id'], goal_log: ['goal_id'], entry: ['tracker_id', 'value'],
  scripture: ['book', 'chapter'], space_entry: ['space_id'],
};
export type FieldIssue = { field: string; message: string };

export function recordIssue(record: RecordInput, newWork: boolean): FieldIssue | undefined {
  if (newWork && !record.title.trim()) return { field: 'title', message: '작품명을 입력해 주세요.' };
  if (record.kind === 'goal' && !record.title.trim()) return { field: 'title', message: '목표명을 입력해 주세요.' };
  if (record.kind === 'study_note' && !record.title.trim() && !record.details.project_id && !String(record.details.topic ?? '').trim()) {
    return { field: 'topic', message: '탐구 주제를 입력하거나 학습 프로젝트를 선택해 주세요.' };
  }
  if (['goal','reflection'].includes(record.kind) && record.year == null) return { field: 'year', message: '기록할 연도를 선택해 주세요.' };
  for (const field of catalog[record.kind].fields) {
    const value = record.details[field.key];
    if (requiredFields[record.kind]?.includes(field.key) && (value == null || value === '')) {
      return { field: field.key, message: field.relation || field.key === 'book' ? field.label + '을(를) 선택해 주세요.' : field.label + '을(를) 입력해 주세요.' };
    }
    if (field.type === 'number' && typeof value === 'number' && (!Number.isFinite(value) || value < (field.min ?? -1e12) || value > (field.max ?? 1e12))) {
      return { field: field.key, message: field.label + '에 허용되는 범위의 수치를 입력해 주세요.' };
    }
    if (field.type === 'url' && typeof value === 'string' && value && !/^https?:\/\//i.test(value)) {
      return { field: field.key, message: field.label + '에 http:// 또는 https:// 주소를 입력해 주세요.' };
    }
  }
  if (record.kind === 'scripture' && (!Number.isInteger(record.details.chapter) || Number(record.details.chapter) > (books[String(record.details.book)] ?? 0))) {
    return { field: 'chapter', message: '선택한 성경 권의 장 범위를 확인해 주세요.' };
  }
}
