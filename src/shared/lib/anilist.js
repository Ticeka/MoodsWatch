import { supabase } from '@/shared/lib/supabase';

const DEV_PROXY_URL = '/anilist-gql';
const PROXY_FUNCTION = 'anilist-proxy';
const ANILIST_API_URL = 'https://graphql.anilist.co';
const PROXY_UNAVAILABLE = 'AniList proxy unavailable. Check that the anilist-proxy Supabase Edge Function is deployed and reachable.';

function getErrorMessage(payload) {
  if (payload?.errors?.length) {
    return payload.errors.map((item) => item.message).filter(Boolean).join('; ');
  }
  return payload?.error || payload?.message || '';
}

function getResult(payload) {
  if (payload?.errors?.length) {
    throw new Error(getErrorMessage(payload) || 'AniList GraphQL request failed');
  }
  return payload?.data;
}

async function readJson(response) {
  try {
    return await response.json();
  } catch {
    return null;
  }
}

async function fetchAniListEndpoint(url, query, variables, signal) {
  // Public requests never include Supabase credentials.
  const response = await fetch(url, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      accept: 'application/json',
    },
    body: JSON.stringify({ query, variables }),
    signal,
  });
  const payload = await readJson(response);

  if (!response.ok) {
    const message = getErrorMessage(payload);
    throw new Error(`AniList request failed with ${response.status}${message ? `: ${message}` : ''}`);
  }
  if (!payload) throw new Error('Invalid AniList response');
  return getResult(payload);
}

export async function fetchAniListGraphQL(query, variables = {}, options = {}) {
  const { signal, allowDirectMediaById = false } = options;
  signal?.throwIfAborted();
  if (import.meta.env.DEV) {
    return fetchAniListEndpoint(DEV_PROXY_URL, query, variables, signal);
  }

  if (!supabase) {
    throw new Error(PROXY_UNAVAILABLE);
  }

  const { data, error } = await supabase.functions.invoke(PROXY_FUNCTION, {
    body: { query, variables },
    signal,
  });

  signal?.throwIfAborted();
  if (!error) return getResult(data);

  const response = error.context;
  const payload = typeof response?.json === 'function' ? await readJson(response) : null;
  // A missing function can fail at CORS preflight, where the browser exposes no HTTP response.
  const unavailable = error.name === 'FunctionsFetchError'
    || (response?.status === 404 && (response.headers?.get('sb-error-code') === 'NOT_FOUND' || payload?.code === 'NOT_FOUND'));
  if (unavailable) {
    if (allowDirectMediaById && Number.isSafeInteger(variables?.id) && variables.id > 0) {
      return fetchAniListEndpoint(ANILIST_API_URL, query, variables, signal);
    }
    throw new Error(PROXY_UNAVAILABLE);
  }

  const message = getErrorMessage(payload) || error.message || 'AniList proxy request failed';
  throw new Error(response?.status ? `AniList request failed with ${response.status}: ${message}` : message);
}
