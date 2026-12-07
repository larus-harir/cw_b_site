import { ArrowDown, ArrowUp } from 'lucide-react';
import type { PhotoFile } from '../shared/types';
import { assetUrl } from './client';

export function PublicationPhotos({ choices, selected, previous, disabled, onChange }: {
  choices: PhotoFile[]; selected: string[]; previous?: { slug: string; images?: string[] };
  disabled: boolean; onChange: (images: string[]) => void;
}) {
  const ids = [...new Set([...selected, ...choices.map(asset => asset.id)])];
  function move(id: string, to: number) {
    const ordered = selected.filter(item => item !== id);
    ordered.splice(to, 0, id);
    onChange(ordered);
  }
  if (!ids.length) return null;
  return <ol className="publish-photos">{ids.map(id => {
    const asset = choices.find(item => item.id === id);
    const previousIndex = previous?.images?.indexOf(id) ?? -1;
    const src = asset ? assetUrl(id, true) : previous && previousIndex >= 0 ? '/api/public/' + previous.slug + '/image/' + previousIndex : undefined;
    const index = selected.indexOf(id);
    const name = asset?.name ?? '기존 공개 이미지 ' + (previousIndex + 1);
    return <li key={id} data-selected={index >= 0}>
      {src && <img src={src} alt="" loading="lazy" />}
      <label className="checkbox"><input type="checkbox" checked={index >= 0} aria-label={name}
        disabled={disabled || (index < 0 && selected.length >= 20)} onChange={event => onChange(event.target.checked
          ? [...selected, id] : selected.filter(item => item !== id))} />
        <span className="publish-photo-name">{name}</span></label>
      {index < 0 ? <small>공개 제외</small> : <div className="publish-photo-order">
        <small>{index === 0 ? '대표 이미지' : (index + 1) + '번째'}</small>
        {index > 0 && <button type="button" className="plain" disabled={disabled} aria-label={name + ' 대표 이미지로 지정'} onClick={() => move(id, 0)}>대표로</button>}
        {selected.length > 1 && <>
          <button type="button" className="icon-button" title="공개 이미지 위로" aria-label={name + ' 순서 위로'} disabled={disabled || index === 0} onClick={() => move(id, index - 1)}><ArrowUp size={15} /></button>
          <button type="button" className="icon-button" title="공개 이미지 아래로" aria-label={name + ' 순서 아래로'} disabled={disabled || index === selected.length - 1} onClick={() => move(id, index + 1)}><ArrowDown size={15} /></button>
        </>}
      </div>}
    </li>;
  })}</ol>;
}
