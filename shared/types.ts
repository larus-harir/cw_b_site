import type { PublicHome, publicKinds } from './public-feed';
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
  related_title?: string | null; assets: PhotoFile[]; publication: { slug: string; visibility: Visibility; published_at: string; images?: string[]; legacyImage?: boolean } | null;
};
export type RecordSummary = Pick<SiteRecord, 'id' | 'kind' | 'title' | 'body' | 'version' | 'year' | 'updated_at' | 'happened_on' | 'pinned' | 'favorite' | 'deleted_at' | 'details' | 'tags' | 'assets' | 'category_id' | 'related_title'> & { snippet?: string; publication_visibility?: Visibility | null; publication_paused?: number };
export type Category = { id: string; space: Space; name: string };
export type Settings = { sections: Section[]; publicEnabled: boolean };
export type Bootstrap = { authMode: 'passkey' | 'access'; settings: Settings & { publicHome: PublicHome; focusYear: number | null }; years: number[]; goalYears: number[]; categories: Category[]; tags: string[] };

export type CalendarInput = {
  id: string; title: string; start_on: string; end_on: string;
  start_time: string | null; end_time: string | null;
  location: string; notes: string; category: string; related_id: string | null;
};
export type CalendarEvent = CalendarInput & { version: number };

export type PublicKind = (typeof publicKinds)[number];
export type PublicPost = {
  slug: string; kind: PublicKind; title: string; body: string; published_at: string;
  image: boolean; images: number[]; work_title: string | null; work_type: string | null; creator: string | null;
};
