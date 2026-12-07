import type { homeSections, Kind, Space } from './catalog';

export type Detail = Record<string, string | number | null>;
export type Visibility = 'unlisted' | 'public';
export type Section = (typeof homeSections)[number];
export type PhotoFile = { id: string; name: string; mime: string; size: number; thumbnail: boolean };
export type RecordInput = {
  id: string; kind: Kind; title: string; body: string; year: number | null;
  happened_on: string | null; category_id: string | null;
  pinned: boolean; favorite: boolean; details: Detail; tags: string[];
  links: string[]; files: string[]; album: string[];
};
export type SiteRecord = RecordInput & {
  version: number; created_at: string; updated_at: string; deleted_at: string | null;
  assets: PhotoFile[]; publication: { slug: string; visibility: Visibility; published_at: string } | null;
};
export type RecordSummary = Pick<SiteRecord, 'id' | 'kind' | 'title' | 'body' | 'version' | 'year' | 'updated_at' | 'happened_on' | 'pinned' | 'favorite' | 'deleted_at' | 'details' | 'tags' | 'assets' | 'category_id'>;
export type Category = { id: string; space: Space; name: string };
export type Settings = { sections: Section[]; publicEnabled: boolean };
export type Bootstrap = { authMode: 'passkey' | 'access'; settings: Settings; years: number[]; categories: Category[]; tags: string[] };
