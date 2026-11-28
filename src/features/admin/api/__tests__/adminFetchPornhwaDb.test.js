import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { supabase } from '@/shared/lib/supabase';
import { fetchAdminPornhwaDbPage, fetchPornhwaDbCharactersViaProxy, hasPornhwaDbNextPage } from '../adminFetchRemoteApi';

vi.mock('@/shared/lib/supabase', () => ({ supabase: { functions: { invoke: vi.fn() } } }));

describe('PornhwaDB admin client', () => {
  beforeEach(() => supabase.functions.invoke.mockReset());

  it('uses the server proxy for titles and characters with a credential-free request body', async () => {
    supabase.functions.invoke.mockResolvedValue({ data: { data: [] }, error: null });
    await fetchAdminPornhwaDbPage(1, { perPage: 25, sort: 'updated_at', apiKey: 'ignored-client-key' });
    await fetchPornhwaDbCharactersViaProxy('sample-series');

    expect(supabase.functions.invoke).toHaveBeenNthCalledWith(1, 'pornhwadb-proxy', {
      body: expect.objectContaining({ page: 1, limit: 25, sort: 'updated_at', order: 'desc' }), signal: undefined,
    });
    expect(supabase.functions.invoke.mock.calls[0][1].body).not.toHaveProperty('apiKey');
    expect(supabase.functions.invoke).toHaveBeenNthCalledWith(2, 'pornhwadb-proxy', {
      body: { path: 'title-characters', slug: 'sample-series' }, signal: undefined,
    });
  });

  it('surfaces proxy errors and respects pagination for filtered pages', async () => {
    supabase.functions.invoke.mockResolvedValue({ data: null, error: {
      context: Response.json({ error: 'PornhwaDB rejected the server API key' }, { status: 502 }),
    } });
    await expect(fetchAdminPornhwaDbPage(1, {})).rejects.toThrow('PornhwaDB rejected the server API key');
    expect(hasPornhwaDbNextPage({ data: [], pagination: { hasMore: true } }, 1, 25)).toBe(true);
    expect(hasPornhwaDbNextPage({ data: [1, 2], pagination: { hasMore: false } }, 2, 2)).toBe(false);
  });
});

describe('PornhwaDB Edge Function', () => {
  const serverKey = 'pwdb_server_test_key';
  const environment = {
    SUPABASE_URL: 'https://moodswatch.example',
    SUPABASE_ANON_KEY: 'test-anon-key',
    PORNHWADB_API_KEY: serverKey,
  };
  const request = (body, authorization = 'Bearer staff-token') => new Request('https://moodswatch.example/functions/v1/pornhwadb-proxy', {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...(authorization ? { authorization } : {}) },
    body: JSON.stringify(body),
  });
  let handler;

  beforeAll(async () => {
    const serve = vi.fn();
    vi.stubGlobal('Deno', { env: { get: (key) => environment[key] }, serve });
    await import('../../../../../supabase/functions/pornhwadb-proxy/index.ts');
    [[handler]] = serve.mock.calls;
  });

  beforeEach(() => vi.stubGlobal('fetch', vi.fn()));
  afterAll(() => vi.unstubAllGlobals());

  it('keeps the upstream key behind the staff permission check', async () => {
    expect((await handler(request({}, null))).status).toBe(401);
    expect(fetch).not.toHaveBeenCalled();

    fetch.mockResolvedValueOnce(Response.json(false));
    expect((await handler(request({}))).status).toBe(403);
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(fetch.mock.calls[0][0].pathname).toBe('/rest/v1/rpc/is_staff_user');
  });

  it('uses the stored header for the list and preserves upstream pagination after filtering', async () => {
    fetch.mockResolvedValueOnce(Response.json(true)).mockResolvedValueOnce(Response.json({
      data: [{ id: 10, orientation: 'yaoi' }, { id: 11 }], pagination: { hasMore: true },
    }));
    const response = await handler(request({ page: 2, limit: 25, sort: 'updated_at', apiKey: 'client-override' }));

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ data: [{ id: 11 }], pagination: { hasMore: true } });
    const [url, options] = fetch.mock.calls[1];
    expect(url.href).toBe('https://pornhwadb.com/api/v1/pornhwa?page=2&limit=25&sort=updated_at');
    expect(new Headers(options.headers).get('x-api-key')).toBe(serverKey);
    expect(options.redirect).toBe('error');
  });

  it('fetches title characters with the same server header and returns a safe authentication error', async () => {
    fetch.mockResolvedValueOnce(Response.json(true)).mockResolvedValueOnce(Response.json({ message: serverKey }, { status: 401 }));
    const response = await handler(request({ path: 'title-characters', slug: 'sample-series' }));

    expect(response.status).toBe(502);
    expect(await response.json()).toEqual({ error: 'PornhwaDB rejected the server API key' });
    expect(fetch.mock.calls[1][0].href).toBe('https://pornhwadb.com/api/v1/pornhwa/sample-series/characters');
    expect(new Headers(fetch.mock.calls[1][1].headers).get('x-api-key')).toBe(serverKey);
  });
});
