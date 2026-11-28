import { pathToFileURL } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import { fetchAniListPage } from './anilist-client.mjs';
import { loadEnv } from './load-env.mjs';

const PAGE_SIZE = 50;
const DAY_MS = 86_400_000;
const ACTIVE_STATUSES = ['ongoing', 'upcoming', 'hiatus'];
const RELEASE_FIELDS = ['status', 'episodes', 'chapters', 'volumes', 'release_year', 'season', 'season_year', 'start_date', 'end_date'];
const RELEASE_SELECT = RELEASE_FIELDS.join(',');

function fuzzyDate(now, offset) {
  return Number(new Date(now.getTime() + offset * DAY_MS).toISOString().slice(0, 10).replaceAll('-', ''));
}

export function buildRefreshPlan(now = new Date()) {
  return [
    {
      label: 'Recent anime premieres', type: 'ANIME', pages: 3, sort: ['START_DATE_DESC', 'ID_DESC'],
      startDateAfter: fuzzyDate(now, -46), startDateBefore: fuzzyDate(now, 1),
    },
    {
      label: 'Scheduled anime', type: 'ANIME', pages: 3, sort: ['START_DATE', 'ID'],
      status: 'NOT_YET_RELEASED', startDateAfter: fuzzyDate(now, 0), startDateBefore: fuzzyDate(now, 181),
    },
    {
      label: 'Recently announced anime', type: 'ANIME', pages: 1, sort: ['ID_DESC'], status: 'NOT_YET_RELEASED',
    },
    ...[undefined, 'JP', 'KR', 'CN'].map((countryOfOrigin) => ({
      label: countryOfOrigin ? `Recent manga updates (${countryOfOrigin})` : 'Recent manga updates (all regions)',
      type: 'MANGA', pages: 1, sort: ['UPDATED_AT_DESC', 'ID_DESC'],
      statusIn: ['RELEASING', 'NOT_YET_RELEASED', 'FINISHED'], countryOfOrigin,
    })),
    ...['ANIME', 'MANGA'].map((type) => ({
      label: `Recent adult catalog updates (${type})`, type, pages: 1,
      sort: ['UPDATED_AT_DESC', 'ID_DESC'], statusIn: ['RELEASING', 'NOT_YET_RELEASED', 'FINISHED'], isAdult: true,
    })),
  ];
}

function* chunks(items, size) {
  for (let index = 0; index < items.length; index += size) yield items.slice(index, index + size);
}

export async function collectRefreshCandidates(plan, fetchPage = fetchAniListPage, log = console.log) {
  const candidates = new Map();
  for (const { label, pages, ...filters } of plan) {
    let count = 0;
    let hasNextPage = false;
    for (let page = 1; page <= pages; page += 1) {
      const result = await fetchPage({ page, perPage: PAGE_SIZE, includePeople: false, ...filters });
      for (const media of result.media) candidates.set(media.id, media);
      count += result.media.length;
      hasNextPage = result.pageInfo.hasNextPage;
      if (!hasNextPage) break;
    }
    log(`${label}: ${count}${hasNextPage ? ' (reached the per-run page limit)' : ''}`);
  }
  return candidates;
}

export function buildReleasePatch(current, previous, incoming) {
  return Object.fromEntries(RELEASE_FIELDS.flatMap((key) => {
    const next = incoming[key];
    if (next == null || next === current[key]) return [];
    if (current[key] != null && current[key] !== previous?.[key]) return [];
    return [[key, next]];
  }));
}

export function buildSourceReleasePayload(previous, incoming) {
  const payload = { ...previous };
  for (const key of ['status', 'episodes', 'chapters', 'volumes', 'season', 'seasonYear', 'startDate', 'endDate']) {
    const value = incoming[key];
    if (value != null && (typeof value !== 'object' || value.year)) payload[key] = value;
  }

  if (Object.hasOwn(incoming, 'nextAiringEpisode')) {
    const next = incoming.nextAiringEpisode;
    payload.nextAiringEpisode = next ? { airingAt: next.airingAt, episode: next.episode } : null;
  }
  return payload;
}

async function fetchActiveIds(db) {
  const records = [];
  const size = 500;
  for (let offset = 0; ; offset += size) {
    const { data, error } = await db.from('title_source_refs')
      .select('external_id,canonical_titles!inner(type,status,is_adult)')
      .eq('provider', 'anilist').in('canonical_titles.status', ACTIVE_STATUSES)
      .order('id').range(offset, offset + size - 1);
    if (error) throw error;
    for (const row of data) {
      const id = Number(row.external_id);
      if (Number.isSafeInteger(id) && id > 0) {
        records.push({
          id, type: row.canonical_titles.type.toUpperCase(), isAdult: row.canonical_titles.is_adult,
        });
      }
    }
    if (data.length < size) return records;
  }
}

async function fetchRefs(db, ids) {
  const refs = new Map();
  for (const batch of chunks(ids, PAGE_SIZE)) {
    const { data, error } = await db.from('title_source_refs')
      .select(`id,external_id,raw_payload,fetched_at,canonical_titles!inner(id,is_adult,${RELEASE_SELECT})`)
      .eq('provider', 'anilist').in('external_id', batch.map(String));
    if (error) throw error;
    for (const ref of data) refs.set(Number(ref.external_id), ref);
  }
  return refs;
}

export async function fetchById(records, { includePeople = false, fetchPage = fetchAniListPage } = {}) {
  const groups = new Map();
  for (const { id, type, isAdult } of records) {
    const key = `${type}:${Boolean(isAdult)}`;
    if (!groups.has(key)) groups.set(key, { type, isAdult: Boolean(isAdult), ids: [] });
    groups.get(key).ids.push(id);
  }

  const found = [];
  for (const { type, isAdult, ids } of groups.values()) {
    for (const batch of chunks(ids, includePeople ? 25 : PAGE_SIZE)) {
      const result = await fetchPage({
        type, isAdult, idIn: batch, perPage: batch.length, includePeople,
      });
      found.push(...result.media);
    }
  }
  return found;
}

async function updateLinkedTitle(db, ref, media, normalizeRelease) {
  const current = ref.canonical_titles;
  const previous = ref.raw_payload;
  const patch = buildReleasePatch(current, normalizeRelease(previous || {}), normalizeRelease(media));
  if (media.isAdult && !current.is_adult) patch.is_adult = true;

  const rawPayload = buildSourceReleasePayload(previous, media);
  const sourceChanged = !isDeepStrictEqual(previous, rawPayload);
  if (!Object.keys(patch).length && !sourceChanged) return false;

  const now = new Date().toISOString();
  if (Object.keys(patch).length) {
    let request = db.from('canonical_titles').update({ ...patch, last_synced_at: now }).eq('id', current.id);
    for (const key of Object.keys(patch)) {
      request = current[key] == null ? request.is(key, null) : request.eq(key, current[key]);
    }
    const { data, error } = await request.select('id').maybeSingle();
    if (error) throw error;
    if (!data) return false;
  }
  if (sourceChanged) {
    const { error } = await db.from('title_source_refs').update({
      raw_payload: rawPayload, fetched_at: now, last_synced_at: now,
    }).eq('id', ref.id).eq('fetched_at', ref.fetched_at);
    if (error) throw error;
  }
  return true;
}

async function main(args) {
  if (args.includes('--help')) {
    console.log('npm run catalog:refresh                 Preview anime and manga candidates');
    console.log('npm run catalog:refresh -- --apply      Apply to the configured Supabase catalog');
    return;
  }
  if (args.some((arg) => arg !== '--apply')) throw new Error('Supported options: --apply and --help');
  loadEnv();
  const apply = args.includes('--apply');
  const configured = Boolean((process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL) && process.env.SUPABASE_SERVICE_ROLE_KEY);
  if (apply && !configured) throw new Error('Set VITE_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in .env to save changes');

  console.log(apply ? 'Refreshing the catalog in Supabase.' : 'Preview only. No database writes.');
  const catalog = configured ? await import('./catalog-upsert.mjs') : null;
  const db = catalog?.supabaseAdmin;
  const activeRecords = db ? await fetchActiveIds(db) : [];
  const candidates = await collectRefreshCandidates(buildRefreshPlan());
  const missing = activeRecords.filter(({ id }) => !candidates.has(id));
  const found = await fetchById(missing);
  for (const media of found) candidates.set(media.id, media);
  // AniList can reclassify a title's age rating. Check the other scope only for absent IDs.
  const reclassified = await fetchById(missing
    .filter(({ id }) => !candidates.has(id))
    .map((record) => ({ ...record, isAdult: !record.isAdult })));
  for (const media of reclassified) candidates.set(media.id, media);
  if (db) {
    console.log(`Tracked AniList titles: ${activeRecords.length} (${missing.length - found.length - reclassified.length} unavailable upstream)`);
  } else {
    console.log('Supabase credentials absent. Previewing AniList only.');
  }

  const refs = db ? await fetchRefs(db, [...candidates.keys()]) : new Map();
  const linked = [...candidates.values()].filter((media) => refs.has(media.id));
  const unlinked = [...candidates.values()].filter((media) => !refs.has(media.id));
  console.log(`${candidates.size} unique candidates${db ? `, ${linked.length} linked and ${unlinked.length} to check for import` : ''}.`);
  if (!apply) return;

  // Resolve complete metadata for new records before changing anything in Supabase.
  const newMedia = await fetchById(unlinked, { includePeople: true });
  const { normalizeAniListMedia, normalizeAniListRelease } = await import('./ingest-anilist.mjs');
  const runId = await catalog.createSyncRun('anilist');
  const summary = { imported: 0, updated: 0, linked: 0, skipped: unlinked.length - newMedia.length };
  try {
    if (newMedia.length) await catalog.ensureMoodSeed({ onlyMissing: true });
    const failures = [];
    for (const media of [...linked, ...newMedia]) {
      const ref = refs.get(media.id);
      try {
        if (ref) {
          const updated = await updateLinkedTitle(db, ref, media, normalizeAniListRelease);
          summary[updated ? 'updated' : 'skipped'] += 1;
        } else {
          const result = await catalog.importRefreshTitle(normalizeAniListMedia(media));
          summary[result] += 1;
        }
      } catch (error) {
        const message = `AniList #${media.id} failed: ${error.message || String(error)}`;
        console.error(message);
        failures.push(message);
      }
    }
    console.log(`Imported: ${summary.imported}. Updated: ${summary.updated}. Linked: ${summary.linked}. Skipped: ${summary.skipped}. Failed: ${failures.length}.`);
    if (failures.length) throw new Error(`${failures.length} catalog records failed. ${failures[0]}`);
    await catalog.finishSyncRun(runId, { status: 'completed', records_processed: summary.imported + summary.updated + summary.linked });
  } catch (error) {
    await catalog.finishSyncRun(runId, {
      status: 'failed', records_processed: summary.imported + summary.updated + summary.linked, error_message: error.message || String(error),
    });
    throw error;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2)).catch((error) => {
    console.error(error.message || error);
    process.exitCode = 1;
  });
}
