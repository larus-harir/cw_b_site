import { parse } from 'exifr';
import type { Detail, PhotoFile } from '../shared/types';
import { owner, request } from './client';

export async function imageBlob(source: Blob, max: number, mime: 'image/webp' | 'image/png', quality = 0.82) {
  const bitmap = await createImageBitmap(source).catch(() => {
    throw new Error('이미지를 열 수 없습니다. 파일이 손상되었거나 지원하지 않는 형식입니다.');
  });
  try {
    const ratio = Math.min(1, max / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(bitmap.width * ratio));
    canvas.height = Math.max(1, Math.round(bitmap.height * ratio));
    canvas.getContext('2d')?.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    return await new Promise<Blob>((resolve, reject) => canvas.toBlob(blob => blob
      ? resolve(blob) : reject(new Error('이미지를 변환할 수 없습니다.')), mime, quality));
  } finally { bitmap.close(); }
}
export async function uploadFile(file: File) {
  if (file.size > 8 * 1024 * 1024) throw new Error('원본 파일 제한은 8 MiB입니다.');
  const form = new FormData();
  form.append('original', file);
  if (file.type.startsWith('image/')) form.append('thumbnail', await imageBlob(file, 640, 'image/webp'), 'preview.webp');
  return request<PhotoFile>(owner + '/files', { method: 'POST', body: form });
}
export async function metadata(file: File): Promise<{ details: Detail; happened_on: string | null }> {
  const raw = await parse(file, ['DateTimeOriginal','Make','Model','LensModel','ISO']).catch(() => null);
  const date = raw?.DateTimeOriginal;
  const happened_on = date instanceof Date && !Number.isNaN(date.getTime()) ? [
    date.getFullYear(), String(date.getMonth() + 1).padStart(2, '0'), String(date.getDate()).padStart(2, '0'),
  ].join('-') : null;
  return { details: { camera: [raw?.Make, raw?.Model].filter(Boolean).join(' '), lens: raw?.LensModel ?? null, iso: raw?.ISO ?? null }, happened_on };
}
