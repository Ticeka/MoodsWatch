import { supabase } from '@/shared/lib/supabase';
import { getBattleDecisionCount } from '../lib/battleStore.js';
import { TITLE_ENTITY_TYPE, normalizeCatalogEntityType } from '../../../shared/lib/catalogEntities.js';

const BATTLE_SESSION_SELECT = `
  id,
  user_id,
  deck_key,
  deck_fingerprint,
  deck_label,
  filters,
  title_ids,
  titles_snapshot,
  target_rounds,
  status,
  current_pair,
  ratings,
  history,
  ranking,
  tiers,
  winner_title_id,
  snapshot,
  comparison_count,
  created_at,
  updated_at,
  completed_at
`;

const BATTLE_DECK_ROLLUP_SELECT = `
  deck_fingerprint,
  deck_key,
  deck_label,
  title_ids,
  title_count,
  completed_session_count,
  total_vote_count,
  community_winner_title_id,
  community_ranking,
  updated_at
`;

const BATTLE_PUBLIC_DECK_SELECT = `
  id,
  owner_user_id,
  owner_display_name,
  owner_username,
  deck_key,
  deck_fingerprint,
  deck_label,
  filters,
  title_ids,
  titles_snapshot,
  title_count,
  source_count,
  play_count,
  created_at,
  updated_at
`;

const BATTLE_PUBLIC_DECK_LEGACY_SELECT = `
  id,
  owner_user_id,
  owner_display_name,
  deck_key,
  deck_fingerprint,
  deck_label,
  filters,
  title_ids,
  titles_snapshot,
  title_count,
  source_count,
  created_at,
  updated_at
`;

function hasRemote(userId) {
  return Boolean(userId && supabase);
}

function isUuid(value) {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(String(value || ''));
}

function createUuid() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }

  return '00000000-0000-4000-8000-000000000000';
}

function buildDeckFingerprintFallback(row) {
  const titleIds = Array.isArray(row?.title_ids)
    ? row.title_ids
    : Array.isArray(row?.titles_snapshot)
      ? row.titles_snapshot.map((title) => title?.id)
      : [];

  return titleIds
    .map((value) => Number(value))
    .filter(Boolean)
    .sort((a, b) => a - b)
    .join(':');
}

function getMissingColumn(error, tableName) {
  const message = String(error?.message || '');
  const match = message.match(/Could not find the '([^']+)' column of '([^']+)'/i);

  if (!match) {
    return '';
  }

  const [, columnName, sourceTable] = match;
  if (tableName && sourceTable !== tableName) {
    return '';
  }

  return columnName;
}

function isMissingRelation(error, relationName) {
  const message = String(error?.message || '');
  return (
    Number(error?.status || 0) === 404
    || message.includes(`'${relationName}'`)
    || message.includes(`"${relationName}"`)
  );
}

function warnBattleRemote(message, error) {
  if (typeof console !== 'undefined' && typeof console.warn === 'function') {
    console.warn(message, error);
  }
}

async function refreshRemoteBattleDeckRollup(deckFingerprint) {
  const normalizedFingerprint = String(deckFingerprint || '').trim();
  if (!supabase || !normalizedFingerprint) {
    return;
  }

  try {
    const { error } = await supabase.rpc('refresh_battle_deck_rollup', {
      p_deck_fingerprint: normalizedFingerprint,
    });

    if (!error) {
      return;
    }

    const message = String(error?.message || '');
    if (
      Number(error?.status || 0) === 404
      || message.includes('refresh_battle_deck_rollup')
      || message.includes('schema cache')
    ) {
      return;
    }

    warnBattleRemote('Failed to refresh battle deck rollup manually', error);
  } catch (error) {
    warnBattleRemote('Failed to refresh battle deck rollup manually', error);
  }
}

function isConflictError(error) {
  return Number(error?.status || 0) === 409;
}

function getBaseDeckKey(sessionOrSnapshot) {
  return String(
    sessionOrSnapshot?.deckKey
    || sessionOrSnapshot?.baseDeckKey
    || sessionOrSnapshot?.snapshot?.baseDeckKey
    || ''
  ).trim();
}

function buildRemoteBattleSessionDeckKey(session) {
  const baseDeckKey = getBaseDeckKey(session);
  const sessionId = String(session?.id || '').trim();
  if (!sessionId) {
    return baseDeckKey || '';
  }

  return baseDeckKey
    ? `${baseDeckKey}::${sessionId}`
    : sessionId;
}

function mapRowToSession(row) {
  if (!row) {
    return null;
  }

  const snapshot = row.snapshot || {};

  return {
    id: row.id,
    deckKey: getBaseDeckKey(snapshot) || row.deck_key,
    remoteDeckKey: row.deck_key,
    deckFingerprint: row.deck_fingerprint || buildDeckFingerprintFallback(row),
    deckLabel: row.deck_label,
    dailyChallengeDate: snapshot?.dailyChallengeDate || null,
    filters: row.filters || {},
    titles: Array.isArray(row.titles_snapshot) ? row.titles_snapshot : [],
    titleIds: Array.isArray(row.title_ids) ? row.title_ids : [],
    targetRounds: Number(row.target_rounds || 0),
    history: Array.isArray(row.history) ? row.history : [],
    ratings: row.ratings || {},
    ranking: Array.isArray(row.ranking) ? row.ranking : null,
    tiers: Array.isArray(row.tiers) ? row.tiers : null,
    winnerId: row.winner_title_id || null,
    snapshot,
    fastState: snapshot?.battleState || null,
    status: row.status || 'active',
    currentPair: row.current_pair || null,
    createdAt: row.created_at || null,
    updatedAt: row.updated_at || null,
    completedAt: row.completed_at || null,
  };
}

function getRemoteSessionEntityType(session) {
  return normalizeCatalogEntityType(session?.filters?.entityType || session?.titles?.[0]?.entityType);
}

function getPersistableBattleTitleId(session, entityId) {
  const title = (session?.titles || []).find((entry) => Number(entry?.id) === Number(entityId));
  if (normalizeCatalogEntityType(title?.entityType) !== TITLE_ENTITY_TYPE) {
    return null;
  }

  const titleId = Number(title?.id || 0);
  return Number.isFinite(titleId) && titleId > 0 ? titleId : null;
}

function buildSessionPayload(userId, session) {
  const baseDeckKey = getBaseDeckKey(session);
  const snapshot = {
    ...(session.snapshot || {}),
    battleState: session.fastState || null,
    baseDeckKey: baseDeckKey || null,
    dailyChallengeDate: session.dailyChallengeDate || session?.snapshot?.dailyChallengeDate || null,
  };
  const remoteDeckKey = String(session?.remoteDeckKey || buildRemoteBattleSessionDeckKey(session)).trim();

  return {
    id: session.id,
    user_id: userId,
    deck_key: remoteDeckKey,
    deck_fingerprint: session.deckFingerprint || '',
    deck_label: session.deckLabel,
    filters: session.filters || {},
    title_ids: session.titleIds || (session.titles || []).map((title) => title.id),
    titles_snapshot: session.titles || [],
    target_rounds: session.targetRounds || 0,
    status: session.status || 'active',
    current_pair: session.currentPair || null,
    ratings: session.ratings || {},
    history: session.history || [],
    ranking: session.ranking || null,
    tiers: session.tiers || null,
    winner_title_id: getPersistableBattleTitleId(session, session.winnerId),
    snapshot,
    comparison_count: getBattleDecisionCount(session),
    created_at: session.createdAt || new Date().toISOString(),
    updated_at: session.updatedAt || new Date().toISOString(),
    completed_at: session.completedAt || null,
  };
}

function buildVoteRows(userId, session) {
  if (getRemoteSessionEntityType(session) !== TITLE_ENTITY_TYPE) {
    return [];
  }

  return (session.history || []).map((vote, index) => ({
    left_title_id: getPersistableBattleTitleId(session, vote.leftId),
    right_title_id: getPersistableBattleTitleId(session, vote.rightId),
    id: isUuid(vote.id) ? vote.id : createUuid(),
    session_id: session.id,
    user_id: userId,
    sequence_index: index,
    result: vote.result,
    created_at: vote.createdAt || new Date().toISOString(),
    metadata: {},
  })).filter((row) => row.left_title_id && row.right_title_id);
}

async function syncRemoteBattleVotes(userId, session) {
  let voteRows = buildVoteRows(userId, session);

  try {
    const { error: deleteError } = await supabase
      .from('battle_votes')
      .delete()
      .eq('session_id', session.id)
      .eq('user_id', userId)
      .gte('sequence_index', voteRows.length);

    if (deleteError) {
      if (isMissingRelation(deleteError, 'battle_votes')) {
        warnBattleRemote('battle_votes relation missing; skipping remote vote sync', deleteError);
        return;
      }

      const missingColumn = getMissingColumn(deleteError, 'battle_votes');
      if (missingColumn) {
        warnBattleRemote(`battle_votes column "${missingColumn}" missing during cleanup; skipping remote vote sync`, deleteError);
        return;
      }

      warnBattleRemote('Failed to prune remote battle votes', deleteError);
      return;
    }
  } catch (error) {
    warnBattleRemote('Failed to prune remote battle votes', error);
    return;
  }

  if (voteRows.length === 0) {
    return;
  }

  for (let attempt = 0; attempt < 8; attempt += 1) {
    const { error } = await supabase
      .from('battle_votes')
      .upsert(voteRows, { onConflict: 'session_id,sequence_index' });

    if (!error) {
      return;
    }

    if (isMissingRelation(error, 'battle_votes')) {
      warnBattleRemote('battle_votes relation missing; skipping remote vote sync', error);
      return;
    }

    const missingColumn = getMissingColumn(error, 'battle_votes');
    if (missingColumn && voteRows.every((row) => Object.prototype.hasOwnProperty.call(row, missingColumn))) {
      voteRows = voteRows.map((row) => {
        const nextRow = { ...row };
        delete nextRow[missingColumn];
        return nextRow;
      });
      continue;
    }

    warnBattleRemote('Failed to persist remote battle votes', error);
    return;
  }
}

function getOwnerDisplayName(user) {
  return String(
    user?.profile?.username
    || user?.user_metadata?.username
    || user?.user_metadata?.full_name
    || user?.email
    || ''
  ).trim();
}

function mapRowToPublicDeck(row) {
  if (!row) {
    return null;
  }

  return {
    id: row.id,
    ownerUserId: row.owner_user_id,
    ownerDisplayName: row.owner_display_name || '',
    ownerUsername: row.owner_username || '',
    key: row.deck_key,
    fingerprint: row.deck_fingerprint || buildDeckFingerprintFallback(row),
    label: row.deck_label,
    filters: row.filters || {},
    titleIds: Array.isArray(row.title_ids) ? row.title_ids : [],
    titles: Array.isArray(row.titles_snapshot) ? row.titles_snapshot : [],
    sourceCount: Number(row.source_count || 0),
    playCount: Math.max(0, Number(row.play_count || 0)),
    isPublic: true,
    createdAt: row.created_at || null,
    updatedAt: row.updated_at || null,
  };
}

function getOwnerUsername(user) {
  return String(
    user?.profile?.username
    || user?.user_metadata?.username
    || ''
  ).trim().toLowerCase();
}

function buildPublicDeckPayload(user, deck) {
  return {
    id: deck.id,
    owner_user_id: user.id,
    owner_display_name: getOwnerDisplayName(user),
    owner_username: getOwnerUsername(user),
    deck_key: deck.key,
    deck_fingerprint: deck.fingerprint || buildDeckFingerprintFallback({ titles_snapshot: deck.titles }),
    deck_label: deck.label,
    filters: deck.filters || {},
    title_ids: (deck.titles || []).map((title) => title.id),
    titles_snapshot: deck.titles || [],
    title_count: Number(deck?.titles?.length || 0),
    source_count: Number(deck?.sourceCount || deck?.titles?.length || 0),
    play_count: Math.max(0, Number(deck?.playCount || 0)),
    created_at: deck.createdAt || new Date().toISOString(),
    updated_at: deck.updatedAt || new Date().toISOString(),
  };
}

export async function fetchRemoteBattleSessions(userId, { limit = 20 } = {}) {
  if (!hasRemote(userId)) {
    return [];
  }

  const { data, error } = await supabase
    .from('battle_sessions')
    .select(BATTLE_SESSION_SELECT)
    .eq('user_id', userId)
    .order('updated_at', { ascending: false })
    .limit(limit);

  if (error) {
    throw error;
  }

  return (data || []).map(mapRowToSession);
}

export async function fetchRemoteBattleSession(userId, sessionId) {
  if (!hasRemote(userId) || !sessionId) {
    return null;
  }

  const { data, error } = await supabase
    .from('battle_sessions')
    .select(BATTLE_SESSION_SELECT)
    .eq('user_id', userId)
    .eq('id', sessionId)
    .maybeSingle();

  if (error) {
    throw error;
  }

  return mapRowToSession(data);
}

export async function persistRemoteBattleSession(userId, session, options = {}) {
  if (!hasRemote(userId) || !session) {
    return session;
  }

  let currentSession = session;
  let payload = buildSessionPayload(userId, currentSession);
  let sessionError = null;

  for (let attempt = 0; attempt < 8; attempt += 1) {
    const { error } = await supabase
      .from('battle_sessions')
      .upsert(payload, { onConflict: 'id' });

    if (!error) {
      sessionError = null;
      break;
    }

    const missingColumn = getMissingColumn(error, 'battle_sessions');
    if (missingColumn && Object.prototype.hasOwnProperty.call(payload, missingColumn)) {
      const nextPayload = { ...payload };
      delete nextPayload[missingColumn];
      payload = nextPayload;
      sessionError = error;
      continue;
    }

    if (isConflictError(error)) {
      const nextId = createUuid();
      currentSession = {
        ...currentSession,
        id: nextId,
        remoteDeckKey: buildRemoteBattleSessionDeckKey({
          ...currentSession,
          id: nextId,
        }),
      };
      payload = buildSessionPayload(userId, currentSession);
      sessionError = error;
      continue;
    }

    sessionError = error;
    break;
  }

  if (sessionError) {
    throw sessionError;
  }

  const shouldSkipEmptyVotePrune = (
    options?.skipEmptyVotePrune === true
    && (currentSession.history || []).length === 0
  );
  const voteSyncPromise = shouldSkipEmptyVotePrune
    ? Promise.resolve()
    : syncRemoteBattleVotes(userId, currentSession);
  const rollupPromise = currentSession.status === 'completed'
    ? refreshRemoteBattleDeckRollup(currentSession.deckFingerprint)
    : Promise.resolve();

  if (currentSession.status === 'completed') {
    await Promise.all([voteSyncPromise, rollupPromise]);
  } else {
    await voteSyncPromise;
  }

  return currentSession;
}

export async function deleteRemoteBattleSession(userId, sessionId) {
  if (!hasRemote(userId) || !sessionId) {
    return;
  }

  const { error } = await supabase
    .from('battle_sessions')
    .delete()
    .eq('user_id', userId)
    .eq('id', sessionId);

  if (error) {
    throw error;
  }
}

export async function fetchBattleCommunityRollup(deckFingerprint) {
  if (!supabase || !deckFingerprint) {
    return null;
  }

  const { data, error } = await supabase
    .from('battle_deck_rollups')
    .select(BATTLE_DECK_ROLLUP_SELECT)
    .eq('deck_fingerprint', deckFingerprint)
    .maybeSingle();

  if (error) {
    if (isMissingRelation(error, 'battle_deck_rollups')) {
      return null;
    }
    throw error;
  }

  return data || null;
}

export async function fetchPublicBattleDeckById(deckId) {
  if (!supabase || !deckId) {
    return null;
  }

  const { data, error } = await supabase
    .from('battle_public_decks')
    .select(BATTLE_PUBLIC_DECK_SELECT)
    .eq('id', deckId)
    .maybeSingle();

  if (error) {
    if (isMissingRelation(error, 'battle_public_decks')) {
      return null;
    }
    const missingColumn = getMissingColumn(error, 'battle_public_decks');
    if (missingColumn === 'owner_username' || missingColumn === 'play_count') {
      const { data: fallbackData, error: fallbackError } = await supabase
        .from('battle_public_decks')
        .select(BATTLE_PUBLIC_DECK_LEGACY_SELECT)
        .eq('id', deckId)
        .maybeSingle();
      if (fallbackError) throw fallbackError;
      return fallbackData ? mapRowToPublicDeck(fallbackData) : null;
    }
    throw error;
  }

  return data ? mapRowToPublicDeck(data) : null;
}

export async function fetchPublicBattleDecks({ limit = 24, offset = 0 } = {}) {
  if (!supabase) {
    return [];
  }

  const { data, error } = await supabase
    .from('battle_public_decks')
    .select(BATTLE_PUBLIC_DECK_SELECT)
    .order('updated_at', { ascending: false })
    .order('id', { ascending: true })
    .range(offset, offset + limit - 1);

  if (error) {
    if (isMissingRelation(error, 'battle_public_decks')) {
      return [];
    }
    // owner_username / play_count columns may not exist yet — fall back to select without them
    const missingColumn = getMissingColumn(error, 'battle_public_decks');
    if (missingColumn === 'owner_username' || missingColumn === 'play_count') {
      const { data: fallbackData, error: fallbackError } = await supabase
        .from('battle_public_decks')
        .select(BATTLE_PUBLIC_DECK_LEGACY_SELECT)
        .order('updated_at', { ascending: false })
        .order('id', { ascending: true })
        .range(offset, offset + limit - 1);
      if (fallbackError) throw fallbackError;
      return (fallbackData || []).map(mapRowToPublicDeck).filter(Boolean);
    }
    throw error;
  }

  return (data || []).map(mapRowToPublicDeck).filter(Boolean);
}

export async function fetchMyPublicBattleDecks(userId) {
  if (!hasRemote(userId)) {
    return [];
  }

  const { data, error } = await supabase
    .from('battle_public_decks')
    .select(BATTLE_PUBLIC_DECK_SELECT)
    .eq('owner_user_id', userId)
    .order('updated_at', { ascending: false });

  if (error) {
    if (isMissingRelation(error, 'battle_public_decks')) {
      return [];
    }
    const missingColumn = getMissingColumn(error, 'battle_public_decks');
    if (missingColumn === 'owner_username' || missingColumn === 'play_count') {
      const { data: fallbackData, error: fallbackError } = await supabase
        .from('battle_public_decks')
        .select(BATTLE_PUBLIC_DECK_LEGACY_SELECT)
        .eq('owner_user_id', userId)
        .order('updated_at', { ascending: false });
      if (fallbackError) throw fallbackError;
      return (fallbackData || []).map(mapRowToPublicDeck).filter(Boolean);
    }
    throw error;
  }

  return (data || []).map(mapRowToPublicDeck).filter(Boolean);
}

export async function persistRemotePublicBattleDeck(user, deck) {
  if (!supabase || !user?.id || !deck?.id) {
    return deck;
  }

  let payload = buildPublicDeckPayload(user, deck);
  let deckError = null;

  for (let attempt = 0; attempt < 8; attempt += 1) {
    const { error } = await supabase
      .from('battle_public_decks')
      .upsert(payload, { onConflict: 'id' });

    if (!error) {
      deckError = null;
      break;
    }

    const missingColumn = getMissingColumn(error, 'battle_public_decks');
    if (missingColumn && Object.prototype.hasOwnProperty.call(payload, missingColumn)) {
      const nextPayload = { ...payload };
      delete nextPayload[missingColumn];
      payload = nextPayload;
      deckError = error;
      continue;
    }

    if (isMissingRelation(error, 'battle_public_decks')) {
      return deck;
    }

    deckError = error;
    break;
  }

  if (deckError) {
    throw deckError;
  }

  return deck;
}

export async function incrementRemotePublicBattleDeckPlayCount(deckId) {
  const normalizedDeckId = String(deckId || '').trim();
  if (!supabase || !normalizedDeckId) {
    return;
  }

  try {
    const { error } = await supabase.rpc('increment_battle_public_deck_play_count', {
      p_deck_id: normalizedDeckId,
    });

    if (!error) {
      return;
    }

    const message = String(error?.message || '');
    if (
      Number(error?.status || 0) === 404
      || message.includes('increment_battle_public_deck_play_count')
      || message.includes('schema cache')
    ) {
      return;
    }

    throw error;
  } catch (error) {
    warnBattleRemote('Failed to increment battle public deck play count', error);
  }
}

export async function deleteRemotePublicBattleDeck(userId, deckId) {
  if (!supabase || !userId || !deckId) {
    return;
  }

  const { error } = await supabase
    .from('battle_public_decks')
    .delete()
    .eq('owner_user_id', userId)
    .eq('id', deckId);

  if (error && !isMissingRelation(error, 'battle_public_decks')) {
    throw error;
  }
}
