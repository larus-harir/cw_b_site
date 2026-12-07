import { publicHomeFromJSON } from '../shared/public-feed';
import { catalog, kindList, seoulDate, spaces, type Space } from '../shared/catalog';
import type { Bootstrap, Category, Detail, PhotoFile, RecordInput, RecordSummary, SiteRecord } from '../shared/types';
import { InputError } from './validation';

const detailsCase = `CASE r.kind ${kindList.map(kind => {
  const { table, fields } = catalog[kind];
  if (!table) return '';
  const args = fields.map(({ key }) => `'${key}', "${key}"`).join(', ');
  return `WHEN '${kind}' THEN (SELECT json_object(${args}) FROM ${table} WHERE record_id = r.id)`;
}).join(' ')} ELSE '{}' END`;
const assetsSelect = `(SELECT json_group_array(json_object('id', id,'name',name,'mime',mime,'size',size,'thumbnail',thumbnail))
  FROM (SELECT a.* FROM record_assets ra JOIN assets a ON a.id = ra.asset_id
  WHERE ra.record_id = r.id OR (r.kind = 'album' AND ra.record_id = coalesce(
    (SELECT cover.id FROM photo_albums pa JOIN records cover ON cover.id=pa.cover_id WHERE pa.record_id=r.id AND cover.deleted_at IS NULL),
    (SELECT ai.photo_id FROM album_items ai JOIN records photo ON photo.id=ai.photo_id WHERE ai.album_id=r.id AND photo.deleted_at IS NULL ORDER BY position LIMIT 1)
  )) ORDER BY ra.position))`;
const relatedTitle = `CASE r.kind
  WHEN 'study_note' THEN (SELECT topic FROM study_notes WHERE record_id=r.id)
  WHEN 'review' THEN (SELECT work.title FROM media_reviews review JOIN records work ON work.id=review.work_id
    WHERE review.record_id=r.id AND work.deleted_at IS NULL)
  ELSE NULL END`;
const baseQuery = `SELECT r.*, ${detailsCase} AS details, ${relatedTitle} AS related_title,
  (SELECT json_group_array(tag) FROM record_tags WHERE record_id = r.id) AS tags,
  ${assetsSelect} AS assets`;

type Row = Omit<RecordSummary, 'details' | 'tags' | 'pinned' | 'favorite' | 'assets'> & {
  details: string | null; tags: string; assets: string; pinned: number; favorite: number; created_at: string;
};
function summary(row: Row): RecordSummary {
  return { ...row, details: JSON.parse(row.details ?? '{}') as Detail, tags: JSON.parse(row.tags),
    assets: (JSON.parse(row.assets) as PhotoFile[]).map(asset => ({ ...asset, thumbnail: Boolean(asset.thumbnail) })),
    pinned: Boolean(row.pinned), favorite: Boolean(row.favorite) };
}
export async function getRecord(db: D1Database, id: string): Promise<SiteRecord> {
  const row = await db.prepare(`${baseQuery},
    (SELECT json_group_array(asset_id) FROM (SELECT asset_id FROM record_assets WHERE record_id = r.id ORDER BY position)) AS files,
    (SELECT json_group_array(target_id) FROM record_links WHERE source_id = r.id) AS links,
    (SELECT json_group_array(photo_id) FROM (SELECT photo_id FROM album_items WHERE album_id = r.id ORDER BY position)) AS album,
    (SELECT json_object('slug',slug,'visibility',visibility,'published_at',published_at,
      'legacyImage', image_key IS NOT NULL,
      'images',(SELECT json_group_array(asset_id) FROM
        (SELECT asset_id FROM publication_images WHERE slug=publications.slug ORDER BY position))) FROM publications WHERE record_id = r.id AND restricted_at IS NULL) AS publication
    FROM records r WHERE r.id = ?`).bind(id).first<Row & { files: string; links: string; album: string; publication: string | null }>();
  if (!row) throw new InputError('기록을 찾을 수 없습니다.', 404);
  return { ...summary(row), created_at: row.created_at, links: JSON.parse(row.links), album: JSON.parse(row.album),
    files: JSON.parse(row.files), publication: JSON.parse(row.publication ?? 'null') };
}

export async function listRecords(db: D1Database, query: URLSearchParams) {
  const where = [query.get('trash') === '1' ? 'r.deleted_at IS NOT NULL' : 'r.deleted_at IS NULL'];
  const args: (string | number)[] = [];
  const kinds = [...new Set((query.get('kind') ?? '').split(',').filter(Boolean))];
  if (kinds.length && kinds.every(kind => kindList.includes(kind as never))) {
    where.push(`r.kind IN (${kinds.map(() => '?').join(',')})`);
    args.push(...kinds);
  }
  const space = query.get('space') as Space | null;
  if (space && Object.hasOwn(spaces, space)) {
    const matching = kindList.filter(kind => catalog[kind].space === space);
    where.push(`r.kind IN (${matching.map(() => '?').join(',')})`);
    args.push(...matching);
  }
  for (const [name, column] of [['year', 'year'], ['category', 'category_id']]) {
    const value = query.get(name);
    if (value) { where.push(`r.${column} = ?`); args.push(value); }
  }
  const activityYear = query.get('activityYear');
  if (activityYear && /^\d{4}$/.test(activityYear)) {
    where.push("coalesce(r.year, cast(substr(coalesce(r.happened_on,date(r.created_at,'+9 hours')),1,4) AS INTEGER)) = ?");
    args.push(Number(activityYear));
  }
  const search = query.get('q')?.normalize().trim().slice(0, 120) ?? '';
  const terms = search.split(/\s+/).filter(Boolean).slice(0, 8);
  for (const term of terms) {
    where.push(`(instr(lower(r.title), lower(?)) > 0 OR instr(lower(r.body), lower(?)) > 0
      OR instr(lower(${relatedTitle}), lower(?)) > 0
      OR EXISTS (SELECT 1 FROM json_each(${detailsCase}) field WHERE field.key IN ('creator','author','topic','genre','edition','camera','location')
        AND instr(lower(field.value), lower(?)) > 0)
      OR EXISTS (SELECT 1 FROM record_tags t WHERE t.record_id = r.id AND instr(lower(t.tag), lower(?)) > 0))`);
    args.push(term, term, term, term, term);
  }
  if (query.get('tag')) {
    where.push('EXISTS (SELECT 1 FROM record_tags WHERE record_id = r.id AND tag = ?)');
    args.push(query.get('tag')!);
  }
  if (query.get('favorite') === '1') where.push('(r.favorite = 1 OR r.pinned = 1)');
  if (query.get('home') === '1') where.push("EXISTS (SELECT 1 FROM spaces WHERE record_id=r.id AND show_home='표시')");
  const parent = query.get('parent');
  if (parent) {
    const relations = kindList.flatMap(kind => {
      const { table, fields } = catalog[kind];
      return fields.filter(field => field.type === 'relation').map(field =>
        `r.id IN (SELECT record_id FROM ${table} WHERE ${field.key} = ?)`);
    });
    // D1 limits the number of terms in a compound SELECT. Each relation uses its own indexed lookup.
    where.push(`(${relations.join(' OR ')} OR r.id IN (SELECT source_id FROM record_links WHERE target_id = ?))`);
    args.push(...relations.map(() => parent), parent);
  }
  for (const [name, op] of [['from', '>='], ['to', '<=']]) {
    const value = query.get(name);
    if (value && /^\d{4}-\d{2}-\d{2}$/.test(value)) {
      where.push(`coalesce(r.happened_on,date(r.created_at,'+9 hours')) ${op} ?`);
      args.push(value);
    }
  }
  const state = query.get('state');
  if (state) { where.push(`json_extract(${detailsCase}, '$.status') = ?`); args.push(state); }
  const equipment = query.get('equipment');
  if (equipment) {
    where.push("EXISTS (SELECT 1 FROM photos WHERE record_id=r.id AND instr(lower(coalesce(camera,'') || ' ' || coalesce(lens,'')), lower(?)) > 0)");
    args.push(equipment.slice(0, 120));
  }
  const sorts: Record<string, string> = {
    title: `coalesce(nullif(r.title,''),${relatedTitle},'') COLLATE NOCASE, r.id`, date: 'coalesce(r.happened_on,r.updated_at) DESC, r.id',
    recent: 'r.updated_at DESC, r.id', goal: "coalesce((SELECT position FROM goals WHERE record_id = r.id),99999), r.created_at, r.id",
    topic: "coalesce(json_extract(" + detailsCase + ", '$.topic'),r.title), r.id",
  };
  const sort = sorts[query.get('sort') ?? ''] ?? 'r.pinned DESC, r.updated_at DESC, r.id';
  const offset = Math.max(0, Math.min(10_000_000, Math.floor(Number(query.get('offset')) || 0)));
  const limit = Math.max(1, Math.min(80, Math.floor(Number(query.get('limit')) || 30)));
  const snippet = terms.length
    ? " , (SELECT substr(r.body,max(1,instr(lower(r.body),lower(?))-36),150)) AS snippet"
    : '';
  const { results } = await db.prepare(`${baseQuery.replace('r.*', 'r.id,r.kind,r.title,substr(r.body,1,300) AS body,r.year,r.category_id,r.happened_on,r.pinned,r.favorite,r.version,r.created_at,r.updated_at,r.deleted_at')}${snippet},
    (SELECT visibility FROM publications WHERE record_id=r.id AND restricted_at IS NULL) AS publication_visibility,
    (SELECT 1-public_enabled FROM settings WHERE singleton=1) AS publication_paused
    FROM records r WHERE ${where.join(' AND ')} ORDER BY ${sort} LIMIT ? OFFSET ?`)
    .bind(...(terms.length ? [terms[0]] : []), ...args, limit + 1, offset).all<Row>();
  return { items: results.slice(0, limit).map(summary), next: results.length > limit ? offset + limit : null };
}

export function changed(db: D1Database) {
  return [db.prepare('INSERT INTO write_guard(ok) VALUES (CASE WHEN changes() = 1 THEN 1 ELSE 0 END)'),
    db.prepare('DELETE FROM write_guard')];
}

export async function runGuarded(db: D1Database, statements: D1PreparedStatement[]) {
  try { await db.batch(statements); }
  catch (error) {
    const message = String(error);
    if (message.includes('CHECK constraint failed: ok') || message.includes('UNIQUE constraint failed: records.id')) {
      throw new InputError('다른 곳에서 기록이 변경되었습니다. 최신 기록을 불러와 다시 시도해 주세요.', 409);
    }
    throw error;
  }
}

function assertRelated(db: D1Database, record: RecordInput, previous: SiteRecord | undefined) {
  const checks: D1PreparedStatement[] = [];
  const require = (select: string, ...args: (string | number)[]) => checks.push(db.prepare(
    `INSERT INTO write_guard(ok) VALUES (CASE WHEN EXISTS (${select}) THEN 1 ELSE 0 END)`).bind(...args));
  if (record.category_id) require('SELECT 1 FROM categories WHERE id = ? AND space = ?', record.category_id, catalog[record.kind].space);
  for (const field of catalog[record.kind].fields) {
    const value = record.details[field.key];
    if (field.relation && typeof value === 'string' && previous?.details[field.key] !== value) {
      require('SELECT 1 FROM records WHERE id = ? AND kind = ? AND deleted_at IS NULL', value, field.relation);
    }
  }
  function requireAll(values: string[], select: string) {
    if (!values.length) return;
    checks.push(db.prepare(`INSERT INTO write_guard(ok) VALUES (
      CASE WHEN NOT EXISTS (SELECT 1 FROM json_each(?) j WHERE NOT EXISTS (${select})) THEN 1 ELSE 0 END)`)
      .bind(JSON.stringify(values)));
  }
  requireAll(record.links.filter(link => !previous?.links.includes(link)), 'SELECT 1 FROM records WHERE id=j.value AND deleted_at IS NULL');
  requireAll(record.files, 'SELECT 1 FROM assets WHERE id=j.value AND gc_at IS NULL');
  requireAll(record.album.filter(photo => !previous?.album.includes(photo)), "SELECT 1 FROM records WHERE id=j.value AND kind='photo' AND deleted_at IS NULL");
  checks.push(db.prepare('DELETE FROM write_guard'));
  return checks;
}

export async function saveRecord(db: D1Database, record: RecordInput, expected: number | null, work?: RecordInput) {
  const before = expected === null ? undefined : await getRecord(db, record.id);
  if (before && (before.version !== expected || before.deleted_at)) throw new InputError('저장 충돌이 발생했습니다.', 409);
  if (before && before.kind !== record.kind && !(before.kind === 'memo' && ['writing','study_note'].includes(record.kind))) {
    throw new InputError('이 기록의 유형은 변경할 수 없습니다.');
  }
  if (work && (expected !== null || record.kind !== 'review' || work.kind !== 'work' ||
    work.id !== record.details.work_id || work.id === record.id || !work.title)) throw new InputError('새 작품과 감상 기록을 확인해 주세요.');
  if (record.kind === 'goal') {
    if (!before && !record.details.method) record.details.method = '체크';
    if (record.details.status === '완료' && !record.details.completed_on) {
      record.details.completed_on = before?.details.completed_on ?? seoulDate();
    }
  }
  const now = new Date().toISOString();
  const writes = work ? recordStatements(db, work, now) : [];
  writes.push(...recordStatements(db, record, now, before));
  await runGuarded(db, writes);
  return getRecord(db, record.id);
}

function recordStatements(db: D1Database, record: RecordInput, now: string, before?: SiteRecord) {
  const values = [record.kind, record.title, record.body, record.year, record.happened_on, record.category_id, Number(record.pinned), Number(record.favorite)];
  const writes: D1PreparedStatement[] = [];
  if (!before && ['goal', 'reflection'].includes(record.kind)) {
    writes.push(db.prepare('INSERT OR IGNORE INTO years VALUES (?)').bind(record.year));
  }
  if (before) {
    writes.push(db.prepare(`UPDATE records SET kind=?,title=?,body=?,year=?,happened_on=?,category_id=?,pinned=?,favorite=?,
      updated_at=?,version=version+1 WHERE id=? AND version=? AND deleted_at IS NULL`).bind(...values, now, record.id, before.version),
      ...changed(db), db.prepare('INSERT INTO record_versions VALUES (?,?,?,?)').bind(record.id, before.version, now, JSON.stringify(before)));
  } else {
    writes.push(db.prepare(`INSERT INTO records(kind,title,body,year,happened_on,category_id,pinned,favorite,created_at,updated_at,id)
      VALUES (?,?,?,?,?,?,?,?,?,?,?)`).bind(...values, now, now, record.id));
  }
  writes.push(...assertRelated(db, record, before));
  const { fields, table } = catalog[record.kind];
  if (table) {
    const columns = fields.map(field => `"${field.key}"`);
    const update = columns.map(column => `${column}=excluded.${column}`).join(',');
    writes.push(db.prepare(`INSERT INTO ${table}(record_id,${columns.join(',')})
      VALUES (?${fields.map(() => ',?').join('')}) ON CONFLICT(record_id) DO UPDATE SET ${update}`)
      .bind(record.id, ...fields.map(field => record.details[field.key] ?? null)));
  }
  for (const [tableName, column] of [['record_tags','record_id'],['record_links','source_id'],['record_assets','record_id'],['album_items','album_id']]) {
    writes.push(db.prepare(`DELETE FROM ${tableName} WHERE ${column}=?`).bind(record.id));
  }
  const tags = JSON.stringify(record.tags);
  if (record.tags.length) writes.push(
    db.prepare('INSERT OR IGNORE INTO tags SELECT value FROM json_each(?)').bind(tags),
    db.prepare('INSERT INTO record_tags SELECT ?,value FROM json_each(?)').bind(record.id, tags));
  if (record.links.length) writes.push(db.prepare('INSERT INTO record_links SELECT ?,value FROM json_each(?)')
    .bind(record.id, JSON.stringify(record.links)));
  if (record.files.length) writes.push(db.prepare('INSERT INTO record_assets SELECT ?,value,key FROM json_each(?)')
    .bind(record.id, JSON.stringify(record.files)));
  if (record.album.length) writes.push(db.prepare('INSERT INTO album_items SELECT ?,value,key FROM json_each(?)')
    .bind(record.id, JSON.stringify(record.album)));
  return writes;
}

export async function setDeleted(db: D1Database, id: string, version: number, action: 'trash' | 'restore' | 'purge') {
  const now = new Date().toISOString();
  const write = action === 'purge'
    ? db.prepare('DELETE FROM records WHERE id=? AND version=? AND deleted_at IS NOT NULL').bind(id, version)
    : db.prepare(`UPDATE records SET deleted_at=?,updated_at=?,version=version+1 WHERE id=? AND version=?
        AND deleted_at IS ${action === 'trash' ? '' : 'NOT '}NULL`).bind(action === 'trash' ? now : null, now, id, version);
  const affected = kindList.flatMap(kind => {
    const { table, fields } = catalog[kind];
    return fields.filter(field => field.relation).map(field => `SELECT record_id AS id FROM ${table} WHERE ${field.key}=?1`);
  });
  const dependentUpdates = action === 'purge' ? [
    db.prepare(`UPDATE records SET version=version+1,updated_at=?2 WHERE id IN (
      SELECT source_id FROM record_links WHERE target_id=?1 UNION SELECT album_id FROM album_items WHERE photo_id=?1
      UNION ${affected.join(' UNION ')})`).bind(id, now),
  ] : [];
  await runGuarded(db, [...dependentUpdates, write, ...changed(db), ...(action === 'trash'
    ? [db.prepare('DELETE FROM publications WHERE record_id=? AND restricted_at IS NULL').bind(id)] : [])]);
}

export async function bootstrap(db: D1Database): Promise<Omit<Bootstrap, 'authMode'>> {
  const [settings, years, categories, tags, goalYears] = await db.batch<Record<string, unknown>>([
    db.prepare('SELECT * FROM settings WHERE singleton=1'), db.prepare('SELECT year FROM years ORDER BY year DESC'),
    db.prepare('SELECT * FROM categories ORDER BY name'), db.prepare('SELECT name FROM tags ORDER BY name'),
    db.prepare("SELECT DISTINCT year FROM records WHERE kind='goal' AND deleted_at IS NULL AND year IS NOT NULL ORDER BY year"),
  ]);
  const values = settings.results[0] as { sections: string; public_enabled: number; public_home: string | null; focus_year: number | null };
  return { settings: { sections: JSON.parse(values.sections), publicEnabled: Boolean(values.public_enabled),
    publicHome: publicHomeFromJSON(values.public_home), focusYear: values.focus_year },
    goalYears: goalYears.results.map(row => Number(row.year)),
    years: years.results.map(row => Number(row.year)), categories: categories.results as Category[], tags: tags.results.map(row => String(row.name)) };
}


export async function moveGoal(db: D1Database, id: string, version: number, direction: -1 | 1) {
  await runGuarded(db, [
    db.prepare(`INSERT INTO write_guard VALUES (CASE WHEN EXISTS(
      SELECT 1 FROM records WHERE id=? AND kind='goal' AND version=? AND deleted_at IS NULL) THEN 1 ELSE 0 END)`).bind(id, version),
    db.prepare(`DELETE FROM write_guard`),
    db.prepare(`WITH ordered AS MATERIALIZED (
      SELECT g.record_id, row_number() OVER (ORDER BY coalesce(g.position,99999),r.created_at,r.id) AS num
      FROM goals g JOIN records r ON r.id=g.record_id
      WHERE r.year=(SELECT year FROM records WHERE id=?1) AND r.deleted_at IS NULL
    ), pair AS MATERIALIZED (
      SELECT num AS origin, num+?2 AS destination FROM ordered WHERE record_id=?1
      AND num+?2 BETWEEN 1 AND (SELECT count(*) FROM ordered)
    ), reordered AS MATERIALIZED (
      SELECT record_id, CASE num WHEN origin THEN destination WHEN destination THEN origin ELSE num END AS position
      FROM ordered CROSS JOIN pair
    )
    UPDATE goals SET position=reordered.position FROM reordered WHERE goals.record_id=reordered.record_id`).bind(id, direction),
    db.prepare(`UPDATE records SET version=version+1,updated_at=?2 WHERE kind='goal' AND deleted_at IS NULL
      AND year=(SELECT year FROM records WHERE id=?1)`).bind(id, new Date().toISOString()),
  ]);
}
