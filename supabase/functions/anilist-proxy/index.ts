const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

const roleCheckTimeoutMs = 5_000
const anilistTimeoutMs = 20_000

type AniListPayload = {
  query?: unknown
  variables?: unknown
}

function jsonResponse(payload: unknown, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      ...corsHeaders,
      'Content-Type': 'application/json',
      'Cache-Control': 'no-store',
    },
  })
}

Deno.serve(async (request) => {
  if (request.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders })
  }

  if (request.method !== 'POST') {
    return jsonResponse({ error: 'Method not allowed' }, 405)
  }

  const authorization = request.headers.get('Authorization')
  if (!authorization || !/^Bearer\s+\S+$/i.test(authorization)) {
    return jsonResponse({ error: 'Sign in to access AniList' }, 401)
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL')
  const supabaseAnonKey = Deno.env.get('SUPABASE_ANON_KEY')
  if (!supabaseUrl || !supabaseAnonKey) {
    console.error('[anilist-proxy] Supabase role verification is not configured')
    return jsonResponse({ error: 'Unable to verify staff access' }, 503)
  }

  try {
    const roleResponse = await fetch(new URL('/rest/v1/rpc/is_staff_user', supabaseUrl), {
      method: 'POST',
      headers: {
        authorization,
        apikey: supabaseAnonKey,
        'content-type': 'application/json',
      },
      body: '{}',
      signal: AbortSignal.any([request.signal, AbortSignal.timeout(roleCheckTimeoutMs)]),
    })

    if (roleResponse.status === 401) {
      return jsonResponse({ error: 'Sign in again to access AniList' }, 401)
    }
    if (roleResponse.status === 403) {
      return jsonResponse({ error: 'Staff access required' }, 403)
    }
    if (!roleResponse.ok) {
      console.error('[anilist-proxy] Staff role check failed:', roleResponse.status)
      return jsonResponse({ error: 'Unable to verify staff access' }, 503)
    }
    if (await roleResponse.json() !== true) {
      return jsonResponse({ error: 'Staff access required' }, 403)
    }
  } catch {
    console.error('[anilist-proxy] Staff role check unavailable')
    return jsonResponse({ error: 'Unable to verify staff access' }, 503)
  }

  let body: AniListPayload
  try {
    body = await request.json() as AniListPayload
  } catch {
    return jsonResponse({ error: 'Invalid JSON body' }, 400)
  }

  const query = typeof body?.query === 'string' ? body.query.trim() : ''
  if (!query) {
    return jsonResponse({ error: 'Missing query' }, 400)
  }
  const variables = body?.variables && typeof body.variables === 'object' ? body.variables : {}

  try {
    const upstreamResponse = await fetch('https://graphql.anilist.co', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        accept: 'application/json',
      },
      body: JSON.stringify({ query, variables }),
      signal: AbortSignal.any([request.signal, AbortSignal.timeout(anilistTimeoutMs)]),
    })

    const responseText = await upstreamResponse.text()
    let responsePayload: unknown = null

    try {
      responsePayload = responseText ? JSON.parse(responseText) : null
    } catch {
      responsePayload = { error: responseText || 'Invalid AniList response' }
    }

    return jsonResponse(responsePayload, upstreamResponse.status)
  } catch (error) {
    if (error instanceof Error && error.name === 'TimeoutError') {
      return jsonResponse({ error: 'AniList request timed out' }, 504)
    }
    console.error('[anilist-proxy] AniList request failed')
    return jsonResponse({ error: 'Unable to reach AniList' }, 502)
  }
})
