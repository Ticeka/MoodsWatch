const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const listParams = [
  'page', 'limit', 'status', 'orientation', 'dataStatus', 'search', 'minRating',
  'minRatings', 'sort', 'order', 'tags', 'releaseYear[gte]', 'releaseYear[lte]',
];
const characterParams = [
  'name', 'page', 'limit', 'sort', 'order', 'tags', 'tagMode', 'pornhwaId', 'pornhwaSlug',
];

function jsonResponse(payload: unknown, status = 200, retryAfter?: string | null) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      ...corsHeaders,
      'Content-Type': 'application/json',
      'Cache-Control': 'no-store',
      ...(retryAfter ? { 'Retry-After': retryAfter } : {}),
    },
  });
}

async function requireStaff(request: Request) {
  const authorization = request.headers.get('Authorization');
  if (!authorization || !/^Bearer\s+\S+$/i.test(authorization)) {
    return jsonResponse({ error: 'Sign in to fetch PornhwaDB data' }, 401);
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const supabaseAnonKey = Deno.env.get('SUPABASE_ANON_KEY');
  if (!supabaseUrl || !supabaseAnonKey) {
    return jsonResponse({ error: 'Unable to verify staff access' }, 503);
  }

  try {
    const role = await fetch(new URL('/rest/v1/rpc/is_staff_user', supabaseUrl), {
      method: 'POST',
      headers: { authorization, apikey: supabaseAnonKey, 'content-type': 'application/json' },
      body: '{}',
      signal: AbortSignal.any([request.signal, AbortSignal.timeout(5_000)]),
    });
    if (role.status === 401) return jsonResponse({ error: 'Sign in again to fetch PornhwaDB data' }, 401);
    if (role.status === 403) return jsonResponse({ error: 'Staff access required' }, 403);
    if (role.ok) return await role.json() === true ? null : jsonResponse({ error: 'Staff access required' }, 403);
  } catch {
    return jsonResponse({ error: 'Unable to verify staff access' }, 503);
  }
  return jsonResponse({ error: 'Unable to verify staff access' }, 503);
}

function upstreamUrl(path: string, body: Record<string, unknown>) {
  const api = 'https://pornhwadb.com/api/v1';
  if (path === 'title-characters') {
    const slug = typeof body.slug === 'string' ? body.slug.trim() : '';
    return slug ? new URL(`${api}/pornhwa/${encodeURIComponent(slug)}/characters`) : null;
  }
  if (path !== 'list' && path !== 'characters') return null;

  const url = new URL(path === 'list' ? `${api}/pornhwa` : `${api}/characters`);
  for (const key of path === 'list' ? listParams : characterParams) {
    const value = body[key];
    if ((typeof value !== 'string' || value === '') && typeof value !== 'number') continue;
    if (key === 'limit') {
      url.searchParams.set(key, String(Math.min(100, Math.max(1, Math.trunc(Number(value)) || 1))));
    } else {
      url.searchParams.set(key, String(value));
    }
  }
  return url;
}

function normalizeTag(value: unknown) {
  return String(value || '').trim().toLowerCase();
}

function isBoysLove(entry: Record<string, unknown>) {
  const genres = Array.isArray(entry.genreTags) ? entry.genreTags : [];
  const tags = Array.isArray(entry.tags) ? entry.tags : [];
  return [entry.orientation, ...genres, ...tags].map(normalizeTag)
    .some((tag) => ['yaoi', 'boys love', 'boys-love', 'bl', 'shounen ai', 'shonen ai'].includes(tag));
}

Deno.serve(async (request) => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (request.method !== 'POST') return jsonResponse({ error: 'Method not allowed' }, 405);

  const accessError = await requireStaff(request);
  if (accessError) return accessError;

  const apiKey = Deno.env.get('PORNHWADB_API_KEY')?.trim();
  if (!apiKey) return jsonResponse({ error: 'Set the PORNHWADB_API_KEY server secret' }, 503);

  const body = await request.json().catch(() => null) as Record<string, unknown> | null;
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return jsonResponse({ error: 'Invalid JSON body' }, 400);
  }
  const path = typeof body.path === 'string' ? body.path : 'list';
  if (path === 'list' && normalizeTag(body.orientation) === 'yaoi') {
    return jsonResponse({ error: 'Yaoi requests are blocked by catalog policy' }, 400);
  }
  const url = upstreamUrl(path, body);
  if (!url) return jsonResponse({ error: 'Invalid PornhwaDB route or missing title slug' }, 400);

  try {
    const upstream = await fetch(url, {
      headers: { accept: 'application/json', 'X-API-Key': apiKey },
      redirect: 'error',
      signal: AbortSignal.any([request.signal, AbortSignal.timeout(15_000)]),
    });
    if (upstream.status === 401 || upstream.status === 403) {
      return jsonResponse({ error: 'PornhwaDB rejected the server API key' }, 502);
    }
    if (upstream.status === 429) {
      return jsonResponse({ error: 'PornhwaDB rate limit reached. Try again shortly.' }, 429, upstream.headers.get('Retry-After'));
    }
    if (!upstream.ok) {
      return jsonResponse({ error: `PornhwaDB returned HTTP ${upstream.status}` }, upstream.status >= 500 ? 502 : upstream.status);
    }

    const payload = await upstream.json().catch(() => null);
    if (!Array.isArray(payload?.data)) return jsonResponse({ error: 'Invalid PornhwaDB response' }, 502);
    if (path !== 'list') return jsonResponse(payload);
    return jsonResponse({ ...payload, data: payload.data.filter((entry: Record<string, unknown>) => !isBoysLove(entry)) });
  } catch (error) {
    if (error instanceof Error && error.name === 'TimeoutError') {
      return jsonResponse({ error: 'PornhwaDB request timed out' }, 504);
    }
    return jsonResponse({ error: 'Unable to reach PornhwaDB' }, 502);
  }
});
