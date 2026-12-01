import { annotateCharacterIdentities, normalizePresentationGender } from '@/shared/lib/characterIdentity';
import { supabase } from '@/shared/lib/supabase';

function ensureSupabase() {
  if (!supabase) {
    throw new Error('Supabase unavailable');
  }
}

export async function fetchExistingTitleCharStaffState(titleId) {
  ensureSupabase();

  const [{ data: charRows, error: charError }, { count: existingStaffCount, error: staffError }] = await Promise.all([
    supabase
      .from('title_characters')
      .select('canonical_title_id, anilist_id, name_full, role, image_url, sort_order')
      .eq('canonical_title_id', titleId)
      .order('sort_order', { ascending: true }),
    supabase
      .from('title_staff')
      .select('*', { count: 'exact', head: true })
      .eq('canonical_title_id', titleId),
  ]);

  if (charError) throw charError;
  if (staffError) throw staffError;

  return {
    charRows: charRows || [],
    existingStaffCount: existingStaffCount || 0,
  };
}

export async function upsertAdminTitleSourceRef(sourceRef, onConflict = 'provider,external_id') {
  ensureSupabase();

  const { error } = await supabase.from('title_source_refs').upsert(sourceRef, { onConflict });
  if (error && error.code !== 'PGRST205') throw error;
}

export async function updateAdminTitleTrailerPatch(titleId, patch) {
  ensureSupabase();

  const { error } = await supabase
    .from('canonical_titles')
    .update({
      ...patch,
      last_synced_at: new Date().toISOString(),
    })
    .eq('id', titleId);

  if (error) throw error;
}

function buildThemeSongRows(titleId, matched) {
  const anime = matched?.candidate;
  if (!anime?.animethemes?.length) {
    return [];
  }

  return anime.animethemes.flatMap((theme) => {
    if (!['OP', 'ED'].includes(theme?.type)) {
      return [];
    }

    return (theme.animethemeentries || []).flatMap((entry) => {
      return (entry.videos || []).map((video) => ({
        canonical_title_id: titleId,
        theme_type: theme.type,
        theme_sequence: Number(theme.sequence || 1),
        song_title: entry?.songs?.[0]?.title || theme.song?.title || null,
        artist_name: entry?.songs?.[0]?.artists?.map((artist) => artist?.name).filter(Boolean).join(', ') || null,
        episodes_text: entry?.episodes || null,
        video_url: video?.link || null,
        is_creditless: Boolean(entry?.nc),
        is_spoiler: Boolean(entry?.spoiler),
        is_subbed: Boolean(video?.subbed),
        metadata: {
          matched_query: matched?.queryName || null,
          matched_by: matched?.matchedBy || null,
          anime_name: anime?.name || null,
          anime_slug: anime?.slug || null,
          video_filename: video?.filename || null,
          video_tags: video?.tags || null,
        },
        fetched_at: new Date().toISOString(),
      }));
    });
  });
}

const ANILIST_IMPORT_MARKER = 'admin_anilist_import_pending';
const ANILIST_IMPORT_FIELD = `importPending:raw_payload->${ANILIST_IMPORT_MARKER}`;
const ANILIST_IMPORT_LEASE_MS = 30_000;
const TITLE_METADATA_KEYS = {
  title_aliases: ['alias,language_code,alias_type', (row) => JSON.stringify([row.alias, row.language_code || '', row.alias_type])],
  title_genres: ['genre_name', (row) => String(row.genre_name || '').toLowerCase()],
  title_tags: ['tag_name', (row) => String(row.tag_name || '').toLowerCase()],
  title_moods: ['mood_id', (row) => row.mood_id],
};

async function addMissingTitleMetadata(table, rows, titleId, withinDeadline) {
  if (!rows.length) return;
  const [columns, rowKey] = TITLE_METADATA_KEYS[table];
  const uniqueRows = new Map(rows.map((row) => [rowKey(row), row]));
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const { data, error: lookupError } = await withinDeadline(supabase.from(table)
      .select(columns).eq('canonical_title_id', titleId));
    if (lookupError) throw lookupError;
    for (const row of data || []) uniqueRows.delete(rowKey(row));
    if (!uniqueRows.size) return;
    const { error } = await withinDeadline(supabase.from(table).insert([...uniqueRows.values()]));
    if (!error) return;
    if (error.code !== '23505' || attempt > 0) throw error;
  }
}

function aniListImportBusyError() {
  const error = new Error('This title has an import in progress');
  error.name = 'AniListImportBusyError';
  return error;
}

async function upsertTitleByProvider(norm, provider, externalId, skipDuplicates, signal) {
  ensureSupabase();
  const isAniList = provider === 'anilist';
  const withinDeadline = (query) => {
    signal?.throwIfAborted();
    return signal ? query.abortSignal(signal) : query;
  };

  const findSourceRef = () => withinDeadline(supabase.from('title_source_refs')
    .select(isAniList ? `canonical_title_id,canonical_titles(${ANILIST_IMPORT_FIELD})` : 'canonical_title_id')
    .eq('provider', provider).eq('external_id', externalId)).maybeSingle();
  const findBySlug = () => withinDeadline(supabase.from('canonical_titles')
    .select(isAniList ? `id,${ANILIST_IMPORT_FIELD}` : 'id').eq('slug', norm.canonical.slug)).maybeSingle();
  const ownedPending = (marker) => isAniList && marker?.externalId === externalId ? marker : null;

  const { data: existingRef, error: existingRefError } = await findSourceRef();
  if (isAniList && existingRefError) throw existingRefError;
  let priorPending = ownedPending(existingRef?.canonical_titles?.importPending);
  if (existingRef?.canonical_title_id && skipDuplicates && !priorPending) return 'skipped';

  let titleId = existingRef?.canonical_title_id || null;
  let wasExisting = !!titleId;

  if (!titleId) {
    const { data: bySlug, error: slugError } = await findBySlug();
    if (isAniList && slugError) throw slugError;
    priorPending = ownedPending(bySlug?.importPending);
    if (bySlug?.id && skipDuplicates && !priorPending) return 'skipped';
    titleId = bySlug?.id || null;
    if (isAniList && titleId) wasExisting = true;
  }

  const pendingImport = isAniList && (!titleId || Boolean(priorPending));
  const pendingMarker = pendingImport ? {
    [ANILIST_IMPORT_MARKER]: {
      externalId,
      token: crypto.randomUUID(),
      leaseUntil: Date.now() + ANILIST_IMPORT_LEASE_MS,
    },
  } : null;

  if (priorPending) {
    if (priorPending.leaseUntil > Date.now()) throw aniListImportBusyError();
    // Only one importer can resume this title. The lease outlasts the save deadline.
    const { data, error } = await withinDeadline(supabase.from('canonical_titles').update({ raw_payload: pendingMarker })
      .eq('id', titleId).eq('raw_payload', JSON.stringify({ [ANILIST_IMPORT_MARKER]: priorPending }))
      .select('id')).maybeSingle();
    if (error) throw error;
    if (!data) throw aniListImportBusyError();
  } else if (titleId) {
    const { error } = await withinDeadline(supabase.from('canonical_titles').update(norm.canonical).eq('id', titleId));
    if (error) throw error;
  } else {
    const createPayload = isAniList ? { ...norm.canonical, raw_payload: pendingMarker } : norm.canonical;
    const insert = withinDeadline(supabase.from('canonical_titles')
      .upsert(createPayload, { onConflict: 'slug', ignoreDuplicates: isAniList }).select('id'));
    const { data, error } = await (isAniList ? insert.maybeSingle() : insert.single());
    if (error) throw error;
    if (!data && isAniList) return 'skipped';
    titleId = data.id;
  }

  for (const { table, rows } of [
    { table: 'title_aliases', rows: norm.aliases.map((a) => ({ canonical_title_id: titleId, source_provider: provider, ...a })) },
    { table: 'title_genres', rows: norm.genres.map((g) => ({ canonical_title_id: titleId, ...g })) },
    { table: 'title_tags', rows: norm.tags.map((t) => ({ canonical_title_id: titleId, ...t })) },
    { table: 'title_moods', rows: norm.moodIds.map((mood_id) => ({ canonical_title_id: titleId, mood_id })) },
  ]) {
    if (pendingImport) {
      await addMissingTitleMetadata(table, rows, titleId, withinDeadline);
      continue;
    }
    const { error: delErr } = await withinDeadline(supabase.from(table).delete().eq('canonical_title_id', titleId));
    if (delErr) throw delErr;
    if (rows.length) {
      const { error: insErr } = await withinDeadline(supabase.from(table).insert(rows));
      if (insErr) throw insErr;
    }
  }

  const sourceRef = withinDeadline(supabase.from('title_source_refs').upsert(
    { canonical_title_id: titleId, ...norm.sourceRef, last_synced_at: new Date().toISOString(), fetched_at: new Date().toISOString() },
    { onConflict: 'provider,external_id', ignoreDuplicates: pendingImport },
  ));
  const { data: savedRef, error: refErr } = await (pendingImport
    ? sourceRef.select('canonical_title_id').maybeSingle()
    : sourceRef);
  if (refErr && (isAniList || refErr.code !== 'PGRST205')) throw refErr;

  if (pendingImport) {
    if (!savedRef) {
      const { data: linked, error: lookupError } = await findSourceRef();
      if (lookupError) throw lookupError;
      if (linked?.canonical_title_id !== titleId) throw new Error('AniList source already links to a different title');
    }
    const { error } = await withinDeadline(supabase.from('canonical_titles').update({ raw_payload: null })
      .eq('id', titleId).eq('raw_payload', JSON.stringify(pendingMarker)));
    if (error) throw error;
    return 'imported';
  }

  return wasExisting ? 'updated' : 'imported';
}

export async function replaceTitleThemeSongs(titleId, matched) {
  ensureSupabase();
  const rows = buildThemeSongRows(titleId, matched);
  const { error: deleteError } = await supabase.from('title_theme_songs').delete().eq('canonical_title_id', titleId);
  if (deleteError) throw deleteError;

  if (rows.length) {
    const { error: insertError } = await supabase.from('title_theme_songs').insert(rows);
    if (insertError) throw insertError;
  }

  const { error: titleError } = await supabase
    .from('canonical_titles')
    .update({ last_synced_at: new Date().toISOString() })
    .eq('id', titleId);
  if (titleError) throw titleError;

  return {
    rows: rows.length,
    themes: (matched?.candidate?.animethemes || []).filter((theme) => ['OP', 'ED'].includes(theme?.type)).length,
  };
}

export async function upsertTitle(norm, skipDuplicates, signal) {
  return upsertTitleByProvider(norm, 'anilist', norm.anilistId, skipDuplicates, signal);
}

export async function upsertJikanTitle(norm, skipDuplicates) {
  return upsertTitleByProvider(norm, 'jikan', norm.malId, skipDuplicates);
}

export async function upsertPornhwaDbTitle(norm, skipDuplicates) {
  ensureSupabase();

  const { data: existingRef } = await supabase.from('title_source_refs').select('canonical_title_id')
    .eq('provider', 'pornhwadb').eq('external_id', norm.pornhwaId).maybeSingle();
  if (existingRef?.canonical_title_id && skipDuplicates) return 'skipped';

  let titleId = existingRef?.canonical_title_id || null;
  const wasExisting = !!titleId;

  if (!titleId) {
    const { data: bySlug } = await supabase.from('canonical_titles').select('id').eq('slug', norm.canonical.slug).maybeSingle();
    if (bySlug?.id && skipDuplicates) return 'skipped';
    titleId = bySlug?.id || null;
  }

  if (titleId) {
    const { error } = await supabase.from('canonical_titles').update(norm.canonical).eq('id', titleId);
    if (error) throw error;
  } else {
    const { data, error } = await supabase.from('canonical_titles').upsert(norm.canonical, { onConflict: 'slug' }).select('id').single();
    if (error) throw error;
    titleId = data.id;
  }

  for (const { table, rows } of [
    { table: 'title_aliases', rows: norm.aliases.map((a) => ({ canonical_title_id: titleId, source_provider: 'pornhwadb', ...a })) },
    { table: 'title_genres', rows: norm.genres.map((g) => ({ canonical_title_id: titleId, ...g })) },
    { table: 'title_tags', rows: norm.tags.map((t) => ({ canonical_title_id: titleId, ...t })) },
    { table: 'title_moods', rows: norm.moodIds.map((mood_id) => ({ canonical_title_id: titleId, mood_id })) },
    { table: 'title_staff', rows: (norm.staff || []).map((s) => ({ canonical_title_id: titleId, ...s })) },
  ]) {
    const { error: delErr } = await supabase.from(table).delete().eq('canonical_title_id', titleId);
    if (delErr) throw delErr;
    if (rows.length) {
      const { error: insErr } = await supabase.from(table).insert(rows);
      if (insErr) throw insErr;
    }
  }

  const { error: refErr } = await supabase.from('title_source_refs').upsert(
    { canonical_title_id: titleId, ...norm.sourceRef, last_synced_at: new Date().toISOString(), fetched_at: new Date().toISOString() },
    { onConflict: 'provider,external_id' },
  );
  if (refErr && refErr.code !== 'PGRST205') throw refErr;
  return wasExisting ? 'updated' : 'imported';
}

export async function upsertCharStaff(titleId, media, options = {}) {
  ensureSupabase();
  const { error: delStaffErr } = await supabase.from('title_staff').delete().eq('canonical_title_id', titleId);
  if (delStaffErr) throw delStaffErr;

  const rawChars = (media?.characters?.edges || []).map((edge, i) => ({
    canonical_title_id: titleId,
    anilist_id: edge.node?.id ?? null,
    name_full: edge.node?.name?.full ?? null,
    name_native: edge.node?.name?.native ?? null,
    image_url: edge.node?.image?.medium ?? null,
    role: edge.role ?? null,
    presentation_gender: normalizePresentationGender(edge.node?.gender),
    voice_actor_name: edge.voiceActors?.[0]?.name?.full ?? null,
    voice_actor_image: edge.voiceActors?.[0]?.image?.medium ?? null,
    sort_order: i,
  }));
  const chars = annotateCharacterIdentities(rawChars);

  const dedupedChars = [];
  const seenAniListIds = new Set();
  for (const character of chars) {
    const dedupeKey = character.anilist_id ?? `fallback:${character.name_full ?? ''}:${character.role ?? ''}:${character.sort_order}`;
    if (seenAniListIds.has(dedupeKey)) continue;
    seenAniListIds.add(dedupeKey);
    dedupedChars.push(character);
  }

  const staff = (media?.staff?.edges || []).map((edge, i) => ({
    canonical_title_id: titleId,
    anilist_id: edge.node?.id ?? null,
    name_full: edge.node?.name?.full ?? null,
    name_native: edge.node?.name?.native ?? null,
    image_url: edge.node?.image?.medium ?? null,
    role: edge.role ?? null,
    sort_order: i,
  }));

  const { data: existingChars, error: existingCharsErr } = await supabase
    .from('title_characters')
    .select('id, anilist_id')
    .eq('canonical_title_id', titleId);
  if (existingCharsErr) throw existingCharsErr;

  const existingByAniListId = new Map(
    (existingChars || [])
      .filter((row) => row.anilist_id != null)
      .map((row) => [row.anilist_id, row]),
  );

  const incomingAniListIds = new Set(dedupedChars.map((row) => row.anilist_id).filter((value) => value != null));

  for (const character of dedupedChars) {
    const existingRow = character.anilist_id != null ? existingByAniListId.get(character.anilist_id) : null;
    if (existingRow?.id) {
      const { error } = await supabase
        .from('title_characters')
        .update({
          name_full: character.name_full,
          name_native: character.name_native,
          image_url: character.image_url,
          role: character.role,
          presentation_gender: character.presentation_gender,
          lead_type: character.lead_type,
          is_primary_protagonist: Boolean(character.is_primary_protagonist),
          is_primary_heroine: Boolean(character.is_primary_heroine),
          voice_actor_name: character.voice_actor_name,
          voice_actor_image: character.voice_actor_image,
          sort_order: character.sort_order,
        })
        .eq('id', existingRow.id);
      if (error) throw error;
      continue;
    }

    const { error } = await supabase.from('title_characters').insert({
      canonical_title_id: character.canonical_title_id,
      anilist_id: character.anilist_id ?? null,
      name_full: character.name_full ?? null,
      name_native: character.name_native ?? null,
      image_url: character.image_url ?? null,
      role: character.role ?? null,
      presentation_gender: character.presentation_gender ?? 'unknown',
      lead_type: character.lead_type ?? 'unknown',
      is_primary_protagonist: Boolean(character.is_primary_protagonist),
      is_primary_heroine: Boolean(character.is_primary_heroine),
      voice_actor_name: character.voice_actor_name ?? null,
      voice_actor_image: character.voice_actor_image ?? null,
      sort_order: character.sort_order ?? 0,
    });
    if (error) throw error;
  }

  if (options.pruneStaleCharacters !== false) {
    const staleCharIds = (existingChars || [])
      .filter((row) => row.anilist_id == null || !incomingAniListIds.has(row.anilist_id))
      .map((row) => row.id);

    if (staleCharIds.length) {
      const { data: referencedClues, error: referencedCluesErr } = await supabase
        .from('party_title_guess_clues')
        .select('character_id')
        .in('character_id', staleCharIds);
      if (referencedCluesErr && referencedCluesErr.code !== 'PGRST205') throw referencedCluesErr;

      const referencedIds = new Set((referencedClues || []).map((row) => row.character_id));
      const deletableCharIds = staleCharIds.filter((id) => !referencedIds.has(id));
      if (deletableCharIds.length) {
        const { error } = await supabase.from('title_characters').delete().in('id', deletableCharIds);
        if (error) throw error;
      }
    }
  }

  if (staff.length) {
    const { error } = await supabase.from('title_staff').insert(staff);
    if (error) throw error;
  }
  return { chars: dedupedChars.length, staff: staff.length };
}

export async function upsertPornhwaDbCharacters(titleId, characters) {
  ensureSupabase();
  const rawRows = (characters || []).map((char, i) => ({
    canonical_title_id: titleId,
    anilist_id: null,
    name_full: char.name || null,
    name_native: (char.alternativeNames || []).find((n) => /[ก-๙가-힣]/.test(n)) || null,
    image_url: char.image || null,
    role: char.role ? char.role.toUpperCase() : null,
    presentation_gender: normalizePresentationGender(char.gender),
    sort_order: i,
  }));
  const rows = annotateCharacterIdentities(rawRows);

  const { data: existingChars, error: existingCharsErr } = await supabase
    .from('title_characters')
    .select('id, name_full, role')
    .eq('canonical_title_id', titleId);
  if (existingCharsErr) throw existingCharsErr;

  const existingByKey = new Map(
    (existingChars || []).map((row) => [`${row.name_full ?? 'unknown'}:${row.role ?? ''}`, row]),
  );
  const incomingKeys = new Set();

  for (const row of rows) {
    const rowKey = `${row.name_full ?? 'unknown'}:${row.role ?? ''}`;
    incomingKeys.add(rowKey);
    const existingRow = existingByKey.get(rowKey);
    if (existingRow?.id) {
      const { error } = await supabase
        .from('title_characters')
        .update({
          name_native: row.name_native,
          image_url: row.image_url,
          presentation_gender: row.presentation_gender,
          lead_type: row.lead_type,
          is_primary_protagonist: Boolean(row.is_primary_protagonist),
          is_primary_heroine: Boolean(row.is_primary_heroine),
          sort_order: row.sort_order,
        })
        .eq('id', existingRow.id);
      if (error) throw error;
      continue;
    }

    const { error } = await supabase.from('title_characters').insert({
      canonical_title_id: row.canonical_title_id,
      anilist_id: row.anilist_id ?? null,
      name_full: row.name_full ?? null,
      name_native: row.name_native ?? null,
      image_url: row.image_url ?? null,
      role: row.role ?? null,
      presentation_gender: row.presentation_gender ?? 'unknown',
      lead_type: row.lead_type ?? 'unknown',
      is_primary_protagonist: Boolean(row.is_primary_protagonist),
      is_primary_heroine: Boolean(row.is_primary_heroine),
      sort_order: row.sort_order ?? 0,
    });
    if (error) throw error;
  }

  const staleCharIds = (existingChars || [])
    .filter((row) => !incomingKeys.has(`${row.name_full ?? 'unknown'}:${row.role ?? ''}`))
    .map((row) => row.id);

  if (staleCharIds.length) {
    const { data: referencedClues, error: referencedCluesErr } = await supabase
      .from('party_title_guess_clues')
      .select('character_id')
      .in('character_id', staleCharIds);
    if (referencedCluesErr && referencedCluesErr.code !== 'PGRST205') throw referencedCluesErr;

    const referencedIds = new Set((referencedClues || []).map((row) => row.character_id));
    const deletableCharIds = staleCharIds.filter((id) => !referencedIds.has(id));
    if (deletableCharIds.length) {
      const { error } = await supabase.from('title_characters').delete().in('id', deletableCharIds);
      if (error) throw error;
    }
  }
  return rows.length;
}
