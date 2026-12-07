import { CalendarDays, Camera, CircleHelp, Compass, Film, House, LibraryBig, NotebookPen, PanelsTopLeft, PenLine, Settings, Target } from 'lucide-react';
import type { Kind } from '../shared/catalog';

export const icons = { home: House, memo: NotebookPen, writing: PenLine, study: LibraryBig, culture: Film,
  photography: Camera, yearly: Target, calendar: CalendarDays, personal: Compass, spaces: PanelsTopLeft, public: CircleHelp, settings: Settings };
export const newUrl = (kind: Kind, params: Record<string, string | number | undefined> = {}) =>
  '/app/new?' + new URLSearchParams({ kind, ...Object.fromEntries(Object.entries(params).filter(([, value]) => value !== undefined).map(([key, value]) => [key, String(value)])) });
export const editUrl = (id: string) => '/app/record/' + id;
export const route = (name: string) => '/app/' + name;
