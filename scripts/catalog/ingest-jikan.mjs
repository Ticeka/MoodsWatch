import { fetchJikanMangaPage, mapJikanMangaStatus } from '../../src/shared/lib/jikan.js';
import {
  createSyncRun,
  deriveMoodIds,
  ensureMoodSeed,
  finishSyncRun,
  inferSubtype,
  slugify,
  upsertNormalizedTitle,
} from './catalog-upsert.mjs';

function parseArgs(argv) {
  const entries = Object.fromEntries(
    argv.filter((arg) => arg.startsWith('--')).map((arg) => {
      const [key, value = 'true'] = arg.replace(/^--/, '').split('=');
      return [key, value];
    }),
  );

  return {
    startPage: Number(entries.startPage || 1),
    pages: Number(entries.pages || 6),
    all: entries.all === 'true',
    perPage: Number(entries.perPage || 25),
    orderBy: entries.orderBy || 'start_date',
    direction: entries.direction || 'desc',
    genres: entries.genres || '49',
    excludeBoysLove: entries.excludeBoysLove === 'true',
  };
}

function toYear(value) {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return date.getUTCFullYear();
}

function normalizeJikanManga(item) {
  const mediaType = 'manga';
  const genreNames = [
    ...(item.genres || []).map((genre) => genre.name),
    ...(item.themes || []).map((theme) => theme.name),
    ...(item.demographics || []).map((demo) => demo.name),
  ].filter(Boolean);
  const uniqueGenreNames = [...new Set(genreNames)];
  const { type, subtype } = inferSubtype({
    mediaType,
    originCountry: 'KR',
    originLanguage: 'ko',
    sourceHints: [item.type, ...uniqueGenreNames],
  });
  const canonicalTitle = item.titleEnglish || item.title || item.titleJapanese || `jikan-${item.malId}`;
  const slugBase = item.titleEnglish || item.title || item.titleJapanese || `manhwa-${item.malId}`;
  const avgScore = Number.isFinite(item.score) ? Math.round(item.score * 10) : null;

  return {
    canonical: {
      slug: `${slugify(slugBase) || 'manhwa'}-mal-${item.malId}`,
      canonical_title: canonicalTitle,
      type,
      subtype,
      origin_country: 'KR',
      origin_language: 'ko',
      status: mapJikanMangaStatus(item.status),
      release_year: toYear(item.published?.from),
      chapters: item.chapters || null,
      volumes: item.volumes || null,
      episodes: null,
      duration_minutes: null,
      is_adult: true,
      cover_image: item.images?.large || item.imageUrl || null,
      banner_image: null,
      synopsis: item.synopsis || null,
      avg_score: avgScore,
      mean_score: avgScore,
      popularity_score: item.members || item.scoredBy || null,
      favorites_count: item.favorites || null,
      raw_payload: item,
      last_synced_at: new Date().toISOString(),
    },
    aliases: [
      item.titleEnglish && {
        alias: item.titleEnglish,
        language_code: 'en',
        alias_type: 'english',
        is_primary: true,
      },
      item.title && item.title !== item.titleEnglish && {
        alias: item.title,
        language_code: 'ja-Latn',
        alias_type: 'romaji',
        is_primary: !item.titleEnglish,
      },
      item.titleJapanese && {
        alias: item.titleJapanese,
        language_code: null,
        alias_type: 'native',
        is_primary: false,
      },
      ...(item.titleSynonyms || []).filter(Boolean).map((alias) => ({
        alias,
        language_code: null,
        alias_type: 'synonym',
        is_primary: false,
      })),
    ].filter(Boolean),
    genres: uniqueGenreNames.map((genre_name) => ({ genre_name })),
    tags: uniqueGenreNames.map((tag_name) => ({
      tag_name,
      weight: null,
      source_provider: 'jikan',
    })),
    moods: deriveMoodIds([item.synopsis, ...uniqueGenreNames]),
    availability: [],
    studios: [],
    characters: [],
    staff: [],
    sourceRef: {
      provider: 'jikan',
      external_id: String(item.malId),
      external_url: item.url || null,
      source_priority: 25,
      raw_payload: item,
    },
  };
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  await ensureMoodSeed();
  const runId = await createSyncRun('jikan');
  const genresExclude = args.excludeBoysLove ? '28,26' : undefined;

  let imported = 0;
  try {
    for (let page = args.startPage, pageCount = 0; args.all || pageCount < args.pages; page += 1, pageCount += 1) {
      const result = await fetchJikanMangaPage({
        page,
        limit: args.perPage,
        genres: args.genres,
        genresExclude,
        orderBy: args.orderBy,
        direction: args.direction,
      });

      for (const item of result.data) {
        const normalized = normalizeJikanManga(item);
        await upsertNormalizedTitle('jikan', normalized);
        imported += 1;
        console.log(`Imported ${normalized.canonical.canonical_title}`);
      }

      if (!result.hasNextPage) break;
    }

    await finishSyncRun(runId, { status: 'completed', records_processed: imported });
    console.log(`Jikan sync completed. Imported ${imported} records.`);
  } catch (error) {
    await finishSyncRun(runId, { status: 'failed', records_processed: imported, error_message: error.message });
    throw error;
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
