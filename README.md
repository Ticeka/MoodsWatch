# MoodsWatch Catalog Integration

This project now uses a canonical catalog model in Supabase with multi-source ingestion:

- AniList for broad anime/manga coverage
- Jikan Edge for optional adult manhwa imports
- PornhwaDB for server-side adult manhwa metadata sync when an API key is configured

## Documentation

- Full system guide: [docs/SYSTEM_GUIDE.md](docs/SYSTEM_GUIDE.md)

## Project Layout

- `src/`: Vite + React application code.
- `src/features/`: feature slices such as discover, tierlist, party, auth, and watchlist.
- `src/shared/`: shared UI, hooks, config, data, and Supabase helpers.
- `scripts/`: catalog ingestion, verification, benchmarks, and maintenance scripts.
- `supabase/`: migrations and edge functions.
- `docs/` and `prd/`: system docs, product notes, and mockups.
- `archive/root-artifacts/`: old temp logs, audits, scratch SQL/CSS, and visual references moved out of the root.
- `docs/openclaw/` and `overnight.cmd`: OpenClaw overnight coding setup.

## Database

Apply the catalog migrations in [supabase/migrations](supabase/migrations).

Core catalog tables:

- `canonical_titles`
- `title_aliases`
- `title_source_refs`
- `title_genres`
- `title_tags`
- `title_relations`
- `title_availability`
- `title_moods`

Operational tables:

- `catalog_sync_runs`
- `catalog_merge_queue`

Convenience view:

- `catalog_titles_view`

## Environment

Required env vars:

```env
VITE_SUPABASE_URL=...
VITE_SUPABASE_ANON_KEY=...
SUPABASE_SERVICE_ROLE_KEY=...
# Optional for PornhwaDB ingestion:
PORNHWADB_API_KEY=...
```

For Admin → Fetch → 18+ Manhwa, deploy the Edge Function and set `PORNHWADB_API_KEY` in Supabase. Use an ignored secrets file containing only that variable.

```bash
supabase functions deploy pornhwadb-proxy
supabase secrets set --env-file path/to/pornhwadb.env
```

On a new Supabase project, deploy the AniList staff proxy after linking the project. It uses Supabase's built-in environment variables.

```bash
supabase functions deploy anilist-proxy
```

## Ingestion Commands

### Refresh new releases

From the project root, run the preview to check AniList and see how many candidates were found. It also checks active titles linked to AniList if the local Supabase credentials are present.

```bash
npm run catalog:refresh
```

To save changes, use the same `VITE_SUPABASE_URL` and add `SUPABASE_SERVICE_ROLE_KEY` to the local `.env`. Keep that key server-side. AniList queries in this workflow require no API key. Run the write command when your use is authorized under the [AniList API terms](https://docs.anilist.co/guide/terms-of-use).

```bash
npm run catalog:refresh -- --apply
```

Each run checks anime across all formats, including premieres from the last 45 days, scheduled releases in the next 180 days, and recent announcements. It also checks recent manga updates globally and separately for Japan, Korea, and China, so the shared catalog can include manga, manhwa, manhua, and webtoons. Adult records use separate queries and the catalog's existing age flag. The preview prints any section that hits its per-run cap.

New entries include available metadata for search, discovery, details, Watchlist, and title or character Tier Lists. The refresh keeps existing title IDs and editorial data, and updates release fields for linked titles when the current value is empty or still matches the previous source value. The next airing episode is stored in the source record, so it never becomes the total episode count. Manga release updates follow AniList metadata. Opening and ending themes use AnimeThemes via **Admin → Fetch → OP / ED**. Official platform links and curated game sets follow their existing workflows.

### Optional source imports

AniList:

```bash
npm run catalog:ingest:anilist
node scripts/catalog/ingest-anilist.mjs --type=MANGA --all=true --perPage=25 --countryOfOrigin=KR --averageScoreGreater=75 --popularityGreater=2000 --sort=POPULARITY_DESC
node scripts/catalog/ingest-anilist.mjs --type=MANGA --all=true --perPage=25 --countryOfOrigin=JP --averageScoreGreater=75 --popularityGreater=2000 --sort=POPULARITY_DESC
```

Jikan Edge adult manhwa:

```bash
npm run catalog:ingest:jikan -- --excludeBoysLove=true
node scripts/catalog/ingest-jikan.mjs --pages=8 --perPage=25 --orderBy=start_date --direction=desc
```

PornhwaDB adult manhwa metadata:

```bash
npm run catalog:ingest:pornhwadb
node scripts/catalog/ingest-pornhwadb.mjs --pages=10 --limit=50 --sort=updated_at --order=desc --status="On Going"
```

Run the full baseline sync:

```bash
npm run catalog:ingest:all
```

## What The Scripts Do

- fetch source records from AniList and optional PornhwaDB in the baseline sync
- fetch Jikan Edge separately with the manual import command
- normalize them into the canonical schema
- classify `anime` / `manga` / `manhwa` / `manhua` / `webtoon`
- seed moods and derive mood mappings
- write aliases, genres, tags, source refs, and sync run logs

## Frontend

The app now reads catalog data from `canonical_titles` for:

- home recommendations
- discover search
- title detail
- admin dashboard
- admin titles
- admin analytics

## Verification

Build verified with:

```bash
npm run build
```
